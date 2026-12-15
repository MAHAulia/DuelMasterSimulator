import test from 'node:test';
import assert from 'node:assert/strict';
import { CARDS, DECK_PRESETS, isEvolutionCreature } from '../shared/cards.js';
import { DuelGame } from '../server/gameEngine.js';

function createGame() {
  const game = new DuelGame('test', [{ name: 'A' }, { name: 'B' }], () => {});
  game.phase = 'MAIN';
  game.activePlayer = 0;
  return game;
}

function instance(uid, cardId, owner = 0, tapped = false, summoningSickness = false) {
  return { uid, cardId, owner, tapped, summoningSickness };
}

test('Evolution Creature requires a same-race host, preserves tapped state, and ignores summoning sickness', () => {
  const game = createGame();
  const player = game.players[0];
  const evolutionId = 'dm_0703_crystal_spinslicer';
  const host = instance('host', 'aqua_hulcus', 0, true, true);
  player.hand = [instance('evolution', evolutionId)];
  player.mana = Array.from({ length: CARDS[evolutionId].cost }, (_, i) =>
    instance(`mana-${i}`, 'aqua_guard')
  );
  player.battle = [host];

  assert.equal(isEvolutionCreature(CARDS[evolutionId]), true);
  assert.match(game.playCard(0, 'evolution').error, /choose one of your Liquid People/i);
  assert.equal(player.hand.length, 1);
  assert.equal(player.mana.some((card) => card.tapped), false);

  assert.deepEqual(game.playCard(0, 'evolution', false, host.uid), { ok: true });
  assert.equal(player.battle.length, 1);
  assert.equal(player.battle[0].cardId, evolutionId);
  assert.equal(player.battle[0].tapped, true);
  assert.equal(player.battle[0].summoningSickness, false);
  assert.deepEqual(player.battle[0].evolutionStack.map((card) => card.uid), [host.uid]);
});

test('destroying an Evolution Creature moves its source cards to the graveyard', () => {
  const game = createGame();
  const player = game.players[0];
  const host = instance('host', 'aqua_hulcus');
  const evolution = instance('evolution', 'dm_0703_crystal_spinslicer');
  evolution.evolutionStack = [host];
  player.battle = [evolution];
  game.pending = {
    type: 'SELECT_TARGET',
    player: 0,
    cardName: 'Test',
    effect: { type: 'destroy' },
    validTargets: [{ uid: evolution.uid, owner: 0 }]
  };

  assert.deepEqual(game.resolveTarget(0, evolution.uid), { ok: true });
  assert.equal(player.battle.length, 0);
  assert.deepEqual(player.graveyard.map((card) => card.uid), [host.uid, evolution.uid]);
});

test('declared Evolution S-Trigger asks for a legal host', () => {
  const game = createGame();
  const player = game.players[0];
  const host = instance('host', 'aqua_hulcus');
  const evolution = instance('evolution', 'dm_0703_crystal_spinslicer');
  player.hand = [evolution];
  player.battle = [host];
  game.pending = { type: 'SHIELD_TRIGGER_ORDER', player: 0, validTriggerUids: [evolution.uid] };

  assert.deepEqual(game.resolveShieldTriggers(0, [evolution.uid]), { ok: true });
  assert.equal(game.pending.type, 'EVOLUTION_CHOICE');
  assert.deepEqual(game.pending.validHostUids, [host.uid]);

  assert.deepEqual(game.resolveEvolution(0), { ok: true });
  assert.deepEqual(player.hand.map((card) => card.uid), [evolution.uid]);
  assert.equal(player.battle[0].uid, host.uid);
});

test('bot chooses a same-race Evolution host instead of stalling', () => {
  const game = createGame();
  const player = game.players[0];
  player.isBot = true;
  player.chargedManaThisTurn = true;
  player.hand = [instance('evolution', 'dm_0703_crystal_spinslicer')];
  player.battle = [instance('host', 'aqua_hulcus')];
  player.mana = Array.from({ length: 2 }, (_, i) => instance(`mana-${i}`, 'aqua_guard'));

  assert.equal(game.runBotStepIfNeeded(), true);
  assert.equal(player.battle.length, 1);
  assert.equal(player.battle[0].cardId, 'dm_0703_crystal_spinslicer');
  assert.equal(player.battle[0].evolutionStack[0].uid, 'host');
});

test('Evolution starter preset is a valid 40-card deck', () => {
  const deck = DECK_PRESETS.crystal_surge.cards;
  const counts = deck.reduce((result, id) => {
    result[id] = (result[id] || 0) + 1;
    return result;
  }, {});

  assert.equal(deck.length, 40);
  assert.ok(deck.every((id) => CARDS[id]));
  assert.ok(Object.values(counts).every((count) => count <= 4));
  assert.ok(deck.some((id) => isEvolutionCreature(CARDS[id])));
});
