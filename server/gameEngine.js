import { CARDS, DECK_PRESETS } from '../shared/cards.js';

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export class DuelGame {
  constructor(roomId, playersMeta, onStateChange) {
    this.roomId = roomId;
    this.onStateChange = onStateChange;
    this.turn = 1;
    this.activePlayer = 0; // 0 or 1
    this.phase = 'MULLIGAN'; // MULLIGAN | MAIN | RESOLVE | GAME_OVER
    this.mulliganDone = [false, !!playersMeta[1]?.isBot];
    this.winner = null;
    this.winReason = '';
    this.logs = [];
    this.lastEvent = null; // For 3D VFX triggers (attack, shield_break, summon, spell, destroy)

    // Pending interactive prompts (blocker, shieldTrigger, selectTarget)
    this.pending = null;
    // Queue of remaining shield triggers if double breaker hits 2 triggers
    this.shieldTriggerQueue = [];

    this.players = [0, 1].map((idx) => {
      const meta = playersMeta[idx];
      const preset = DECK_PRESETS[meta.deckId] || DECK_PRESETS.fire_darkness;
      const rawCards =
        Array.isArray(meta.customDeck) && meta.customDeck.length >= 20
          ? meta.customDeck.filter((id) => CARDS[id])
          : preset.cards;
      const deckCards = shuffle(rawCards).map((cardId, i) => ({
        uid: `p${idx}_c${i}_${cardId}`,
        cardId,
        owner: idx,
        tapped: false,
        summoningSickness: false
      }));

      const shields = deckCards.splice(0, 5);
      const hand = deckCards.splice(0, 5);

      return {
        index: idx,
        name: meta.name || `Duelist ${idx + 1}`,
        isBot: !!meta.isBot,
        deckId: preset.id,
        deck: deckCards,
        hand,
        shields,
        mana: [],
        battle: [],
        graveyard: [],
        chargedManaThisTurn: false
      };
    });

    this.addLog('Duel dimulai! Pilih kartu untuk ditukar, atau simpan kartu awal.');
  }

  submitMulligan(playerIdx, cardUids = []) {
    if (this.phase !== 'MULLIGAN') {
      return { error: 'Tahap tukar kartu sudah berakhir.' };
    }
    if (this.mulliganDone[playerIdx]) {
      return { error: 'Kamu sudah menyelesaikan tukar kartu.' };
    }
    const p = this.players[playerIdx];
    const uniqueUids = [...new Set(Array.isArray(cardUids) ? cardUids : [])];

    for (const uid of uniqueUids) {
      const idx = p.hand.findIndex((c) => c.uid === uid);
      if (idx === -1) return { error: 'Selected card is not in your hand.' };
    }

    if (uniqueUids.length > 0) {
      const uidSet = new Set(uniqueUids);
      const kept = [];
      for (const c of p.hand) {
        if (uidSet.has(c.uid)) {
          p.deck.push(c);
        } else {
          kept.push(c);
        }
      }
      p.hand = kept;
      p.deck = shuffle(p.deck);
      this.drawCards(playerIdx, uniqueUids.length);
      this.addLog(`${p.name} menukar ${uniqueUids.length} kartu dan mengambil ${uniqueUids.length} kartu baru.`);
    } else {
      this.addLog(`${p.name} kept their opening hand.`);
    }

    this.mulliganDone[playerIdx] = true;
    if (this.mulliganDone[0] && this.mulliganDone[1]) {
      this.phase = 'MAIN';
      this.addLog(`Tahap tukar kartu selesai! ${this.players[0].name} bermain pertama (tanpa mengambil kartu pada giliran pertama).`);
      this.emitEvent('turn_start', { player: 0, turn: 1 });
    }
    if (uniqueUids.length > 0) {
      this.emitEvent('mulligan', { player: playerIdx, returnedUids: uniqueUids });
    }
    return { ok: true };
  }

  addLog(msg) {
    this.logs.push({ id: Date.now() + Math.random(), turn: this.turn, msg });
    if (this.logs.length > 40) this.logs.shift();
  }

  emitEvent(type, payload = {}) {
    this.lastEvent = { id: Date.now() + Math.random(), type, ...payload };
  }

  getCardDef(instance) {
    return CARDS[instance.cardId];
  }

  canPayMana(playerIdx, cardDef, free = false) {
    if (free) return true;
    const p = this.players[playerIdx];
    const untapped = p.mana.filter((m) => !m.tapped);
    if (untapped.length < cardDef.cost) return false;
    return untapped.some((m) => this.getCardDef(m).civ === cardDef.civ);
  }

  payMana(playerIdx, cardDef) {
    const p = this.players[playerIdx];
    const untapped = p.mana.filter((m) => !m.tapped);
    // Tap 1 matching civilization first
    const civMatchIdx = untapped.findIndex((m) => this.getCardDef(m).civ === cardDef.civ);
    if (civMatchIdx === -1 || untapped.length < cardDef.cost) return false;

    const toTap = [untapped[civMatchIdx]];
    for (let i = 0; i < untapped.length && toTap.length < cardDef.cost; i++) {
      if (i !== civMatchIdx) toTap.push(untapped[i]);
    }
    for (const m of toTap) m.tapped = true;
    return true;
  }

  drawCards(playerIdx, count) {
    const p = this.players[playerIdx];
    for (let i = 0; i < count; i++) {
      if (p.deck.length === 0) {
        this.endGame(1 - playerIdx, `${p.name} decked out!`);
        return;
      }
      const card = p.deck.shift();
      card.tapped = false;
      p.hand.push(card);
    }
  }

  endGame(winnerIdx, reason) {
    this.phase = 'GAME_OVER';
    this.winner = winnerIdx;
    this.winReason = reason;
    this.pending = null;
    this.addLog(`🏆 ${this.players[winnerIdx].name} wins! (${reason})`);
    this.emitEvent('game_over', { winner: winnerIdx, reason });
  }

  // ================= PLAYER ACTIONS =================

  chargeMana(playerIdx, cardUid) {
    if (this.phase !== 'MAIN' || this.activePlayer !== playerIdx || this.pending) {
      return { error: 'Cannot charge mana right now.' };
    }
    const p = this.players[playerIdx];
    if (p.chargedManaThisTurn) {
      return { error: 'You already charged mana this turn.' };
    }
    const idx = p.hand.findIndex((c) => c.uid === cardUid);
    if (idx === -1) return { error: 'Card not in hand.' };

    const [card] = p.hand.splice(idx, 1);
    card.tapped = false;
    p.mana.push(card);
    p.chargedManaThisTurn = true;
    const def = this.getCardDef(card);
    this.addLog(`${p.name} charged ${def.name} into Mana Zone.`);
    this.emitEvent('charge_mana', { player: playerIdx, uid: card.uid });
    return { ok: true };
  }

  playCard(playerIdx, cardUid, free = false) {
    if (!free && (this.phase !== 'MAIN' || this.activePlayer !== playerIdx || this.pending)) {
      return { error: 'Cannot play card right now.' };
    }
    const p = this.players[playerIdx];
    const idx = p.hand.findIndex((c) => c.uid === cardUid);
    if (idx === -1) return { error: 'Card not in hand.' };

    const card = p.hand[idx];
    const def = this.getCardDef(card);

    if (!this.canPayMana(playerIdx, def, free)) {
      return { error: `Not enough ${def.civ.toUpperCase()} mana (need ${def.cost}).` };
    }

    if (!free) {
      this.payMana(playerIdx, def);
    }
    p.hand.splice(idx, 1);

    return this._resolvePlayedCard(playerIdx, card, def, free);
  }

  _resolvePlayedCard(playerIdx, card, def, free = false) {
    const p = this.players[playerIdx];
    const tag = free ? ' (Shield Trigger!)' : '';

    if (def.type === 'creature') {
      card.tapped = false;
      card.summoningSickness = !def.keywords.includes('speedAttacker');
      p.battle.push(card);
      this.addLog(`${p.name} summoned ${def.name}${tag}!`);
      this.emitEvent('summon', { player: playerIdx, uid: card.uid, cardId: card.cardId });
    } else {
      p.graveyard.push(card);
      this.addLog(`${p.name} cast ${def.name}${tag}!`);
      this.emitEvent('spell', { player: playerIdx, uid: card.uid, cardId: card.cardId });
    }

    if (def.effect) {
      this._triggerEffect(playerIdx, def);
    } else if (this.shieldTriggerQueue.length > 0 && !this.pending) {
      this._promptNextShieldTrigger();
    }

    return { ok: true };
  }

  _getValidTargets(casterIdx, effect) {
    const enemyIdx = 1 - casterIdx;
    const enemyBattle = this.players[enemyIdx].battle;
    const myBattle = this.players[casterIdx].battle;

    switch (effect.type) {
      case 'destroy':
      case 'bounce':
        if (effect.target === 'anyCreature') {
          return [...enemyBattle, ...myBattle].map((c) => ({ uid: c.uid, owner: c.owner }));
        }
        return enemyBattle.map((c) => ({ uid: c.uid, owner: enemyIdx }));
      case 'destroyMaxPower':
        return enemyBattle
          .filter((c) => this.getCardDef(c).power <= effect.maxPower)
          .map((c) => ({ uid: c.uid, owner: enemyIdx }));
      case 'destroyUntappedEnemy':
        return enemyBattle
          .filter((c) => !c.tapped)
          .map((c) => ({ uid: c.uid, owner: enemyIdx }));
      case 'tapEnemy':
        return enemyBattle
          .filter((c) => !c.tapped)
          .map((c) => ({ uid: c.uid, owner: enemyIdx }));
      default:
        return [];
    }
  }

  _triggerEffect(casterIdx, def) {
    const eff = def.effect;
    const p = this.players[casterIdx];
    const enemy = this.players[1 - casterIdx];

    if (eff.type === 'draw') {
      this.drawCards(casterIdx, eff.count);
      this.addLog(`${p.name} drew ${eff.count} card(s).`);
    } else if (eff.type === 'ramp') {
      for (let i = 0; i < eff.count; i++) {
        if (p.deck.length > 0) {
          const top = p.deck.shift();
          top.tapped = false;
          p.mana.push(top);
        }
      }
      this.addLog(`${p.name} added ${eff.count} card(s) to Mana Zone.`);
    } else if (eff.type === 'tapAllEnemy') {
      let count = 0;
      for (const c of enemy.battle) {
        if (!c.tapped) {
          c.tapped = true;
          count++;
        }
      }
      this.addLog(`${def.name} tapped ${count} enemy creature(s)!`);
    } else if (eff.type === 'destroyAllMaxPower') {
      const destroyed = [];
      for (const pl of this.players) {
        pl.battle = pl.battle.filter((c) => {
          if (this.getCardDef(c).power <= eff.maxPower) {
            c.tapped = false;
            pl.graveyard.push(c);
            destroyed.push(this.getCardDef(c).name);
            return false;
          }
          return true;
        });
      }
      this.addLog(`${def.name} destroyed ${destroyed.length} creature(s) with ≤${eff.maxPower} power.`);
    } else {
      // Needs target selection
      const validTargets = this._getValidTargets(casterIdx, eff);
      if (validTargets.length > 0) {
        this.pending = {
          type: 'SELECT_TARGET',
          player: casterIdx,
          cardName: def.name,
          effect: eff,
          validTargets
        };
        return;
      } else {
        this.addLog(`${def.name} had no valid targets.`);
      }
    }

    if (this.shieldTriggerQueue.length > 0 && !this.pending) {
      this._promptNextShieldTrigger();
    }
  }

  resolveTarget(playerIdx, targetUid) {
    if (!this.pending || this.pending.type !== 'SELECT_TARGET' || this.pending.player !== playerIdx) {
      return { error: 'No target selection pending for you.' };
    }
    const valid = this.pending.validTargets.find((t) => t.uid === targetUid);
    if (!valid) return { error: 'Invalid target.' };

    const eff = this.pending.effect;
    const owner = this.players[valid.owner];
    const idx = owner.battle.findIndex((c) => c.uid === targetUid);
    if (idx !== -1) {
      const targetCard = owner.battle[idx];
      const targetDef = this.getCardDef(targetCard);

      if (eff.type === 'destroy' || eff.type === 'destroyMaxPower' || eff.type === 'destroyUntappedEnemy') {
        owner.battle.splice(idx, 1);
        targetCard.tapped = false;
        owner.graveyard.push(targetCard);
        this.addLog(`${targetDef.name} was destroyed!`);
        this.emitEvent('destroy', { player: valid.owner, uid: targetUid });
      } else if (eff.type === 'bounce') {
        owner.battle.splice(idx, 1);
        targetCard.tapped = false;
        targetCard.summoningSickness = false;
        owner.hand.push(targetCard);
        this.addLog(`${targetDef.name} was returned to ${owner.name}'s hand!`);
        this.emitEvent('bounce', { player: valid.owner, uid: targetUid });
      } else if (eff.type === 'tapEnemy') {
        targetCard.tapped = true;
        this.addLog(`${targetDef.name} was tapped!`);
      }
    }

    this.pending = null;
    if (this.shieldTriggerQueue.length > 0) {
      this._promptNextShieldTrigger();
    }
    return { ok: true };
  }

  declareAttack(playerIdx, attackerUid, targetType, targetUid = null) {
    if (this.phase !== 'MAIN' || this.activePlayer !== playerIdx || this.pending) {
      return { error: 'Cannot attack right now.' };
    }
    const p = this.players[playerIdx];
    const enemyIdx = 1 - playerIdx;
    const enemy = this.players[enemyIdx];

    const attacker = p.battle.find((c) => c.uid === attackerUid);
    if (!attacker) return { error: 'Attacker not in battle zone.' };
    if (attacker.tapped) return { error: 'Creature is already tapped.' };
    if (attacker.summoningSickness) return { error: 'Creature has summoning sickness.' };

    if (targetType === 'creature') {
      const target = enemy.battle.find((c) => c.uid === targetUid);
      if (!target) return { error: 'Target creature not found.' };
      if (!target.tapped) return { error: 'You can only attack tapped creatures.' };
    }

    attacker.tapped = true;
    const attackerDef = this.getCardDef(attacker);
    this.addLog(
      `${p.name}'s ${attackerDef.name} attacks ${targetType === 'player' ? enemy.name : 'an enemy creature'}!`
    );
    this.emitEvent('attack_declare', {
      attackerPlayer: playerIdx,
      attackerUid,
      targetType,
      targetUid
    });

    // Check if defender has untapped Blockers (cannot block if attacker is already attacking that specific blocker)
    const blockers = enemy.battle.filter(
      (c) => !c.tapped && this.getCardDef(c).keywords.includes('blocker') && c.uid !== targetUid
    );

    if (blockers.length > 0) {
      this.pending = {
        type: 'BLOCKER_CHOICE',
        player: enemyIdx,
        attackerPlayer: playerIdx,
        attackerUid,
        targetType,
        targetUid,
        validBlockers: blockers.map((b) => b.uid)
      };
      return { ok: true };
    }

    this._resolveAttack(playerIdx, attackerUid, targetType, targetUid);
    return { ok: true };
  }

  resolveBlocker(playerIdx, blockerUid = null) {
    if (!this.pending || this.pending.type !== 'BLOCKER_CHOICE' || this.pending.player !== playerIdx) {
      return { error: 'No blocker choice pending for you.' };
    }

    const { attackerPlayer, attackerUid, targetType, targetUid, validBlockers } = this.pending;
    const defender = this.players[playerIdx];

    if (blockerUid) {
      if (!validBlockers.includes(blockerUid)) {
        return { error: 'Invalid blocker.' };
      }
      const blocker = defender.battle.find((c) => c.uid === blockerUid);
      if (!blocker) return { error: 'Blocker not found.' };
      blocker.tapped = true;
      const bDef = this.getCardDef(blocker);
      this.addLog(`${defender.name} blocked with ${bDef.name}!`);
      this.pending = null;
      this._resolveCreatureBattle(attackerPlayer, attackerUid, playerIdx, blockerUid);
      return { ok: true };
    }

    // Passed on blocking
    this.pending = null;
    this._resolveAttack(attackerPlayer, attackerUid, targetType, targetUid);
    return { ok: true };
  }

  _resolveAttack(attackerPlayer, attackerUid, targetType, targetUid) {
    const defenderIdx = 1 - attackerPlayer;
    if (targetType === 'creature') {
      this._resolveCreatureBattle(attackerPlayer, attackerUid, defenderIdx, targetUid);
      return;
    }

    // Attacking player directly
    const attacker = this.players[attackerPlayer].battle.find((c) => c.uid === attackerUid);
    if (!attacker) return;
    const attackerDef = this.getCardDef(attacker);
    const defender = this.players[defenderIdx];

    if (defender.shields.length === 0) {
      this.endGame(attackerPlayer, `${attackerDef.name} landed a direct attack!`);
      return;
    }

    const breakCount = Math.min(
      defender.shields.length,
      attackerDef.keywords.includes('doubleBreaker') ? 2 : 1
    );

    const broken = defender.shields.splice(0, breakCount);
    this.addLog(`${attackerDef.name} broke ${breakCount} shield(s)!`);
    this.emitEvent('shield_break', { defender: defenderIdx, count: breakCount });

    for (const s of broken) {
      const sDef = this.getCardDef(s);
      if (sDef.keywords.includes('shieldTrigger')) {
        this.shieldTriggerQueue.push({ player: defenderIdx, card: s });
      } else {
        defender.hand.push(s);
      }
    }

    if (this.shieldTriggerQueue.length > 0) {
      this._promptNextShieldTrigger();
    }
  }

  _promptNextShieldTrigger() {
    if (this.shieldTriggerQueue.length === 0 || this.phase === 'GAME_OVER') return;
    const next = this.shieldTriggerQueue.shift();
    const def = this.getCardDef(next.card);
    this.pending = {
      type: 'SHIELD_TRIGGER',
      player: next.player,
      card: { ...next.card, def }
    };
  }

  resolveShieldTrigger(playerIdx, useTrigger) {
    if (!this.pending || this.pending.type !== 'SHIELD_TRIGGER' || this.pending.player !== playerIdx) {
      return { error: 'No shield trigger pending for you.' };
    }
    const { card } = this.pending;
    const def = this.getCardDef(card);
    const p = this.players[playerIdx];
    this.pending = null;

    if (useTrigger) {
      this._resolvePlayedCard(playerIdx, card, def, true);
    } else {
      p.hand.push(card);
      this.addLog(`${p.name} added ${def.name} to hand.`);
      if (this.shieldTriggerQueue.length > 0) {
        this._promptNextShieldTrigger();
      }
    }
    return { ok: true };
  }

  _resolveCreatureBattle(attackerPlayer, attackerUid, defenderPlayer, defenderUid) {
    const atkOwner = this.players[attackerPlayer];
    const defOwner = this.players[defenderPlayer];
    const atk = atkOwner.battle.find((c) => c.uid === attackerUid);
    const def = defOwner.battle.find((c) => c.uid === defenderUid);
    if (!atk || !def) return;

    const atkDef = this.getCardDef(atk);
    const defDef = this.getCardDef(def);

    const atkPower = atkDef.power + (atkDef.powerAttacker || 0);
    const defPower = defDef.power;

    const atkSlayer = atkDef.keywords.includes('slayer');
    const defSlayer = defDef.keywords.includes('slayer');

    let atkDies = atkPower <= defPower || defSlayer;
    let defDies = defPower <= atkPower || atkSlayer;

    if (defDies) {
      defOwner.battle = defOwner.battle.filter((c) => c.uid !== defenderUid);
      def.tapped = false;
      defOwner.graveyard.push(def);
      this.emitEvent('destroy', { player: defenderPlayer, uid: defenderUid });
    }
    if (atkDies) {
      atkOwner.battle = atkOwner.battle.filter((c) => c.uid !== attackerUid);
      atk.tapped = false;
      atkOwner.graveyard.push(atk);
      this.emitEvent('destroy', { player: attackerPlayer, uid: attackerUid });
    }

    if (atkDies && defDies) {
      this.addLog(`Battle: ${atkDef.name} (${atkPower}) & ${defDef.name} (${defPower}) destroyed each other!`);
    } else if (defDies) {
      this.addLog(`Battle: ${atkDef.name} (${atkPower}) destroyed ${defDef.name} (${defPower})!`);
    } else {
      this.addLog(`Battle: ${defDef.name} (${defPower}) defeated ${atkDef.name} (${atkPower})!`);
    }
  }

  endTurn(playerIdx) {
    if (this.phase !== 'MAIN' || this.activePlayer !== playerIdx || this.pending) {
      return { error: 'Cannot end turn right now.' };
    }
    const nextPlayer = 1 - playerIdx;
    this.activePlayer = nextPlayer;
    this.turn += 1;

    const np = this.players[nextPlayer];
    np.chargedManaThisTurn = false;

    // Untap step
    for (const c of np.mana) c.tapped = false;
    for (const c of np.battle) {
      c.tapped = false;
      c.summoningSickness = false;
    }

    // Draw step
    this.drawCards(nextPlayer, 1);
    if (this.phase !== 'GAME_OVER') {
      this.addLog(`--- Turn ${this.turn}: ${np.name}'s Turn ---`);
      this.emitEvent('turn_start', { player: nextPlayer, turn: this.turn });
    }
    return { ok: true };
  }

  // ================= AI BOT LOGIC =================

  runBotStepIfNeeded() {
    if (this.phase === 'GAME_OVER') return false;

    // 1. Handle bot pending prompts
    if (this.pending && this.players[this.pending.player].isBot) {
      const botIdx = this.pending.player;
      if (this.pending.type === 'BLOCKER_CHOICE') {
        // Block if we have a blocker that survives or has Slayer, or if we have <= 2 shields
        const atk = this.players[this.pending.attackerPlayer].battle.find(
          (c) => c.uid === this.pending.attackerUid
        );
        const atkPow = atk ? this.getCardDef(atk).power + (this.getCardDef(atk).powerAttacker || 0) : 0;
        const blockers = this.pending.validBlockers
          .map((uid) => this.players[botIdx].battle.find((c) => c.uid === uid))
          .filter(Boolean);

        const goodBlocker = blockers.find(
          (b) => this.getCardDef(b).power >= atkPow || this.getCardDef(b).keywords.includes('slayer')
        );
        if (goodBlocker) {
          this.resolveBlocker(botIdx, goodBlocker.uid);
        } else if (this.players[botIdx].shields.length <= 1 && blockers.length > 0) {
          this.resolveBlocker(botIdx, blockers[0].uid);
        } else {
          this.resolveBlocker(botIdx, null);
        }
        return true;
      }

      if (this.pending.type === 'SHIELD_TRIGGER') {
        this.resolveShieldTrigger(botIdx, true);
        return true;
      }

      if (this.pending.type === 'SELECT_TARGET') {
        // Prefer highest power enemy target
        const targets = this.pending.validTargets;
        const enemyTarget = targets.find((t) => t.owner !== botIdx) || targets[0];
        this.resolveTarget(botIdx, enemyTarget.uid);
        return true;
      }
    }

    // 2. Handle bot main turn
    if (this.pending || this.phase !== 'MAIN') return false;
    const botIdx = this.activePlayer;
    const bot = this.players[botIdx];
    if (!bot.isBot) return false;

    // Step A: Charge mana if haven't yet and have cards
    if (!bot.chargedManaThisTurn && bot.hand.length > 1 && bot.mana.length < 8) {
      // Charge highest cost card we can't play yet, or a duplicate
      const sorted = [...bot.hand].sort((a, b) => this.getCardDef(b).cost - this.getCardDef(a).cost);
      this.chargeMana(botIdx, sorted[0].uid);
      return true;
    }

    // Step B: Play affordable creature or spell
    const playable = bot.hand
      .filter((c) => this.canPayMana(botIdx, this.getCardDef(c)))
      .sort((a, b) => this.getCardDef(b).cost - this.getCardDef(a).cost);

    if (playable.length > 0) {
      const card = playable[0];
      const def = this.getCardDef(card);
      // Only play removal spell if there's an enemy creature
      const enemyHasCreatures = this.players[1 - botIdx].battle.length > 0;
      const isRemoval = def.type === 'spell' && def.effect && !['draw', 'ramp'].includes(def.effect.type);
      if (!isRemoval || enemyHasCreatures) {
        this.playCard(botIdx, card.uid);
        return true;
      }
    }

    // Step C: Attack with ready creatures
    const readyAttackers = bot.battle.filter((c) => !c.tapped && !c.summoningSickness);
    if (readyAttackers.length > 0) {
      const atk = readyAttackers[0];
      const enemy = this.players[1 - botIdx];
      const atkPow = this.getCardDef(atk).power + (this.getCardDef(atk).powerAttacker || 0);
      // Attack tapped enemy creature if we can beat it cleanly, else attack player
      const weakTapped = enemy.battle.find(
        (ec) => ec.tapped && this.getCardDef(ec).power < atkPow
      );
      if (weakTapped && enemy.shields.length > 1) {
        this.declareAttack(botIdx, atk.uid, 'creature', weakTapped.uid);
      } else {
        this.declareAttack(botIdx, atk.uid, 'player');
      }
      return true;
    }

    // Step D: End turn
    this.endTurn(botIdx);
    return true;
  }

  // ================= SANITIZED VIEW FOR CLIENT =================

  getStateForPlayer(viewerIdx) {
    const sanitizeCard = (c, hide) => {
      if (hide) return { uid: c.uid, hidden: true, tapped: c.tapped };
      return {
        uid: c.uid,
        cardId: c.cardId,
        owner: c.owner,
        tapped: c.tapped,
        summoningSickness: c.summoningSickness
      };
    };

    return {
      roomId: this.roomId,
      viewerIndex: viewerIdx,
      turn: this.turn,
      activePlayer: this.activePlayer,
      phase: this.phase,
      mulliganDone: this.mulliganDone,
      winner: this.winner,
      winReason: this.winReason,
      logs: this.logs,
      lastEvent: this.lastEvent,
      pending: this.pending,
      players: this.players.map((p) => {
        const isMe = p.index === viewerIdx;
        return {
          index: p.index,
          name: p.name,
          isBot: p.isBot,
          deckId: p.deckId,
          deckCount: p.deck.length,
          chargedManaThisTurn: p.chargedManaThisTurn,
          hand: p.hand.map((c) => sanitizeCard(c, !isMe)),
          shields: p.shields.map((c) => sanitizeCard(c, true)), // Shields are always face-down
          mana: p.mana.map((c) => sanitizeCard(c, false)),
          battle: p.battle.map((c) => sanitizeCard(c, false)),
          graveyard: p.graveyard.map((c) => sanitizeCard(c, false))
        };
      })
    };
  }
}
