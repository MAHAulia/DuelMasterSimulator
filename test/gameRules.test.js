import test from 'node:test';
import assert from 'node:assert/strict';
import { CARDS, DECK_PRESETS, validateDeck } from '../shared/cards.js';
import { DuelGame } from '../server/gameEngine.js';

function createGame() {
  return new DuelGame('rules-test', [{ name: 'A' }, { name: 'B' }], () => {});
}

function instance(uid, cardId, owner = 0, tapped = false, summoningSickness = false) {
  return { uid, cardId, owner, tapped, summoningSickness };
}

function startAs(game, firstPlayer = 0) {
  const choices = firstPlayer === 0 ? ['rock', 'scissors'] : ['scissors', 'rock'];
  assert.deepEqual(game.chooseStartingPlayer(0, choices[0]), { ok: true });
  assert.deepEqual(game.chooseStartingPlayer(1, choices[1]), { ok: true });
  assert.equal(game.activePlayer, firstPlayer);
  assert.equal(game.phase, 'MAIN');
}

test('Janken ties repeat, and the winner is the first player', () => {
  const game = createGame();

  assert.deepEqual(game.chooseStartingPlayer(0, 'rock'), { ok: true });
  assert.deepEqual(game.chooseStartingPlayer(1, 'rock'), { ok: true });
  assert.equal(game.phase, 'STARTING_PLAYER');
  assert.equal(game.startingAttempt, 2);
  assert.deepEqual(game.startingChoices, [null, null]);

  assert.deepEqual(game.chooseStartingPlayer(0, 'paper'), { ok: true });
  assert.deepEqual(game.chooseStartingPlayer(1, 'rock'), { ok: true });
  assert.equal(game.activePlayer, 0);
  assert.equal(game.phase, 'MAIN');
});

test('the bot automatically chooses Janken', () => {
  const game = createGame();
  game.players[1].isBot = true;

  assert.equal(game.runBotStepIfNeeded(), true);
  assert.ok(['rock', 'paper', 'scissors'].includes(game.startingChoices[1]));
  assert.equal(game.phase, 'STARTING_PLAYER');
});

test('the first player skips their first draw; the next player draws normally', () => {
  const game = createGame();
  startAs(game, 1);

  assert.equal(game.players[1].deck.length, 30);
  assert.equal(game.players[1].hand.length, 5);
  assert.deepEqual(game.endTurn(1), { ok: true });
  assert.equal(game.players[1].deck.length, 30);
  assert.equal(game.players[0].deck.length, 29);
  assert.equal(game.players[0].hand.length, 6);
});

test('a broken-shield batch reaches the hand before S-Trigger declaration', () => {
  const game = createGame();
  startAs(game);
  const attacker = game.players[0];
  const defender = game.players[1];
  attacker.battle = [instance('attacker', 'crimson_wyvern')];
  defender.shields = [
    instance('ordinary-shield', 'bolshack_sentinel', 1),
    instance('trigger-shield', 'tornado_flame', 1)
  ];

  assert.deepEqual(game.declareAttack(0, 'attacker', 'player'), { ok: true });
  assert.equal(game.pending.type, 'SHIELD_SELECTION');
  assert.equal(game.pending.breakCount, 2);

  assert.deepEqual(game.resolveShieldSelection(0, ['trigger-shield', 'ordinary-shield']), { ok: true });
  assert.equal(defender.shields.length, 0);
  assert.ok(defender.hand.some((card) => card.uid === 'ordinary-shield'));
  assert.ok(defender.hand.some((card) => card.uid === 'trigger-shield'));
  assert.equal(game.pending.type, 'SHIELD_TRIGGER_ORDER');
  assert.deepEqual(game.pending.validTriggerUids, ['trigger-shield']);

  assert.deepEqual(game.resolveShieldTriggers(1, []), { ok: true });
  assert.equal(game.pending, null);
  assert.ok(defender.hand.some((card) => card.uid === 'trigger-shield'));
});

test('triple breakers select three shields', () => {
  const game = createGame();
  startAs(game);
  const attacker = game.players[0];
  const originalKeywords = CARDS.crimson_wyvern.keywords;
  CARDS.crimson_wyvern.keywords = [...originalKeywords, 'tripleBreaker'];
  attacker.battle = [instance('attacker', 'crimson_wyvern')];
  game.players[1].shields = [
    instance('shield-1', 'aqua_guard', 1),
    instance('shield-2', 'aqua_guard', 1),
    instance('shield-3', 'aqua_guard', 1),
    instance('shield-4', 'aqua_guard', 1)
  ];

  try {
    assert.deepEqual(game.declareAttack(0, 'attacker', 'player'), { ok: true });
    assert.equal(game.pending.breakCount, 3);
    assert.deepEqual(game.resolveShieldSelection(0, ['shield-1', 'shield-2', 'shield-3']), { ok: true });
    assert.equal(game.players[1].shields.length, 1);
  } finally {
    CARDS.crimson_wyvern.keywords = originalKeywords;
  }
});

test('declared S-Triggers resolve in the defender-selected order', () => {
  const game = createGame();
  startAs(game);
  game.players[0].battle = [instance('attacker', 'crimson_wyvern')];
  game.players[1].shields = [
    instance('trigger-a', 'tornado_flame', 1),
    instance('trigger-b', 'tornado_flame', 1)
  ];

  assert.deepEqual(game.declareAttack(0, 'attacker', 'player'), { ok: true });
  assert.deepEqual(game.resolveShieldSelection(0, ['trigger-a', 'trigger-b']), { ok: true });
  assert.deepEqual(game.resolveShieldTriggers(1, ['trigger-b', 'trigger-a']), { ok: true });
  assert.deepEqual(game.players[1].graveyard.map((card) => card.uid), ['trigger-b', 'trigger-a']);
});

test('drawing the last card is safe; attempting to draw from an empty deck loses', () => {
  const game = createGame();
  game.players[0].deck = [instance('last-card', 'aqua_guard')];

  game.drawCards(0, 1);
  assert.equal(game.phase, 'STARTING_PLAYER');
  assert.equal(game.players[0].deck.length, 0);
  assert.equal(game.players[0].hand.at(-1).uid, 'last-card');

  game.drawCards(0, 1);
  assert.equal(game.phase, 'GAME_OVER');
  assert.equal(game.winner, 1);
});

test('start-of-turn effects resolve before the regular draw', () => {
  const game = createGame();
  startAs(game);
  const player = game.players[1];
  const originalEffect = CARDS.aqua_guard.startOfTurnEffect;
  CARDS.aqua_guard.startOfTurnEffect = { type: 'ramp', count: 1 };
  player.battle = [instance('turn-trigger', 'aqua_guard', 1)];
  const rampedCard = player.deck[0];
  const regularDraw = player.deck[1];

  try {
    assert.deepEqual(game.endTurn(0), { ok: true });
    assert.ok(player.mana.some((card) => card.uid === rampedCard.uid));
    assert.ok(player.hand.some((card) => card.uid === regularDraw.uid));
  } finally {
    if (originalEffect === undefined) delete CARDS.aqua_guard.startOfTurnEffect;
    else CARDS.aqua_guard.startOfTurnEffect = originalEffect;
  }
});

test('multicolor mana enters tapped and can satisfy either matching civilization', () => {
  const game = createGame();
  const player = game.players[0];
  const manaCiv = CARDS.aqua_guard.civ;
  const spellCiv = CARDS.aqua_hulcus.civ;
  const spellCost = CARDS.aqua_hulcus.cost;
  CARDS.aqua_guard.civ = ['water', 'light'];
  CARDS.aqua_hulcus.civ = ['water', 'light'];
  CARDS.aqua_hulcus.cost = 2;

  try {
    game.phase = 'MAIN';
    game.activePlayer = 0;
    player.hand = [instance('to-mana', 'aqua_guard')];
    assert.deepEqual(game.chargeMana(0, 'to-mana'), { ok: true });
    assert.equal(player.mana[0].tapped, true);

    player.mana = [
      instance('multicolor', 'aqua_guard', 0, true),
      instance('fire-mana', 'immortal_baron'),
      instance('nature-mana', 'faerie_life')
    ];
    assert.equal(game.canPayMana(0, CARDS.aqua_hulcus), false);

    player.mana[0].tapped = false;
    assert.equal(game.canPayMana(0, CARDS.aqua_hulcus), true);
    assert.equal(game.payMana(0, CARDS.aqua_hulcus), true);
    assert.equal(player.mana.filter((card) => card.tapped).length, 2);
  } finally {
    CARDS.aqua_guard.civ = manaCiv;
    CARDS.aqua_hulcus.civ = spellCiv;
    CARDS.aqua_hulcus.cost = spellCost;
  }
});

test('deck validation enforces 40 cards and the four-copy limit', () => {
  const preset = DECK_PRESETS.fire_darkness.cards;
  assert.equal(validateDeck(preset), null);
  assert.ok(Object.values(DECK_PRESETS).every((deck) => validateDeck(deck.cards) === null));
  assert.match(validateDeck(preset.slice(1)), /exactly 40/i);
  assert.match(validateDeck(Array(5).fill('aqua_guard').concat(preset.slice(5, 40))), /more than 4 copies/i);
  assert.match(validateDeck(Array(40).fill('missing-card')), /Unknown card/i);

  const printings = ['dm_0103_dimension_gate', 'dm_0466_dimension_gate'];
  const fillerIds = [];
  const usedNames = new Set([CARDS[printings[0]].name.toLocaleLowerCase()]);
  for (const [id, card] of Object.entries(CARDS)) {
    const name = card.name.toLocaleLowerCase();
    if (!usedNames.has(name)) {
      usedNames.add(name);
      fillerIds.push(id);
      if (fillerIds.length === 35) break;
    }
  }
  assert.match(
    validateDeck([...Array(3).fill(printings[0]), ...Array(2).fill(printings[1]), ...fillerIds]),
    /Dimension Gate/
  );
  assert.throws(
    () => new DuelGame('invalid-deck', [{ customDeck: preset.slice(1) }, { name: 'B' }], () => {}),
    /exactly 40/i
  );
});
