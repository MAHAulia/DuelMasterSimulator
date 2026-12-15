import {
  CARDS,
  CIVILIZATIONS,
  canEvolveOnto,
  DECK_PRESETS,
  getCardCivilizations,
  isEvolutionCreature
} from '../shared/cards.js';
import { DeckBuilder, loadCustomDecks } from './deckBuilder.js';
import jankenCardSheetUrl from '../Neon Janken Card Trio.png';
import turnOrderCardSheetUrl from '../Futuristic First Player Selection Cards.png';

// DOM Elements
const lobbyOverlay = document.getElementById('lobby-overlay');
const hud = document.getElementById('hud');
const playerNameInput = document.getElementById('player-name');
const deckSelect = document.getElementById('deck-select');
const deckDesc = document.getElementById('deck-desc');
const btnPlayBot = document.getElementById('btn-play-bot');
const btnTutorial = document.getElementById('btn-tutorial');
const btnCreateRoom = document.getElementById('btn-create-room');
const roomCodeInput = document.getElementById('room-code-input');
const btnJoinRoom = document.getElementById('btn-join-room');
const btnRefreshRooms = document.getElementById('btn-refresh-rooms');
const openRoomsList = document.getElementById('open-rooms-list');
const waitingBanner = document.getElementById('waiting-banner');
const waitingRoomCode = document.getElementById('waiting-room-code');
const btnCancelRoom = document.getElementById('btn-cancel-room');

const oppNameEl = document.getElementById('opp-name');
const oppStatsEl = document.getElementById('opp-stats');
const meNameEl = document.getElementById('me-name');
const meStatsEl = document.getElementById('me-stats');
const turnBadge = document.getElementById('turn-badge');
const roomBadge = document.getElementById('room-badge');
const btnEndTurn = document.getElementById('btn-end-turn');
const btnLeaveDuel = document.getElementById('btn-leave-duel');
const rotateScreenHint = document.getElementById('rotate-screen-hint');
const btnFullscreenDuel = document.getElementById('btn-fullscreen-duel');

const promptBanner = document.getElementById('prompt-banner');
const promptText = document.getElementById('prompt-text');
const promptActions = document.getElementById('prompt-actions');
const startingScreen = document.getElementById('starting-screen');
const startingTitle = document.getElementById('starting-title');
const startingStatus = document.getElementById('starting-status');
const startingCards = document.getElementById('starting-cards');
const startingResult = document.getElementById('starting-result');
const tutorialGuide = document.getElementById('tutorial-guide');
const tutorialProgressFill = document.getElementById('tutorial-progress-fill');
const tutorialStepCount = document.getElementById('tutorial-step-count');
const tutorialTitle = document.getElementById('tutorial-title');
const tutorialDescription = document.getElementById('tutorial-description');
const btnHideTutorial = document.getElementById('btn-hide-tutorial');
const btnShowTutorial = document.getElementById('btn-show-tutorial');
const btnStopTutorial = document.getElementById('btn-stop-tutorial');

const cardInspector = document.getElementById('card-inspector');
const selectionActions = document.getElementById('selection-actions');
const selectionTitle = document.getElementById('selection-title');
const selectionButtons = document.getElementById('selection-buttons');
const duelLogPanel = document.getElementById('duel-log-panel');
const btnToggleLog = document.getElementById('btn-toggle-log');
const logChevron = document.getElementById('log-chevron');
const duelLogEl = document.getElementById('duel-log');

btnToggleLog.addEventListener('click', () => {
  const collapsed = duelLogPanel.classList.toggle('collapsed');
  btnToggleLog.setAttribute('aria-expanded', String(!collapsed));
  logChevron.textContent = collapsed ? '▶' : '▼';
});
const toastEl = document.getElementById('toast');
const btnInstallApp = document.getElementById('btn-install-app');
const installAppHelp = document.getElementById('install-app-help');
const gameOverDialog = document.getElementById('gameover-dialog');
const gameOverTitle = document.getElementById('gameover-title');
const gameOverReason = document.getElementById('gameover-reason');
const btnGameOverLobby = document.getElementById('btn-gameover-lobby');

const btnOpenDeckBuilder = document.getElementById('btn-open-deckbuilder');
const assetLoadingScreen = document.getElementById('asset-loading-screen');
const assetLoadingStatus = document.getElementById('asset-loading-status');
const assetLoadingProgress = document.getElementById('asset-loading-progress');
const assetLoadingCount = document.getElementById('asset-loading-count');
const assetLoadingRetry = document.getElementById('asset-loading-retry');
const assetLoadingContinue = document.getElementById('asset-loading-continue');

// Populate Deck Selector (Presets + Saved Custom Decks)
function populateDeckSelect(selectId = null) {
  const prev = selectId || deckSelect.value;
  deckSelect.innerHTML = '';

  const customDecks = loadCustomDecks();
  if (customDecks.length > 0) {
    const grp = document.createElement('optgroup');
    grp.label = 'My Custom Decks';
    customDecks.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = `★ ${d.name} (${d.cards.length})`;
      grp.appendChild(opt);
    });
    deckSelect.appendChild(grp);
  }

  const presets = Object.values(DECK_PRESETS);
  for (const [label, decks] of [
    ['Meta Decks • OCG Jepang', presets.filter((deck) => deck.category === 'meta')],
    ['Starter Decks', presets.filter((deck) => deck.category !== 'meta')]
  ]) {
    if (decks.length === 0) continue;
    const group = document.createElement('optgroup');
    group.label = label;
    decks.forEach((deck) => {
      const option = document.createElement('option');
      option.value = deck.id;
      option.textContent = deck.name;
      group.appendChild(option);
    });
    deckSelect.appendChild(group);
  }

  if (prev && [...deckSelect.options].some((o) => o.value === prev)) {
    deckSelect.value = prev;
  }
  updateDeckDesc();
}

function updateDeckDesc() {
  const val = deckSelect.value;
  const custom = loadCustomDecks().find((d) => d.id === val);
  if (custom) {
    deckDesc.textContent = `Custom 40-card deck "${custom.name}".`;
  } else {
    deckDesc.textContent = DECK_PRESETS[val]?.description || '';
  }
}

function getSelectedDeckPayload() {
  const val = deckSelect.value;
  const custom = loadCustomDecks().find((d) => d.id === val);
  return custom ? { deckId: val, customDeck: custom.cards } : { deckId: val };
}

deckSelect.addEventListener('change', updateDeckDesc);
populateDeckSelect();

// State
let clientId = null;
let gameState = null;
let selectedCard = null; // { entry, mode: 'hand' | 'attack' }
let selectedShieldUids = [];
let shieldSelectionSubmitted = false;
let queuedAttackShieldUid = null;
let selectedShieldTriggerUids = [];
let selectionPendingId = null;
let tutorialActive = false;
let tutorialHidden = false;
let tutorialProgress = 0;
let tutorialLastEventId = null;
let toastTimer = null;
let startingRevealTimer = null;
let startingRevealKey = null;
let selectedStartingChoice = null;
let selectedStartingAttempt = null;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 3200);
}

let appStarted = false;

function startApplication() {
  if (appStarted) return;
  appStarted = true;
  assetLoadingScreen.classList.add('hidden');
  connectSession();
}

async function preloadCardAssets() {
  if (!('caches' in window)) {
    throw new Error('Cache penyimpanan aset tidak tersedia di browser ini.');
  }

  const cache = await caches.open('duel-masters-shell-v3');
  let manifestResponse;
  try {
    manifestResponse = await fetch('/cards/asset-manifest.json');
    if (!manifestResponse.ok) {
      throw new Error(`Daftar aset gagal dimuat (${manifestResponse.status}).`);
    }
    await cache.put('/cards/asset-manifest.json', manifestResponse.clone());
  } catch (error) {
    const cachedManifest = await cache.match('/cards/asset-manifest.json');
    if (!cachedManifest) throw error;
    manifestResponse = cachedManifest;
  }

  const cardAssetUrls = await manifestResponse.json();
  if (!Array.isArray(cardAssetUrls) || cardAssetUrls.length === 0) {
    throw new Error('Daftar aset kartu kosong atau formatnya tidak valid.');
  }
  const assetUrls = [
    ...new Set([...cardAssetUrls, jankenCardSheetUrl, turnOrderCardSheetUrl])
  ];

  let completed = 0;
  let nextIndex = 0;
  const failedUrls = [];

  const updateProgress = () => {
    const percent = Math.round((completed / assetUrls.length) * 100);
    assetLoadingProgress.value = percent;
    assetLoadingCount.textContent = `${completed} / ${assetUrls.length} aset (${percent}%)`;
    assetLoadingStatus.textContent = 'Memuat gambar kartu dan kartu pemilihan giliran.';
  };

  const worker = async () => {
    while (nextIndex < assetUrls.length) {
      const url = assetUrls[nextIndex++];
      try {
        const cached = await cache.match(url);
        if (!cached) {
          const response = await fetch(url);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          await cache.put(url, response.clone());
        }
      } catch (error) {
        failedUrls.push(url);
        console.warn(`Aset tidak berhasil disimpan: ${url}`, error);
      } finally {
        completed++;
        updateProgress();
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(6, assetUrls.length) }, worker));
  return failedUrls;
}

async function initializeApp() {
  assetLoadingRetry.classList.add('hidden');
  assetLoadingContinue.classList.add('hidden');
  assetLoadingStatus.textContent = 'Menyiapkan penyimpanan offline...';

  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('/service-worker.js');
    } catch (error) {
      console.error('Service worker gagal didaftarkan:', error);
    }
  }

  try {
    const failedUrls = await preloadCardAssets();
    if (failedUrls.length > 0) {
      assetLoadingStatus.textContent =
        `${failedUrls.length} aset belum tersimpan. Game tetap dapat digunakan.`;
      console.warn(`${failedUrls.length} aset kartu tidak berhasil dipreload.`);
      await new Promise((resolve) => setTimeout(resolve, 900));
    }
    startApplication();
  } catch (error) {
    console.error('Preload aset gagal:', error);
    assetLoadingStatus.textContent = `${error.message} Periksa koneksi, lalu coba lagi.`;
    assetLoadingRetry.classList.remove('hidden');
    assetLoadingContinue.classList.remove('hidden');
  }
}

assetLoadingRetry.addEventListener('click', initializeApp);
assetLoadingContinue.addEventListener('click', startApplication);

function enterDuelDisplayMode() {
  const isMobile = window.matchMedia('(max-width: 900px), (pointer: coarse)').matches;
  if (!isMobile) return;

  const lockLandscape = () => {
    screen.orientation?.lock?.('landscape').catch(() => {});
  };
  let fullscreenRequest = Promise.resolve();
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    fullscreenRequest = document.documentElement.requestFullscreen().catch(() => {});
  }
  lockLandscape();
  fullscreenRequest.then(lockLandscape);
}

function updateRotateScreenHint() {
  const isMobile = window.matchMedia('(max-width: 900px), (pointer: coarse)').matches;
  const isPortrait = window.innerHeight > window.innerWidth;
  rotateScreenHint.classList.toggle('hidden', !(gameState && isMobile && isPortrait));
}

btnFullscreenDuel.addEventListener('click', enterDuelDisplayMode);
window.addEventListener('resize', updateRotateScreenHint);
window.addEventListener('orientationchange', updateRotateScreenHint);

let installPromptEvent = null;
const isInstalledApp = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
if (isInstalledApp) btnInstallApp.classList.add('hidden');

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPromptEvent = event;
});

window.addEventListener('appinstalled', () => {
  installPromptEvent = null;
  btnInstallApp.classList.add('hidden');
  installAppHelp.classList.add('hidden');
});

btnInstallApp.addEventListener('click', async () => {
  installAppHelp.classList.add('hidden');
  if (installPromptEvent) {
    installPromptEvent.prompt();
    const { outcome } = await installPromptEvent.userChoice;
    installPromptEvent = null;
    if (outcome === 'accepted') btnInstallApp.classList.add('hidden');
    return;
  }

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  installAppHelp.textContent = isIOS
    ? 'To install: tap Share in Safari, then choose “Add to Home Screen”.'
    : 'To install: open your browser menu and choose “Install app” or “Add to Home screen”.';
  installAppHelp.classList.remove('hidden');
});

// Initialize 3D Arena
let duelScene = null;

async function ensureDuelScene() {
  if (duelScene) return;
  const { DuelScene } = await import('./duelScene.js');
  duelScene = new DuelScene(document.getElementById('arena-container'), {
    onHoverCard: (entry) => renderInspector(entry),
    onClickCard: (entry) => handleCardClick(entry),
    onClickAttackPlayer: () => handleAttackPlayerClick(),
    canDragHand: () => {
      if (!gameState || gameState.phase !== 'MAIN' || gameState.pending) return false;
      return gameState.activePlayer === gameState.viewerIndex;
    },
    onDragZoneChange: (zone, entry) => {
      if (gameState?.pending) return;
      if (!zone || !entry) {
        promptBanner.classList.add('hidden');
        return;
      }
      const def = CARDS[entry.data.cardId];
      promptActions.innerHTML = '';
      promptBanner.classList.remove('hidden');
      if (zone === 'mana') {
        promptText.textContent = `💎 Drop to Charge "${def.name}" as Mana`;
      } else if (zone === 'battle') {
        const actionLabel = def.type === 'creature' ? 'Summon' : def.type === 'tamaseed' ? 'Play' : 'Cast';
        promptText.textContent = `⚔️ Drop to ${actionLabel} "${def.name}" (Cost ${def.cost})`;
      }
    },
    onDropHandCard: (entry, zone) => {
      selectedCard = null;
      renderSelectionActions();
      updateHighlights();
      if (zone === 'mana') {
        sendAction('charge_mana', { cardUid: entry.data.uid });
      } else if (zone === 'battle') {
        const def = CARDS[entry.data.cardId];
        if (isEvolutionCreature(def) && !def.evolution?.optional) {
          beginEvolutionSelection(entry);
        } else {
          sendAction('play_card', { cardUid: entry.data.uid });
        }
      }
    },
    onDragAttackChange: (target, attackerEntry) => {
      if (gameState?.pending) return;
      if (!target || !attackerEntry) {
        promptBanner.classList.add('hidden');
        return;
      }
      const atkDef = CARDS[attackerEntry.data.cardId];
      promptActions.innerHTML = '';
      promptBanner.classList.remove('hidden');
      if (target.type === 'player') {
        const oppShields = gameState.players[1 - gameState.viewerIndex].shields.length;
        promptText.textContent =
          oppShields > 0
            ? `🛡️ Drop to Break Opponent's Shield with ${atkDef.name}!`
            : `🏆 Drop for Direct Attack with ${atkDef.name}!`;
      } else if (target.type === 'creature' && target.entry) {
        const targetDef = CARDS[target.entry.data.cardId];
        promptText.textContent = `⚔️ Drop to Attack ${targetDef.name} (${targetDef.power}) with ${atkDef.name}!`;
      }
    },
    onDropAttack: (attackerEntry, targetType, targetUid) => {
      selectedCard = null;
      renderSelectionActions();
      updateHighlights();
      sendAction('declare_attack', {
        attackerUid: attackerEntry.data.uid,
        targetType,
        targetUid
      });
    }
  });
}

function connectSession() {
  (async () => {
    try {
      const response = await fetch('/api/session', { method: 'POST' });
      if (!response.ok) throw new Error('Could not start game session');
      ({ clientId } = await response.json());
      sendAction('list_rooms');
      while (clientId) {
        const events = await fetch(`/api/events/${clientId}`);
        if (!events.ok) throw new Error('Game session expired');
        const { messages = [] } = await events.json();
        for (const message of messages) {
          await handleServerMessage(message);
        }
        await new Promise((resolve) => setTimeout(resolve, 800));
      }
    } catch (error) {
      console.error(error);
      clientId = null;
      setTimeout(connectSession, 2000);
    }
  })();
}

async function handleServerMessage(msg) {
    if (msg.type === 'room_list') {
      renderOpenRooms(msg.rooms);
    } else if (msg.type === 'room_created') {
      waitingRoomCode.textContent = msg.roomId;
      waitingBanner.classList.remove('hidden');
    } else if (msg.type === 'duel_started') {
      await ensureDuelScene();
      duelScene.setPaused(false);
      selectedShieldUids = [];
      shieldSelectionSubmitted = false;
      queuedAttackShieldUid = null;
      selectedShieldTriggerUids = [];
      selectionPendingId = null;
      clearTimeout(startingRevealTimer);
      startingRevealTimer = null;
      startingRevealKey = null;
      selectedStartingChoice = null;
      selectedStartingAttempt = null;
      waitingBanner.classList.add('hidden');
      lobbyOverlay.classList.add('hidden');
      hud.classList.remove('hidden');
      renderTutorialGuide();
      positionLeaveDuelButton();
    } else if (msg.type === 'game_state') {
      gameState = msg.state;
      const pending = gameState.pending;
      const nextSelectionId =
        pending && ['SHIELD_SELECTION', 'SHIELD_TRIGGER_ORDER'].includes(pending.type)
          ? pending.id
          : null;
      if (nextSelectionId !== selectionPendingId) {
        selectedShieldUids = [];
        shieldSelectionSubmitted = false;
        selectedShieldTriggerUids = [];
        selectionPendingId = nextSelectionId;
      }
      if (pending?.type === 'SHIELD_SELECTION' && pending.player === gameState.viewerIndex) {
        if (queuedAttackShieldUid && pending.validShieldUids.includes(queuedAttackShieldUid)) {
          selectedShieldUids = [queuedAttackShieldUid];
        }
        queuedAttackShieldUid = null;
      } else if (pending?.type !== 'BLOCKER_CHOICE') {
        queuedAttackShieldUid = null;
      }
      updateTutorialProgress(gameState);
      renderGameState();
      if (
        pending?.type === 'SHIELD_SELECTION' &&
        pending.player === gameState.viewerIndex &&
        !shieldSelectionSubmitted &&
        selectedShieldUids.length === pending.breakCount
      ) {
        submitShieldSelection(pending);
      }
    } else if (msg.type === 'error') {
      queuedAttackShieldUid = null;
      if (gameState?.pending?.type === 'SHIELD_SELECTION') {
        selectedShieldUids = [];
        shieldSelectionSubmitted = false;
        updateHighlights();
      }
      showToast(msg.message);
    } else if (msg.type === 'opponent_left') {
      showToast(msg.message);
      returnToLobby();
    }
}

async function sendAction(type, payload = {}) {
  if (!clientId) return false;
  try {
    const response = await fetch(`/api/message/${clientId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, ...payload })
    });
    if (!response.ok) throw new Error('Could not send game action');
    return true;
  } catch (error) {
    console.error(error);
    return false;
  }
}

function returnToLobby() {
  if (gameOverDialog.open) gameOverDialog.close();
  gameState = null;
  updateRotateScreenHint();
  selectedCard = null;
  tutorialActive = false;
  tutorialHidden = false;
  duelLogPanel.classList.remove('collapsed');
  btnToggleLog.setAttribute('aria-expanded', 'true');
  logChevron.textContent = '▼';
  duelScene?.setPaused(true);
  duelScene?.setSelection(null, [], false);
  tutorialGuide.classList.add('hidden');
  btnShowTutorial.classList.add('hidden');
  hud.classList.add('hidden');
  waitingBanner.classList.add('hidden');
  lobbyOverlay.classList.remove('hidden');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  sendAction('leave_room');
}

// Initialize Deck Builder
const deckBuilder = new DeckBuilder({
  onNotify: (msg) => showToast(msg),
  onSaveDeck: (saved) => {
    populateDeckSelect(saved.id);
    showToast(`Saved deck "${saved.name}"!`);
  }
});

btnOpenDeckBuilder.addEventListener('click', () => {
  const custom = loadCustomDecks().find((d) => d.id === deckSelect.value);
  deckBuilder.open(custom || null);
});

// Lobby Events
btnPlayBot.addEventListener('click', () => {
  tutorialActive = false;
  enterDuelDisplayMode();
  sendAction('play_bot', {
    name: playerNameInput.value.trim() || 'Duelist',
    ...getSelectedDeckPayload()
  });
});

btnTutorial.addEventListener('click', () => {
  tutorialActive = true;
  tutorialHidden = false;
  tutorialProgress = 0;
  tutorialLastEventId = null;
  duelLogPanel.classList.add('collapsed');
  btnToggleLog.setAttribute('aria-expanded', 'false');
  logChevron.textContent = '▶';
  enterDuelDisplayMode();
  sendAction('play_bot', {
    name: playerNameInput.value.trim() || 'Duelist',
    ...getSelectedDeckPayload()
  });
});

btnCreateRoom.addEventListener('click', () => {
  tutorialActive = false;
  enterDuelDisplayMode();
  sendAction('create_room', {
    name: playerNameInput.value.trim() || 'Player 1',
    ...getSelectedDeckPayload()
  });
});

btnJoinRoom.addEventListener('click', () => {
  const code = roomCodeInput.value.trim().toUpperCase();
  if (!code) return showToast('Enter a room code.');
  tutorialActive = false;
  enterDuelDisplayMode();
  sendAction('join_room', {
    roomId: code,
    name: playerNameInput.value.trim() || 'Player 2',
    ...getSelectedDeckPayload()
  });
});

btnRefreshRooms.addEventListener('click', () => sendAction('list_rooms'));
btnCancelRoom.addEventListener('click', () => {
  waitingBanner.classList.add('hidden');
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  sendAction('leave_room');
});
btnLeaveDuel.addEventListener('click', returnToLobby);
btnGameOverLobby.addEventListener('click', returnToLobby);
btnHideTutorial.addEventListener('click', () => {
  tutorialHidden = true;
  renderTutorialGuide();
});
btnShowTutorial.addEventListener('click', () => {
  tutorialHidden = false;
  renderTutorialGuide();
});
btnStopTutorial.addEventListener('click', () => {
  tutorialActive = false;
  tutorialHidden = false;
  renderTutorialGuide();
  showToast('Asisten tutorial ditutup. Duel tetap berjalan.');
});

btnEndTurn.addEventListener('click', () => {
  selectedCard = null;
  sendAction('end_turn');
});

function renderOpenRooms(rooms) {
  openRoomsList.innerHTML = '';
  if (!rooms || rooms.length === 0) {
    openRoomsList.innerHTML = '<div class="empty-rooms">No open rooms right now. Create one!</div>';
    return;
  }
  rooms.forEach((r) => {
    const row = document.createElement('div');
    row.className = 'room-item';
    row.innerHTML = `
      <div>
        <strong>${r.roomId}</strong> • ${r.hostName}
        <div style="font-size:11px;color:#94a3b8">${r.deckName}</div>
      </div>
    `;
    const btn = document.createElement('button');
    btn.className = 'btn btn-accent btn-sm';
    btn.textContent = 'Join';
    btn.addEventListener('click', () => {
      enterDuelDisplayMode();
      sendAction('join_room', {
        roomId: r.roomId,
        name: playerNameInput.value.trim() || 'Player 2',
        ...getSelectedDeckPayload()
      });
    });
    row.appendChild(btn);
    openRoomsList.appendChild(row);
  });
}

// ================= GAME STATE & INTERACTION =================

function renderInspector(entry) {
  if (!entry || entry.data.hidden) {
    cardInspector.className = 'inspector-card empty';
    cardInspector.innerHTML = '<div class="inspector-placeholder">Hover or click any face-up card on the 3D tabletop to inspect it.</div>';
    return;
  }
  const def = CARDS[entry.data.cardId];
  if (!def) return;
  const civilizations = getCardCivilizations(def).map((id) => CIVILIZATIONS[id]);
  const civ = civilizations[0] || CIVILIZATIONS.fire;
  const civLabel = civilizations.map((item) => `${item.symbol} ${item.name}`).join(' / ') || 'Colorless';
  const imgUrl = def.id.startsWith('dm_') && def.dataId ? `/api/card-img/${def.dataId}` : `/cards/${def.id}.webp`;
  cardInspector.className = 'inspector-card';
  cardInspector.innerHTML = `
    <img src="${imgUrl}" alt="${def.name}" style="width:100%;border-radius:10px;margin-bottom:8px;display:block;" onerror="this.style.display='none'" />
    <div class="insp-header">
      <span class="insp-name">${def.name}</span>
      <span class="insp-cost" style="border-color:${civ.color}">${def.cost}</span>
    </div>
    <div class="insp-meta" style="color:${civ.accent}">${civLabel} • ${def.race}</div>
    ${def.type === 'creature' ? `<div class="insp-power">⚡ Power: ${def.power + (entry.data.temporaryPowerBonus || 0)}${def.powerAttacker ? ` (+${def.powerAttacker} attacking)` : ''}</div>` : ''}
    ${entry.data.evolutionStackSize ? `<div class="insp-meta">Evolution stack: ${entry.data.evolutionStackSize + 1} cards</div>` : ''}
    <div class="insp-text">${def.text}</div>
  `;
}

function getEvolutionHostUids(evolutionDef) {
  const me = gameState?.players[gameState.viewerIndex];
  if (!me || !evolutionDef) return [];
  return me.battle
    .filter(
      (creature) =>
        canEvolveOnto(evolutionDef, CARDS[creature.cardId])
    )
    .map((creature) => creature.uid);
}

function beginEvolutionSelection(entry) {
  const evolutionDef = CARDS[entry.data.cardId];
  if (getEvolutionHostUids(evolutionDef).length === 0) {
    const civilizations = evolutionDef.evolution?.civilizations;
    const requirement = civilizations
      ? `creature dengan civilization ${civilizations.join('/ ')}`
      : `creature ras ${evolutionDef.race}`;
    showToast(`Kamu membutuhkan ${requirement} di arena.`);
    return;
  }
  selectedCard = { entry, mode: 'evolve' };
  renderSelectionActions();
  updateHighlights();
  promptBanner.classList.remove('hidden');
  promptActions.innerHTML = '';
  promptText.textContent = evolutionDef.evolution?.civilizations
    ? `Pilih creature dengan civilization ${evolutionDef.evolution.civilizations.join('/ ')} sebagai inang G-NEO.`
    : `Pilih ${evolutionDef.race} milikmu di arena sebagai inang evolusi.`;
}

function handleCardClick(entry) {
  if (!gameState || gameState.phase === 'GAME_OVER') return;
  const meIdx = gameState.viewerIndex;
  const p = gameState.pending;

  if (p && p.player === meIdx && p.type === 'SHIELD_SELECTION') {
    if (shieldSelectionSubmitted) return;
    if (p.validShieldUids.includes(entry.data.uid) && entry.zone === 'shields') {
      const selectedIndex = selectedShieldUids.indexOf(entry.data.uid);
      if (selectedIndex === -1 && selectedShieldUids.length < p.breakCount) {
        selectedShieldUids.push(entry.data.uid);
      } else if (selectedIndex !== -1) {
        selectedShieldUids.splice(selectedIndex, 1);
      }
      updateHighlights();
      if (selectedShieldUids.length === p.breakCount) {
        submitShieldSelection(p);
      }
    }
    return;
  }

  if (p && p.player === meIdx && p.type === 'SHIELD_TRIGGER_ORDER') {
    if (entry.isMine && entry.zone === 'hand' && p.validTriggerUids.includes(entry.data.uid)) {
      const selectedIndex = selectedShieldTriggerUids.indexOf(entry.data.uid);
      if (selectedIndex === -1) {
        selectedShieldTriggerUids.push(entry.data.uid);
      } else {
        selectedShieldTriggerUids.splice(selectedIndex, 1);
      }
      renderGameState();
    }
    return;
  }

  if (p && p.player === meIdx && p.type === 'REVOLUTION_CHANGE') {
    if (entry.isMine && entry.zone === 'hand' && p.validCardUids.includes(entry.data.uid)) {
      sendAction('resolve_revolution_change', { cardUid: entry.data.uid });
    }
    return;
  }

  // 1. Handle Pending Target Selection
  if (p && p.player === meIdx && p.type === 'SELECT_TARGET') {
    const valid = p.validTargets.some((t) => t.uid === entry.data.uid);
    if (valid) {
      sendAction('resolve_target', { targetUid: entry.data.uid });
      return;
    }
  }

  if (p && p.player === meIdx && p.type === 'EVOLUTION_CHOICE') {
    if (entry.isMine && entry.zone === 'battle' && p.validHostUids.includes(entry.data.uid)) {
      sendAction('resolve_evolution', { hostUid: entry.data.uid });
      return;
    }
  }

  // 2. Handle Pending Blocker Selection
  if (p && p.player === meIdx && p.type === 'BLOCKER_CHOICE') {
    if (p.validBlockers.includes(entry.data.uid)) {
      sendAction('resolve_blocker', { blockerUid: entry.data.uid });
      return;
    }
  }

  if (gameState.activePlayer !== meIdx || p) return;

  if (selectedCard?.mode === 'evolve') {
    if (entry.isMine && entry.zone === 'battle') {
      const evolutionDef = CARDS[selectedCard.entry.data.cardId];
      const hostDef = CARDS[entry.data.cardId];
      if (!canEvolveOnto(evolutionDef, hostDef)) {
        showToast('Pilih creature yang memenuhi syarat evolusi kartu.');
        return;
      }
      sendAction('play_card', {
        cardUid: selectedCard.entry.data.uid,
        evolutionHostUid: entry.data.uid
      });
      selectedCard = null;
      renderSelectionActions();
      updateHighlights();
    }
    return;
  }

  // 3. If we already selected an attacker, check if clicking a tapped enemy creature
  if (
    selectedCard &&
    selectedCard.mode === 'attack' &&
    !entry.isMine &&
    entry.zone === 'shields'
  ) {
    const attackShieldUid = entry.data.uid;
    queuedAttackShieldUid = attackShieldUid;
    const attackerUid = selectedCard.entry.data.uid;
    selectedCard = null;
    renderSelectionActions();
    updateHighlights();
    sendAction('declare_attack', {
      attackerUid,
      targetType: 'player'
    }).then((sent) => {
      if (sent || queuedAttackShieldUid !== attackShieldUid) return;
      queuedAttackShieldUid = null;
      showToast('Serangan gagal dikirim. Coba pilih shield lagi.');
    });
    return;
  }

  if (
    selectedCard &&
    selectedCard.mode === 'attack' &&
    !entry.isMine &&
    entry.zone === 'battle' &&
    entry.data.tapped &&
    CARDS[entry.data.cardId]?.type === 'creature'
  ) {
    sendAction('declare_attack', {
      attackerUid: selectedCard.entry.data.uid,
      targetType: 'creature',
      targetUid: entry.data.uid
    });
    selectedCard = null;
    updateHighlights();
    return;
  }

  // 4. Selecting our own card in Hand
  if (entry.isMine && entry.zone === 'hand') {
    selectedCard = { entry, mode: 'hand' };
    renderSelectionActions();
    updateHighlights();
    return;
  }

  // 5. Selecting our own ready creature in Battle Zone to Attack
  if (entry.isMine && entry.zone === 'battle') {
    if (CARDS[entry.data.cardId]?.type !== 'creature') {
      return showToast('Hanya creature yang dapat menyerang.');
    }
    if (entry.data.tapped) return showToast('This creature is already tapped.');
    if (entry.data.summoningSickness) return showToast('Summoning sickness: cannot attack this turn.');
    selectedCard = { entry, mode: 'attack' };
    renderSelectionActions();
    updateHighlights();
    return;
  }

  selectedCard = null;
  renderSelectionActions();
  updateHighlights();
}

function handleAttackPlayerClick() {
  if (!selectedCard || selectedCard.mode !== 'attack') return;
  sendAction('declare_attack', {
    attackerUid: selectedCard.entry.data.uid,
    targetType: 'player'
  });
  selectedCard = null;
  renderSelectionActions();
  updateHighlights();
}

function submitShieldSelection(pending) {
  shieldSelectionSubmitted = true;
  const shieldUids = [...selectedShieldUids];
  sendAction('resolve_shield_selection', { shieldUids }).then((sent) => {
    if (sent || gameState?.pending?.id !== pending.id) return;
    selectedShieldUids = [];
    shieldSelectionSubmitted = false;
    updateHighlights();
    showToast('Pilihan shield gagal dikirim. Coba pilih lagi.');
  });
}

function setCardActionContent(button, icon, label) {
  button.classList.add('card-action-btn');
  button.setAttribute('aria-label', label);
  button.title = label;

  const iconElement = document.createElement('span');
  iconElement.className = 'card-action-icon';
  iconElement.setAttribute('aria-hidden', 'true');
  iconElement.textContent = icon;

  const labelElement = document.createElement('span');
  labelElement.className = 'card-action-label';
  labelElement.textContent = label;
  button.replaceChildren(iconElement, labelElement);
}

function renderSelectionActions() {
  if (!selectedCard || !gameState) {
    selectionActions.classList.add('hidden');
    return;
  }
  const { entry, mode } = selectedCard;
  const def = CARDS[entry.data.cardId];
  const me = gameState.players[gameState.viewerIndex];

  selectionActions.classList.remove('hidden');
  selectionTitle.textContent = def.name;
  selectionButtons.innerHTML = '';

  if (mode === 'hand') {
    const btnPlay = document.createElement('button');
    btnPlay.className = 'btn btn-primary btn-sm';
    const isEvolution = isEvolutionCreature(def);
    const requiresEvolution = isEvolution && !def.evolution?.optional;
    const evolutionHosts = isEvolution ? getEvolutionHostUids(def) : [];
    const playLabel = requiresEvolution
      ? `Choose Evolution Host (${def.cost} Mana)`
      : `${def.type === 'creature' ? 'Summon' : def.type === 'tamaseed' ? 'Play' : 'Cast'} (${def.cost} Mana)`;
    const playIcon = requiresEvolution
      ? '⬆️'
      : def.type === 'spell'
        ? '✨'
        : def.type === 'tamaseed'
          ? '◈'
          : '⚔️';
    setCardActionContent(btnPlay, playIcon, playLabel);
    btnPlay.disabled = requiresEvolution && evolutionHosts.length === 0;
    btnPlay.addEventListener('click', () => {
      if (requiresEvolution) {
        beginEvolutionSelection(entry);
      } else {
        sendAction('play_card', { cardUid: entry.data.uid });
        selectedCard = null;
        renderSelectionActions();
        updateHighlights();
      }
    });
    selectionButtons.appendChild(btnPlay);

    if (isEvolution && def.evolution?.optional) {
      const btnEvolve = document.createElement('button');
      btnEvolve.className = 'btn btn-secondary btn-sm';
      setCardActionContent(btnEvolve, '⬆️', `Evolve onto compatible creature (${def.cost} Mana)`);
      btnEvolve.disabled = evolutionHosts.length === 0;
      btnEvolve.addEventListener('click', () => beginEvolutionSelection(entry));
      selectionButtons.appendChild(btnEvolve);
    }

    if (!me.chargedManaThisTurn) {
      const btnMana = document.createElement('button');
      btnMana.className = 'btn btn-secondary btn-sm';
      setCardActionContent(btnMana, '💎', 'Charge as Mana (1/turn)');
      btnMana.addEventListener('click', () => {
        sendAction('charge_mana', { cardUid: entry.data.uid });
        selectedCard = null;
        renderSelectionActions();
        updateHighlights();
      });
      selectionButtons.appendChild(btnMana);
    }
  } else if (mode === 'attack') {
    const btnAtkPlayer = document.createElement('button');
    btnAtkPlayer.className = 'btn btn-danger btn-sm';
    const oppShields = gameState.players[1 - gameState.viewerIndex].shields.length;
    const attackLabel = oppShields > 0 ? 'Attack Opponent Shields' : 'Direct Attack (Win!)';
    setCardActionContent(btnAtkPlayer, oppShields > 0 ? '⚔️' : '🏆', attackLabel);
    btnAtkPlayer.addEventListener('click', handleAttackPlayerClick);
    selectionButtons.appendChild(btnAtkPlayer);
  }

  if (mode === 'evolve') {
    const cancel = document.createElement('button');
    cancel.className = 'btn btn-secondary btn-sm';
    setCardActionContent(cancel, '↩️', 'Cancel Evolution');
    cancel.addEventListener('click', () => {
      selectedCard = { entry, mode: 'hand' };
      renderSelectionActions();
      updateHighlights();
      promptBanner.classList.add('hidden');
    });
    selectionButtons.appendChild(cancel);
  }

  const btnCancel = document.createElement('button');
  btnCancel.className = 'btn btn-ghost btn-sm';
  setCardActionContent(btnCancel, '✕', 'Cancel');
  btnCancel.addEventListener('click', () => {
    selectedCard = null;
    renderSelectionActions();
    updateHighlights();
  });
  selectionButtons.appendChild(btnCancel);
  requestAnimationFrame(positionSelectionActions);
}

function positionSelectionActions() {
  if (!selectedCard || !duelScene) return;
  const bounds = duelScene.getCardScreenBounds(selectedCard.entry.data.uid);
  if (!bounds) return;

  const halfWidth = selectionActions.offsetWidth / 2;
  const left = Math.max(halfWidth + 8, Math.min(bounds.x, window.innerWidth - halfWidth - 8));
  const bottom = Math.max(selectionActions.offsetHeight + 8, Math.min(bounds.top - 8, window.innerHeight - 8));
  selectionActions.style.left = `${left}px`;
  selectionActions.style.top = `${bottom}px`;
}

window.addEventListener('resize', positionSelectionActions);
window.addEventListener('resize', positionLeaveDuelButton);

function positionLeaveDuelButton() {
  if (!duelScene) return;
  const deckPosition = duelScene.getDeckScreenPosition();
  const buttonWidth = btnLeaveDuel.offsetWidth;
  const buttonHeight = btnLeaveDuel.offsetHeight;
  const left = Math.min(deckPosition.x + 8, window.innerWidth - buttonWidth - 8);
  const top = Math.max(
    buttonHeight / 2 + 8,
    Math.min(deckPosition.y, window.innerHeight - buttonHeight / 2 - 8)
  );
  btnLeaveDuel.style.left = `${left}px`;
  btnLeaveDuel.style.top = `${top}px`;
}

function updateHighlights() {
  if (!gameState || !duelScene) return;
  const meIdx = gameState.viewerIndex;
  const opp = gameState.players[1 - meIdx];
  const p = gameState.pending;

  if (p && p.player === meIdx) {
    if (p.type === 'SELECT_TARGET') {
      duelScene.setSelection(null, p.validTargets.map((t) => t.uid), false);
      return;
    }
    if (p.type === 'BLOCKER_CHOICE') {
      duelScene.setSelection(null, p.validBlockers, false);
      return;
    }
    if (p.type === 'EVOLUTION_CHOICE') {
      duelScene.setSelection(null, p.validHostUids, false);
      return;
    }
    if (p.type === 'SHIELD_SELECTION') {
      duelScene.setSelection(null, p.validShieldUids, false, selectedShieldUids);
      return;
    }
    if (p.type === 'SHIELD_TRIGGER_ORDER') {
      duelScene.setSelection(null, p.validTriggerUids, false);
      return;
    }
    if (p.type === 'REVOLUTION_CHANGE') {
      duelScene.setSelection(null, p.validCardUids, false);
      return;
    }
  }

  if (selectedCard && selectedCard.mode === 'attack') {
    const tappedEnemyUids = opp.battle.filter((c) => c.tapped).map((c) => c.uid);
    const attackTargetUids = [
      ...tappedEnemyUids,
      ...opp.shields.map((shield) => shield.uid)
    ];
    duelScene.setSelection(selectedCard.entry.data.uid, attackTargetUids, true);
    return;
  }

  if (selectedCard?.mode === 'evolve') {
    const evolutionDef = CARDS[selectedCard.entry.data.cardId];
    duelScene.setSelection(selectedCard.entry.data.uid, getEvolutionHostUids(evolutionDef), false);
    return;
  }

  duelScene.setSelection(selectedCard ? selectedCard.entry.data.uid : null, [], false);
}

function updateTutorialProgress(state) {
  if (!tutorialActive) return;
  const meIdx = state.viewerIndex;
  const event = state.lastEvent;

  if (state.phase === 'MAIN' && tutorialProgress === 0) {
    tutorialProgress = 1;
  }

  if (!event || event.id === tutorialLastEventId) return;
  tutorialLastEventId = event.id;

  if (tutorialProgress === 1 && event.type === 'charge_mana' && event.player === meIdx) {
    tutorialProgress = 2;
  } else if (
    tutorialProgress === 2 &&
    ['summon', 'spell'].includes(event.type) &&
    event.player === meIdx
  ) {
    tutorialProgress = 3;
  } else if (
    tutorialProgress === 3 &&
    event.type === 'attack_declare' &&
    event.attackerPlayer === meIdx &&
    event.targetType === 'player'
  ) {
    tutorialProgress = 4;
  } else if (tutorialProgress === 4 && event.type === 'shield_break') {
    tutorialProgress = 5;
  } else if (
    tutorialProgress === 5 &&
    event.type === 'turn_start' &&
    event.player !== meIdx
  ) {
    tutorialProgress = 6;
  } else if (
    tutorialProgress === 6 &&
    event.type === 'turn_start' &&
    event.player === meIdx
  ) {
    tutorialProgress = 7;
  }
}

function renderTutorialGuide() {
  const showGuide = tutorialActive && !tutorialHidden;
  tutorialGuide.classList.toggle('hidden', !showGuide);
  btnShowTutorial.classList.toggle('hidden', !tutorialActive || !tutorialHidden);
  btnEndTurn.classList.remove('tutorial-focus');
  if (!showGuide || !gameState) return;

  const meIdx = gameState.viewerIndex;
  const me = gameState.players[meIdx];
  const isMyTurn = gameState.activePlayer === meIdx && gameState.phase === 'MAIN';
  const pending = gameState.pending;
  const readyCreature = me.battle.some((card) => !card.tapped && !card.summoningSickness);
  const lessons = [
    {
      title: 'Tentukan pemain pertama',
      description: 'Pilih Batu, Gunting, atau Kertas. Pemenang Janken bermain lebih dulu; jika seri, pilih lagi.'
    },
    {
      title: isMyTurn ? 'Isi Mana' : 'Amati giliran lawan',
      description: isMyTurn
        ? 'Pindahkan satu kartu dari tangan ke zona Mana. Mana membayar biaya kartu, dan tiap giliran kamu dapat mengisi satu kartu.'
        : 'Pemain pertama tidak mengambil kartu pada giliran pertamanya. Tunggu lawan menyelesaikan giliran pembuka.'
    },
    {
      title: isMyTurn ? 'Mainkan kartu' : 'Tunggu giliranmu',
      description: isMyTurn
        ? 'Pilih creature atau spell yang mampu kamu bayar. Seret ke arena, atau pilih kartu lalu gunakan aksi yang tersedia.'
        : 'Perhatikan lawan memainkan kartu. Setelah gilirannya selesai, isi Mana dan mainkan kartu milikmu.'
    },
    {
      title: isMyTurn ? 'Serang lawan' : 'Tunggu kesempatan menyerang',
      description: isMyTurn
        ? readyCreature
          ? 'Pilih creature yang siap menyerang, lalu klik shield lawan atau creature lawan yang tapped. Jika shield habis, arahkan serangan langsung ke pemain.'
          : 'Creature yang baru dimainkan biasanya belum bisa menyerang pada giliran ini. Akhiri giliran; creature yang bertahan akan siap pada giliran berikutnya.'
        : 'Serangan hanya bisa dilakukan pada giliran pemiliknya. Creature yang baru dipanggil biasanya menunggu satu giliran.'
    },
    {
      title: 'Shield dan S-Trigger',
      description:
        pending?.type === 'SHIELD_SELECTION' && pending.player === meIdx
          ? `Pilih ${pending.breakCount} shield lawan yang disorot langsung di arena. Serangan diproses otomatis setelah semuanya dipilih.`
          : pending?.type === 'SHIELD_TRIGGER_ORDER' && pending.player === meIdx
            ? 'Pilih S-Trigger dari kartu yang baru didapat dan susun urutannya. Kartu yang tidak dipilih tetap di tangan.'
            : 'Shield yang di-break masuk ke tangan sebelum S-Trigger dideklarasikan. S-Trigger dapat digunakan gratis; ikuti prompt yang muncul.'
    },
    {
      title: isMyTurn ? 'Akhiri giliran' : 'Giliran berganti',
      description: isMyTurn
        ? 'Tekan Akhiri Giliran setelah selesai. Pada giliran berikutnya Mana di-untap dan kamu mengambil satu kartu.'
        : 'Saat giliran kembali kepadamu, Mana akan di-untap dan kamu mengambil satu kartu. Creature yang sudah di arena dapat menyerang.'
    }
  ];

  const complete = tutorialProgress >= lessons.length + 1;
  const lessonIndex = Math.min(tutorialProgress, lessons.length - 1);
  const lesson = lessons[lessonIndex];
  tutorialStepCount.textContent = complete
    ? 'TUTORIAL SELESAI'
    : `LANGKAH ${lessonIndex + 1} / ${lessons.length}`;
  tutorialProgressFill.style.width = `${Math.min(100, (tutorialProgress / lessons.length) * 100)}%`;

  if (gameState.phase === 'GAME_OVER' && !complete) {
    tutorialStepCount.textContent = 'DUEL BERAKHIR';
    tutorialTitle.textContent = 'Latihan selesai';
    tutorialDescription.textContent = 'Duel berakhir sebelum semua langkah dicoba. Kamu bisa memulai tutorial lagi dari halaman awal.';
  } else if (complete) {
    tutorialTitle.textContent = 'Dasar duel sudah dikuasai!';
    tutorialDescription.textContent = 'Kamu sudah mencoba alur dasar duel. Lanjutkan bermain bebas, atau tekan “Keluar dari tutorial” untuk menutup asisten.';
  } else {
    tutorialTitle.textContent = lesson.title;
    tutorialDescription.textContent = lesson.description;
  }

  btnEndTurn.classList.toggle(
    'tutorial-focus',
    isMyTurn && ((tutorialProgress === 3 && !readyCreature) || tutorialProgress === 5)
  );
}

function makeStartingCard({ className, sheetUrl, position, label, onClick, disabled = false }) {
  const card = document.createElement(onClick ? 'button' : 'div');
  card.className = className;
  if (onClick) {
    card.type = 'button';
    card.disabled = disabled;
    card.setAttribute('aria-label', label);
    card.addEventListener('click', onClick);
  }

  const artwork = document.createElement('span');
  artwork.className = 'starting-card-art';
  artwork.style.setProperty('--starting-card-sheet', `url("${sheetUrl}")`);
  artwork.style.setProperty('--starting-card-position', position);
  artwork.setAttribute('aria-hidden', 'true');
  card.appendChild(artwork);

  const caption = document.createElement('span');
  caption.className = 'starting-card-caption';
  caption.textContent = label;
  card.appendChild(caption);
  return card;
}

function renderStartingFlow() {
  const phase = gameState.phase;
  const meIdx = gameState.viewerIndex;
  const opponent = gameState.players[1 - meIdx];
  startingScreen.classList.remove('hidden');
  startingCards.innerHTML = '';
  startingResult.textContent = '';
  startingScreen.classList.toggle('starting-screen-reveal', phase === 'STARTING_REVEAL');
  startingScreen.classList.toggle('starting-screen-order-select', phase === 'STARTING_ORDER_SELECT');

  if (phase === 'STARTING_PLAYER') {
    if (selectedStartingAttempt !== gameState.startingAttempt) {
      selectedStartingAttempt = gameState.startingAttempt;
      selectedStartingChoice = null;
    }
    startingTitle.textContent = 'Pilih kartu Janken';
    startingStatus.textContent = `Ronde ${gameState.startingAttempt}: pilih batu, kertas, atau gunting.`;
    if (gameState.startingChoiceDone?.[meIdx] || selectedStartingChoice) {
      const selectedLabel = {
        rock: 'Batu',
        paper: 'Kertas',
        scissors: 'Gunting'
      }[selectedStartingChoice];
      startingStatus.textContent = selectedLabel
        ? `Pilihanmu: ${selectedLabel}. Menunggu ${opponent.name}...`
        : `Pilihan terkunci. Menunggu ${opponent.name}...`;
      if (selectedStartingChoice) {
        const index = { rock: '0%', paper: '50%', scissors: '100%' }[selectedStartingChoice];
        startingCards.appendChild(
          makeStartingCard({
            className: 'starting-card starting-card-selected',
            sheetUrl: jankenCardSheetUrl,
            position: index,
            label: selectedLabel
          })
        );
      }
      return;
    }

    for (const [choice, label, position] of [
      ['rock', 'Batu', '0%'],
      ['paper', 'Kertas', '50%'],
      ['scissors', 'Gunting', '100%']
    ]) {
      startingCards.appendChild(
        makeStartingCard({
          className: 'starting-card starting-card-choice',
          sheetUrl: jankenCardSheetUrl,
          position,
          label,
          onClick: () => {
            selectedStartingChoice = choice;
            selectedStartingAttempt = gameState.startingAttempt;
            renderStartingFlow();
            sendAction('choose_starting_player', { choice });
          }
        })
      );
    }
    return;
  }

  if (phase === 'STARTING_REVEAL') {
    const reveal = gameState.startingReveal;
    const winnerName = reveal?.winner == null ? null : gameState.players[reveal.winner].name;
    startingTitle.textContent = 'Hasil Janken';
    startingStatus.textContent = `Ronde ${reveal?.round ?? gameState.startingAttempt}`;
    for (const [index, choice] of (reveal?.choices || []).entries()) {
      const label = { rock: 'Batu', paper: 'Kertas', scissors: 'Gunting' }[choice];
      const position = { rock: '0%', paper: '50%', scissors: '100%' }[choice];
      startingCards.appendChild(
        makeStartingCard({
          className: `starting-card starting-card-reveal starting-card-player-${index + 1}`,
          sheetUrl: jankenCardSheetUrl,
          position,
          label: `${gameState.players[index].name}: ${label}`
        })
      );
    }
    startingResult.textContent = winnerName
      ? `${winnerName} menang!`
      : 'Seri! Bersiap untuk ronde berikutnya.';

    const revealKey = `${reveal?.round}:${reveal?.choices?.join('-')}`;
    if (startingRevealKey !== revealKey) {
      startingRevealKey = revealKey;
      clearTimeout(startingRevealTimer);
      startingRevealTimer = setTimeout(() => {
        startingRevealTimer = null;
        sendAction('advance_starting_reveal');
      }, 2800);
    }
    return;
  }

  clearTimeout(startingRevealTimer);
  startingRevealTimer = null;
  startingRevealKey = null;
  selectedStartingChoice = null;
  const winnerIdx = gameState.startingJankenWinner;
  const winner = gameState.players[winnerIdx];
  const isWinner = winnerIdx === meIdx;
  startingTitle.textContent = 'Pilih urutan bermain';
  startingStatus.textContent = isWinner
    ? 'Kamu menang suit. Pilih kapan ingin bermain.'
    : `${winner.name} menang suit dan sedang memilih urutan bermain.`;

  if (!isWinner) return;
  for (const [choice, label, position] of [
    ['first', 'Main pertama', '0%'],
    ['second', 'Main kedua', '100%']
  ]) {
    startingCards.appendChild(
      makeStartingCard({
        className: `starting-card starting-card-order starting-card-order-${choice}`,
        sheetUrl: turnOrderCardSheetUrl,
        position,
        label,
        onClick: () => {
          startingCards.querySelectorAll('button').forEach((button) => {
            button.disabled = true;
          });
          startingResult.textContent = `Kamu memilih ${label.toLowerCase()}...`;
          sendAction('choose_starting_order', { choice });
        }
      })
    );
  }
}

function renderGameState() {
  if (!gameState || !duelScene) return;
  updateRotateScreenHint();
  duelScene.updateState(gameState);

  const meIdx = gameState.viewerIndex;
  const oppIdx = 1 - meIdx;
  const me = gameState.players[meIdx];
  const opp = gameState.players[oppIdx];

  const countMana = (manaList) => {
    const untapped = manaList.filter((m) => !m.tapped).length;
    return `${untapped}/${manaList.length}`;
  };

  meNameEl.textContent = me.name;
  meStatsEl.textContent = `🛡️ ${me.shields.length} | 💎 ${countMana(me.mana)} | 📚 ${me.deckCount}`;

  oppNameEl.textContent = opp.name;
  oppStatsEl.textContent = `🛡️ ${opp.shields.length} | 💎 ${countMana(opp.mana)} | 📚 ${opp.deckCount}`;

  const isMyTurn = gameState.phase === 'MAIN' && gameState.activePlayer === meIdx;
  turnBadge.textContent =
    gameState.phase === 'STARTING_PLAYER'
      ? 'JANKEN • TENTUKAN PEMAIN PERTAMA'
      : `TURN ${gameState.turn} • ${isMyTurn ? 'GILIRANMU' : `${opp.name.toUpperCase()}'S TURN`}`;
  turnBadge.className = isMyTurn ? 'turn-badge' : 'turn-badge opp-turn';
  roomBadge.textContent = `ROOM: ${gameState.roomId}`;

  btnEndTurn.disabled =
    gameState.phase !== 'MAIN' || !isMyTurn || !!gameState.pending;
  renderTutorialGuide();

  // Render the Janken reveal and turn-order choice before showing normal duel prompts.
  const p = gameState.pending;
  if (
    ['STARTING_PLAYER', 'STARTING_REVEAL', 'STARTING_ORDER_SELECT'].includes(gameState.phase)
  ) {
    promptBanner.classList.add('hidden');
    promptActions.innerHTML = '';
    renderStartingFlow();
  } else if (p?.type === 'SHIELD_SELECTION') {
    startingScreen.classList.add('hidden');
    promptBanner.classList.add('hidden');
    promptActions.innerHTML = '';
  } else if (p && p.player === meIdx) {
    startingScreen.classList.add('hidden');
    promptBanner.classList.remove('hidden');
    promptActions.innerHTML = '';

    if (p.type === 'SELECT_TARGET') {
      promptText.textContent = `${p.cardName}: klik creature yang disorot di arena.`;
    } else if (p.type === 'EVOLUTION_CHOICE') {
      promptText.textContent = `${p.cardName}: pilih host evolusi yang disorot, atau tambahkan kartu ke tangan.`;
      const btnAddToHand = document.createElement('button');
      btnAddToHand.className = 'btn btn-secondary btn-sm';
      btnAddToHand.textContent = 'Tambahkan ke Tangan';
      btnAddToHand.addEventListener('click', () => sendAction('resolve_evolution', {}));
      promptActions.appendChild(btnAddToHand);
    } else if (p.type === 'BLOCKER_CHOICE') {
      promptText.textContent = 'Lawan sedang menyerang! Pilih blocker atau lewati:';
      const btnPass = document.createElement('button');
      btnPass.className = 'btn btn-ghost btn-sm';
      btnPass.style.background = '#0f172a';
      btnPass.textContent = 'Jangan Block';
      btnPass.addEventListener('click', () => sendAction('resolve_blocker', { blockerUid: null }));
      promptActions.appendChild(btnPass);
    } else if (p.type === 'REVOLUTION_CHANGE') {
      promptText.textContent = 'Pilih kartu Revolution Change yang disorot di tangan, atau lanjutkan serangan tanpa perubahan.';
      const btnPass = document.createElement('button');
      btnPass.className = 'btn btn-ghost btn-sm';
      btnPass.textContent = 'Lanjutkan Serangan';
      btnPass.addEventListener('click', () =>
        sendAction('resolve_revolution_change', { cardUid: null })
      );
      promptActions.appendChild(btnPass);
    } else if (p.type === 'SHIELD_TRIGGER_ORDER') {
      promptText.textContent = `Klik S-Trigger yang ingin digunakan sesuai urutan (${selectedShieldTriggerUids.length} dipilih). Yang tidak dipilih masuk ke tangan.`;
      const btnConfirm = document.createElement('button');
      btnConfirm.className = 'btn btn-primary btn-sm';
      btnConfirm.textContent = 'Selesaikan Deklarasi';
      btnConfirm.addEventListener('click', () =>
        sendAction('resolve_shield_triggers', { cardUids: [...selectedShieldTriggerUids] })
      );
      promptActions.appendChild(btnConfirm);
    }
  } else if (p && p.player !== meIdx) {
    startingScreen.classList.add('hidden');
    promptBanner.classList.remove('hidden');
    promptActions.innerHTML = '';
    promptText.textContent = `Menunggu ${opp.name} merespons...`;
  } else {
    startingScreen.classList.add('hidden');
    promptBanner.classList.add('hidden');
  }

  // Render Logs
  duelLogEl.innerHTML = '';
  gameState.logs.forEach((l) => {
    const div = document.createElement('div');
    div.className = 'log-entry';
    div.innerHTML = `<span class="log-turn">[T${l.turn}]</span>${l.msg}`;
    duelLogEl.appendChild(div);
  });
  duelLogEl.scrollTop = duelLogEl.scrollHeight;

  renderSelectionActions();
  updateHighlights();

  // Game Over Dialog
  if (gameState.phase === 'GAME_OVER' && !gameOverDialog.open) {
    const iWon = gameState.winner === meIdx;
    gameOverTitle.textContent = iWon ? '🏆 VICTORY!' : '💀 DEFEAT';
    gameOverReason.textContent = gameState.winReason;
    gameOverDialog.showModal();
  }
}

initializeApp();
