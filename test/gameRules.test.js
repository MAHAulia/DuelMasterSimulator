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
  game.startingRevealUntil = Date.now() - 1;
  assert.deepEqual(game.advanceStartingReveal(), { ok: true });
  const jankenWinner = game.startingJankenWinner;
  const orderChoice = firstPlayer === jankenWinner ? 'first' : 'second';
  assert.deepEqual(game.chooseStartingOrder(jankenWinner, orderChoice), { ok: true });
  assert.equal(game.activePlayer, firstPlayer);
  assert.equal(game.phase, 'MAIN');
}

test('Janken ties repeat, and the winner is the first player', () => {
  const game = createGame();

  assert.deepEqual(game.chooseStartingPlayer(0, 'rock'), { ok: true });
  assert.deepEqual(game.chooseStartingPlayer(1, 'rock'), { ok: true });
  assert.equal(game.phase, 'STARTING_REVEAL');
  assert.deepEqual(game.startingReveal.choices, ['rock', 'rock']);
  game.startingRevealUntil = Date.now() - 1;
  assert.deepEqual(game.advanceStartingReveal(), { ok: true });
  assert.equal(game.phase, 'STARTING_PLAYER');
  assert.equal(game.startingAttempt, 2);
  assert.deepEqual(game.startingChoices, [null, null]);

  assert.deepEqual(game.chooseStartingPlayer(0, 'paper'), { ok: true });
  assert.deepEqual(game.chooseStartingPlayer(1, 'rock'), { ok: true });
  assert.equal(game.phase, 'STARTING_REVEAL');
  game.startingRevealUntil = Date.now() - 1;
  assert.deepEqual(game.advanceStartingReveal(), { ok: true });
  assert.equal(game.phase, 'STARTING_ORDER_SELECT');
  assert.deepEqual(game.chooseStartingOrder(0, 'first'), { ok: true });
  assert.equal(game.activePlayer, 0);
  assert.equal(game.phase, 'MAIN');
});

test('Janken winner sees both revealed choices and chooses first or second turn', () => {
  const game = createGame();
  assert.deepEqual(game.chooseStartingPlayer(0, 'rock'), { ok: true });
  assert.deepEqual(game.chooseStartingPlayer(1, 'scissors'), { ok: true });
  assert.equal(game.phase, 'STARTING_REVEAL');
  assert.deepEqual(game.startingReveal, {
    round: 1,
    choices: ['rock', 'scissors'],
    winner: 0
  });
  assert.match(game.advanceStartingReveal().error, /tunggu/i);

  game.startingRevealUntil = Date.now() - 1;
  assert.deepEqual(game.advanceStartingReveal(), { ok: true });
  assert.equal(game.phase, 'STARTING_ORDER_SELECT');
  assert.equal(game.startingJankenWinner, 0);
  assert.match(game.chooseStartingOrder(1, 'first').error, /pemenang Janken/i);
  assert.deepEqual(game.chooseStartingOrder(0, 'second'), { ok: true });
  assert.equal(game.activePlayer, 1);
  assert.equal(game.startingOrderChoice, 'second');
  assert.equal(game.phase, 'MAIN');
});

test('the bot automatically chooses Janken', () => {
  const game = createGame();
  game.players[1].isBot = true;

  assert.equal(game.runBotStepIfNeeded(), true);
  assert.ok(['rock', 'paper', 'scissors'].includes(game.startingChoices[1]));
  assert.equal(game.phase, 'STARTING_PLAYER');
});

test('a bot winner waits through the reveal and then chooses a turn order', () => {
  const game = createGame();
  game.players[1].isBot = true;
  assert.equal(game.runBotStepIfNeeded(), true);
  const botChoice = game.startingChoices[1];
  const losingHumanChoice = {
    rock: 'scissors',
    paper: 'rock',
    scissors: 'paper'
  }[botChoice];
  assert.deepEqual(game.chooseStartingPlayer(0, losingHumanChoice), { ok: true });
  assert.equal(game.startingReveal.winner, 1);

  game.startingRevealUntil = Date.now() - 1;
  assert.equal(game.runBotStepIfNeeded(), true);
  assert.equal(game.phase, 'STARTING_ORDER_SELECT');
  assert.equal(game.runBotStepIfNeeded(), true);
  assert.equal(game.phase, 'MAIN');
  assert.ok([0, 1].includes(game.activePlayer));
  assert.ok(['first', 'second'].includes(game.startingOrderChoice));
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

test('the Red Zone and Genesis meta presets contain valid tournament decklists', () => {
  const redZone = DECK_PRESETS.light_fire_nature_red_zone_2026;
  const genesis = DECK_PRESETS.genesis_dragon_loop_2026;

  assert.equal(redZone.cards.length, 40);
  assert.equal(genesis.cards.length, 40);
  assert.equal(validateDeck(redZone.cards), null);
  assert.equal(validateDeck(genesis.cards), null);
  assert.equal(redZone.cards.filter((id) => id === 'meta_rz_red_zone').length, 4);
  assert.equal(genesis.cards.filter((id) => id === 'meta_genesis_drache').length, 4);
});

test('Tamaseed permanents stay in battle, use Drache cost reduction, and cannot attack', () => {
  const game = createGame();
  const player = game.players[0];
  const tamaseed = instance('jasmine', 'meta_genesis_jasmine_tama');
  game.phase = 'MAIN';
  game.activePlayer = 0;
  player.hand = [tamaseed];
  player.battle = [instance('drache', 'meta_genesis_drache')];
  player.mana = [instance('nature-mana', 'faerie_life')];
  const rampedCard = player.deck[0];

  assert.equal(game._getPlayableCost(player, CARDS.meta_genesis_jasmine_tama), 1);
  assert.deepEqual(game.playCard(0, tamaseed.uid), { ok: true });
  assert.ok(player.battle.some((card) => card.uid === tamaseed.uid));
  assert.equal(player.graveyard.some((card) => card.uid === tamaseed.uid), false);
  assert.equal(player.mana.find((card) => card.uid === rampedCard.uid).tapped, true);
  assert.deepEqual(game.declareAttack(0, tamaseed.uid, 'player'), {
    error: 'Only creatures can attack.'
  });
  game.players[1].battle = [
    instance('permanent', 'meta_genesis_jasmine_tama', 1),
    instance('creature', 'aqua_guard', 1)
  ];
  assert.deepEqual(game._getValidTargets(0, { type: 'destroy' }), [
    { uid: 'creature', owner: 1 }
  ]);
});

test('G-NEO creatures can be summoned normally or evolved onto a matching civilization', () => {
  const game = createGame();
  const player = game.players[0];
  const drache = instance('drache', 'meta_genesis_drache');
  player.hand = [drache];
  player.battle = [instance('water-creature', 'aqua_guard')];
  player.mana = Array.from({ length: 3 }, (_, i) =>
    instance(`nature-mana-${i}`, 'faerie_life')
  );
  game.phase = 'MAIN';
  game.activePlayer = 0;

  assert.deepEqual(
    game.getEvolutionHosts(0, CARDS.meta_genesis_drache).map((card) => card.uid),
    ['water-creature']
  );
  assert.deepEqual(game.playCard(0, drache.uid, false, 'water-creature'), { ok: true });
  assert.equal(player.battle[0].uid, drache.uid);
  assert.equal(player.battle[0].evolutionStack[0].uid, 'water-creature');

  const normalGame = createGame();
  const normalRedZone = instance('red-zone', 'meta_rz_red_zone');
  normalGame.phase = 'MAIN';
  normalGame.activePlayer = 0;
  normalGame.players[0].hand = [normalRedZone];
  normalGame.players[0].mana = Array.from({ length: 6 }, (_, i) =>
    instance(`fire-mana-${i}`, 'immortal_baron')
  );
  assert.deepEqual(normalGame.playCard(0, normalRedZone.uid), { ok: true });
  assert.equal(normalGame.players[0].battle[0].uid, normalRedZone.uid);
  assert.equal(normalGame.players[0].battle[0].evolutionStack, undefined);
});

test('Kiyuri no ASM Radio summons two eligible creatures from the top five', () => {
  const game = createGame();
  const player = game.players[0];
  player.battle = [];
  player.deck = [
    instance('eligible-1', 'meta_rz_caddy_beetle'),
    instance('tama', 'meta_genesis_jasmine_tama'),
    instance('eligible-2', 'meta_rz_humpty_lupia'),
    instance('too-expensive', 'meta_rz_red_zone'),
    instance('eligible-3', 'meta_rz_pp_p')
  ];

  game._triggerEffect(0, CARDS.meta_rz_asm_radio);

  assert.deepEqual(player.battle.map((card) => card.uid), ['eligible-1', 'eligible-2']);
  assert.deepEqual(player.deck.map((card) => card.uid), ['tama', 'too-expensive', 'eligible-3']);
});

test('Pizzastar draws and grants speed attacker on entry; Red Zone removes lowest-power creatures', () => {
  const game = createGame();
  const pizza = instance('pizza', 'meta_rz_pizzastar');
  const drawn = instance('drawn', 'meta_rz_red_zone');
  const handCreature = instance('hand-creature', 'aqua_guard');
  game.phase = 'MAIN';
  game.activePlayer = 0;
  game.players[0].hand = [pizza, handCreature];
  game.players[0].deck = [drawn];
  game.players[0].mana = Array.from({ length: 3 }, (_, i) =>
    instance(`mana-${i}`, 'faerie_life')
  );

  assert.deepEqual(game.playCard(0, pizza.uid), { ok: true });
  assert.ok(game.players[0].hand.some((card) => card.uid === drawn.uid));
  assert.ok(game.players[0].battle.some((card) => card.uid === handCreature.uid));
  assert.equal(handCreature.summoningSickness, false);
  assert.equal(handCreature.temporaryPowerBonus, 3000);
  game.players[1].battle = [
    instance('target', 'meta_rz_humpty_lupia', 1, true)
  ];
  assert.deepEqual(game.declareAttack(0, handCreature.uid, 'creature', 'target'), { ok: true });
  assert.equal(game.players[1].battle.some((card) => card.uid === 'target'), false);
  assert.deepEqual(game.endTurn(0), { ok: true });
  assert.equal(handCreature.summoningSickness, true);
  assert.equal(handCreature.temporaryPowerBonus, undefined);

  const enemy = game.players[1];
  enemy.battle = [
    instance('weak-creature', 'aqua_guard', 1),
    instance('strong-creature', 'meta_rz_humpty_lupia', 1),
    instance('permanent', 'meta_genesis_jasmine_tama', 1)
  ];
  game._triggerEffect(0, CARDS.meta_rz_red_zone);
  assert.equal(enemy.battle.some((card) => card.uid === 'weak-creature'), false);
  assert.equal(enemy.battle.some((card) => card.uid === 'strong-creature'), true);
  assert.equal(enemy.battle.some((card) => card.uid === 'permanent'), true);
});

test('Joker alternate cost requires the configured number of Jokers', () => {
  const game = createGame();
  const player = game.players[0];
  const card = instance('jogimegagon', 'meta_jogimegagon');
  game.phase = 'MAIN';
  game.activePlayer = 0;
  player.hand = [card];
  player.battle = Array.from({ length: 3 }, (_, i) =>
    instance(`joker-${i}`, 'meta_king_slotton')
  );
  player.mana = Array.from({ length: 4 }, (_, i) =>
    instance(`mana-${i}`, 'immortal_baron')
  );

  assert.equal(game.canPayMana(0, CARDS.meta_jogimegagon), false);
  player.battle.push(instance('joker-4', 'meta_king_slotton'));
  assert.equal(game.canPayMana(0, CARDS.meta_jogimegagon), true);
  assert.deepEqual(game.playCard(0, card.uid), { ok: true });
  assert.equal(player.mana.filter((mana) => mana.tapped).length, 4);
});

test('Jojoojo Joker search returns a Joker creature and preserves the other top cards', () => {
  const game = createGame();
  const player = game.players[0];
  player.hand = [];
  const deckTop = [
    instance('joker-spell', 'meta_jojojo_jokers'),
    instance('non-joker', 'aqua_guard'),
    instance('joker-creature', 'meta_king_slotton'),
    instance('joker-creature-2', 'meta_dr_fujiyama')
  ];
  player.deck = [...deckTop];

  game._triggerEffect(0, CARDS.meta_jojojo_jokers);

  assert.deepEqual(player.hand.map((card) => card.uid), ['joker-creature']);
  assert.deepEqual(player.deck.map((card) => card.uid), [
    'joker-spell',
    'non-joker',
    'joker-creature-2'
  ]);
});

test('reduced-cost Brand returns to the bottom of the deck at end of turn', () => {
  const game = createGame();
  const player = game.players[0];
  const brand = instance('brand', 'meta_brand');
  game.phase = 'MAIN';
  game.activePlayer = 0;
  player.hand = [brand];
  player.mana = Array.from({ length: 3 }, (_, i) =>
    instance(`mana-${i}`, 'immortal_baron')
  );
  player.deck = [instance('next-draw', 'aqua_guard')];

  assert.deepEqual(game.playCard(0, brand.uid), { ok: true });
  assert.equal(player.battle[0].recycleAtEndTurn, true);
  assert.deepEqual(game.endTurn(0), { ok: true });
  assert.equal(player.hand.at(-1).uid, 'next-draw');
  assert.equal(player.deck[0].uid, brand.uid);
  assert.equal(player.battle.length, 0);
});

test('Revolution Change can replace an attacker and continue its declared attack', () => {
  const game = createGame();
  const player = game.players[0];
  const opponent = game.players[1];
  const attacker = instance('joker-attacker', 'meta_jogimegagon');
  const revolution = instance('journey', 'meta_jogiragon_journey');
  const target = instance('tapped-target', 'aqua_guard', 1, true);
  game.phase = 'MAIN';
  game.activePlayer = 0;
  player.battle = [attacker];
  player.hand = [revolution];
  opponent.battle = [target];

  assert.deepEqual(game.declareAttack(0, attacker.uid, 'creature', target.uid), { ok: true });
  assert.equal(game.pending.type, 'REVOLUTION_CHANGE');
  assert.match(game.resolveRevolutionChange(0, 'not-a-valid-card').error, /cannot Revolution Change/i);
  assert.equal(game.pending.type, 'REVOLUTION_CHANGE');

  assert.deepEqual(game.resolveRevolutionChange(0, revolution.uid), { ok: true });
  assert.equal(player.hand.some((card) => card.uid === attacker.uid), true);
  assert.equal(player.battle.some((card) => card.uid === revolution.uid && card.tapped), true);
  assert.equal(opponent.battle.some((card) => card.uid === target.uid), false);
  assert.equal(game.pending, null);
});
