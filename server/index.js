import express from 'express';
import { createServer } from 'http';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { DuelGame } from './gameEngine.js';
import { DECK_PRESETS, validateDeck } from '../shared/cards.js';

function sanitizeCustomDeck(cards) {
  return validateDeck(cards) ? null : cards;
}

function getCustomDeckOrReportError(ws, cards) {
  if (cards == null) return null;
  const deck = sanitizeCustomDeck(cards);
  if (!deck) {
    send(ws, 'error', { message: 'Deck khusus harus berisi tepat 40 kartu valid, maksimal 4 salinan per kartu.' });
  }
  return deck;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3001;
const app = express();
const server = createServer(app);

// On-demand caching proxy for catalog card images from img.duelmasters.us
const cardCacheDir = path.join(__dirname, '..', 'public', 'cards', 'by-id');
fs.mkdirSync(cardCacheDir, { recursive: true });

app.get('/api/card-img/:dataId', async (req, res) => {
  const dataId = req.params.dataId.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!dataId) return res.status(400).end();
  const cachedPath = path.join(cardCacheDir, `${dataId}.webp`);
  if (fs.existsSync(cachedPath)) {
    return res.sendFile(cachedPath);
  }
  try {
    const upstream = await fetch(`https://img.duelmasters.us/${dataId}.webp`);
    if (!upstream.ok) return res.status(404).end();
    const buf = Buffer.from(await upstream.arrayBuffer());
    fs.writeFileSync(cachedPath, buf);
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    return res.send(buf);
  } catch {
    return res.status(502).end();
  }
});

// Serve built frontend if available
const distDir = path.join(__dirname, '..', 'dist');
app.use(express.static(distDir));

const rooms = new Map(); // roomId -> { id, sockets: [ws0, ws1], playersMeta: [m0, m1], game: DuelGame|null, botTimer: null }
const clients = new Set();
const httpClients = new Map();

app.post('/api/session', (req, res) => {
  const id = crypto.randomUUID();
  const client = { id, roomId: null, playerIndex: null, readyState: 1, messages: [], lastSeen: Date.now() };
  client.send = (data) => client.messages.push(JSON.parse(data));
  clients.add(client);
  httpClients.set(id, client);
  broadcastRoomList();
  res.json({ clientId: id });
});

app.get('/api/events/:clientId', (req, res) => {
  const client = httpClients.get(req.params.clientId);
  if (!client) return res.status(404).json({ error: 'Session expired' });
  client.lastSeen = Date.now();
  const messages = client.messages.splice(0);
  res.json({ messages });
});

app.post('/api/message/:clientId', express.json(), (req, res) => {
  const client = httpClients.get(req.params.clientId);
  if (!client) return res.status(404).json({ error: 'Session expired' });
  client.lastSeen = Date.now();
  handleMessage(client, req.body || {});
  res.status(204).end();
});

setInterval(() => {
  const cutoff = Date.now() - 120_000;
  for (const [id, client] of httpClients) {
    if (client.lastSeen < cutoff) {
      cleanupSocket(client);
      clients.delete(client);
      httpClients.delete(id);
      broadcastRoomList();
    }
  }
}, 30_000).unref();

function makeRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return rooms.has(code) ? makeRoomId() : code;
}

function send(ws, type, payload = {}) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify({ type, ...payload }));
  }
}

function broadcastRoomList() {
  const openRooms = [];
  for (const [id, r] of rooms.entries()) {
    if (!r.game && r.sockets.filter(Boolean).length === 1) {
      openRooms.push({
        roomId: id,
        hostName: r.playersMeta[0]?.name || 'Duelist',
        deckName: DECK_PRESETS[r.playersMeta[0]?.deckId]?.name || 'Starter Deck'
      });
    }
  }
  for (const client of clients) {
    if (!client.roomId) {
      send(client, 'room_list', { rooms: openRooms });
    }
  }
}

function broadcastGameState(room) {
  if (!room.game) return;
  room.sockets.forEach((ws, idx) => {
    if (ws) {
      send(ws, 'game_state', { state: room.game.getStateForPlayer(idx) });
    }
  });
  scheduleBotIfNeeded(room);
}

function scheduleBotIfNeeded(room) {
  if (!room.game || room.game.phase === 'GAME_OVER') return;
  const g = room.game;
  const needsBot =
    (g.phase === 'STARTING_PLAYER' &&
      g.players.some((player, idx) => player.isBot && !g.startingChoices[idx])) ||
    (g.phase === 'STARTING_REVEAL' && g.players.some((player) => player.isBot)) ||
    (g.phase === 'STARTING_ORDER_SELECT' &&
      g.players[g.startingJankenWinner]?.isBot) ||
    (g.pending && g.players[g.pending.player]?.isBot) ||
    (!g.pending && g.players[g.activePlayer]?.isBot);

  if (needsBot && !room.botTimer) {
    const delay =
      g.phase === 'STARTING_REVEAL'
        ? Math.max(0, g.startingRevealUntil - Date.now())
        : 680;
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (!room.game) return;
      const acted = room.game.runBotStepIfNeeded();
      if (acted) {
        broadcastGameState(room);
      } else if (room.game.phase === 'STARTING_REVEAL') {
        scheduleBotIfNeeded(room);
      }
    }, delay);
  }
}

function handleMessage(ws, msg) {
    const { type } = msg;

    if (type === 'list_rooms') {
      broadcastRoomList();
      return;
    }

    if (type === 'create_room') {
      const roomId = makeRoomId();
      const customDeck = getCustomDeckOrReportError(ws, msg.customDeck);
      if (msg.customDeck != null && !customDeck) return;
      const room = {
        id: roomId,
        sockets: [ws, null],
        playersMeta: [
          {
            name: msg.name || 'Player 1',
            deckId: msg.deckId || 'fire_darkness',
            customDeck,
            isBot: false
          },
          null
        ],
        game: null,
        botTimer: null
      };
      rooms.set(roomId, room);
      ws.roomId = roomId;
      ws.playerIndex = 0;
      send(ws, 'room_created', { roomId, playerIndex: 0 });
      broadcastRoomList();
      return;
    }

    if (type === 'join_room') {
      const code = (msg.roomId || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        send(ws, 'error', { message: `Room "${code}" not found.` });
        return;
      }
      if (room.game || room.sockets[1]) {
        send(ws, 'error', { message: `Room "${code}" is already full.` });
        return;
      }
      const customDeck = getCustomDeckOrReportError(ws, msg.customDeck);
      if (msg.customDeck != null && !customDeck) return;
      room.sockets[1] = ws;
      room.playersMeta[1] = {
        name: msg.name || 'Player 2',
        deckId: msg.deckId || 'water_light',
        customDeck,
        isBot: false
      };
      ws.roomId = code;
      ws.playerIndex = 1;

      room.game = new DuelGame(code, room.playersMeta);
      send(room.sockets[0], 'duel_started', { roomId: code, playerIndex: 0 });
      send(room.sockets[1], 'duel_started', { roomId: code, playerIndex: 1 });
      broadcastGameState(room);
      broadcastRoomList();
      return;
    }

    if (type === 'play_bot') {
      const roomId = `BOT-${makeRoomId()}`;
      const botDeckChoices = Object.keys(DECK_PRESETS);
      const botDeck = msg.botDeckId || botDeckChoices[Math.floor(Math.random() * botDeckChoices.length)];
      const customDeck = getCustomDeckOrReportError(ws, msg.customDeck);
      if (msg.customDeck != null && !customDeck) return;
      const room = {
        id: roomId,
        sockets: [ws, null],
        playersMeta: [
          {
            name: msg.name || 'Duelist',
            deckId: msg.deckId || 'fire_darkness',
            customDeck,
            isBot: false
          },
          { name: 'Duel Masters AI', deckId: botDeck, isBot: true }
        ],
        game: null,
        botTimer: null
      };
      rooms.set(roomId, room);
      ws.roomId = roomId;
      ws.playerIndex = 0;
      room.game = new DuelGame(roomId, room.playersMeta);
      send(ws, 'duel_started', { roomId, playerIndex: 0 });
      broadcastGameState(room);
      return;
    }

    if (type === 'leave_room') {
      cleanupSocket(ws);
      broadcastRoomList();
      return;
    }

    // In-game actions
    const room = rooms.get(ws.roomId);
    if (!room || !room.game) return;
    const g = room.game;
    const pIdx = ws.playerIndex;
    let res = { error: 'Unknown action' };

    if (type === 'choose_starting_player') res = g.chooseStartingPlayer(pIdx, msg.choice);
    else if (type === 'advance_starting_reveal') res = g.advanceStartingReveal();
    else if (type === 'choose_starting_order') res = g.chooseStartingOrder(pIdx, msg.choice);
    else if (type === 'charge_mana') res = g.chargeMana(pIdx, msg.cardUid);
    else if (type === 'play_card') res = g.playCard(pIdx, msg.cardUid, false, msg.evolutionHostUid);
    else if (type === 'declare_attack') res = g.declareAttack(pIdx, msg.attackerUid, msg.targetType, msg.targetUid);
    else if (type === 'resolve_blocker') res = g.resolveBlocker(pIdx, msg.blockerUid);
    else if (type === 'resolve_shield_selection') res = g.resolveShieldSelection(pIdx, msg.shieldUids);
    else if (type === 'resolve_shield_triggers') res = g.resolveShieldTriggers(pIdx, msg.cardUids);
    else if (type === 'resolve_evolution') res = g.resolveEvolution(pIdx, msg.hostUid);
    else if (type === 'resolve_revolution_change') res = g.resolveRevolutionChange(pIdx, msg.cardUid);
    else if (type === 'resolve_target') res = g.resolveTarget(pIdx, msg.targetUid);
    else if (type === 'end_turn') res = g.endTurn(pIdx);

    if (res.error) {
      send(ws, 'error', { message: res.error });
    } else {
      broadcastGameState(room);
    }
}

function cleanupSocket(ws) {
  if (!ws.roomId) return;
  const room = rooms.get(ws.roomId);
  if (room) {
    if (room.botTimer) clearTimeout(room.botTimer);
    const otherIdx = ws.playerIndex === 0 ? 1 : 0;
    const otherWs = room.sockets[otherIdx];
    if (otherWs) {
      send(otherWs, 'opponent_left', { message: 'Opponent disconnected from the duel.' });
      otherWs.roomId = null;
      otherWs.playerIndex = null;
    }
    rooms.delete(ws.roomId);
  }
  ws.roomId = null;
  ws.playerIndex = null;
}

server.listen(PORT, () => {
  console.log(`Duel Masters 3D server listening on http://localhost:${PORT}`);
  console.log('Game sessions use HTTP polling.');
});
