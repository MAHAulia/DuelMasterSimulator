import {
  CARDS,
  DECK_PRESETS,
  getCardCivilizations,
  isEvolutionCreature,
  validateDeck
} from '../shared/cards.js';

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
    this.activePlayer = null;
    this.phase = 'STARTING_PLAYER'; // STARTING_PLAYER | MAIN | GAME_OVER
    this.startingChoices = [null, null];
    this.startingAttempt = 1;
    this.winner = null;
    this.winReason = '';
    this.logs = [];
    this.lastEvent = null; // For 3D VFX triggers (attack, shield_break, summon, spell, destroy)

    // Pending interactive prompts (blocker, shieldTrigger, selectTarget)
    this.pending = null;
    // Shield-trigger cards are declared in order after all broken shields reach hand.
    this.shieldTriggerQueue = [];
    this.deferredShieldCreatureEffects = [];
    this.turnStartEffectQueue = [];
    this.pendingTurnStartDrawPlayer = null;

    this.players = [0, 1].map((idx) => {
      const meta = playersMeta[idx];
      const preset = DECK_PRESETS[meta.deckId] || DECK_PRESETS.fire_darkness;
      if (meta.customDeck != null) {
        const deckError = validateDeck(meta.customDeck);
        if (deckError) throw new Error(deckError);
      }
      const rawCards = meta.customDeck ?? preset.cards;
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

    this.addLog('Kartu awal dibagikan. Tentukan pemain pertama dengan Janken.');
  }

  chooseStartingPlayer(playerIdx, choice) {
    if (this.phase !== 'STARTING_PLAYER') {
      return { error: 'Penentuan pemain pertama sudah selesai.' };
    }
    if (!this.players[playerIdx]) return { error: 'Pemain tidak ditemukan.' };
    if (!['rock', 'paper', 'scissors'].includes(choice)) {
      return { error: 'Pilihan Janken tidak valid.' };
    }
    if (this.startingChoices[playerIdx]) {
      return { error: 'Kamu sudah memilih untuk ronde Janken ini.' };
    }

    this.startingChoices[playerIdx] = choice;
    if (this.startingChoices.every(Boolean)) {
      const [first, second] = this.startingChoices;
      if (first === second) {
        this.addLog(`Janken seri pada ronde ${this.startingAttempt}. Pilih lagi.`);
        this.startingChoices = [null, null];
        this.startingAttempt += 1;
      } else {
        const firstWins =
          (first === 'rock' && second === 'scissors') ||
          (first === 'scissors' && second === 'paper') ||
          (first === 'paper' && second === 'rock');
        this.activePlayer = firstWins ? 0 : 1;
        this.phase = 'MAIN';
        this.addLog(`${this.players[this.activePlayer].name} menang Janken dan bermain pertama.`);
        this.addLog('Pemain pertama tidak mengambil kartu pada giliran pertamanya.');
        this.emitEvent('turn_start', { player: this.activePlayer, turn: 1 });
      }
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

  getEvolutionHosts(playerIdx, evolutionDef) {
    return this.players[playerIdx].battle.filter((creature) => {
      const def = this.getCardDef(creature);
      return def?.type === 'creature' && def.race === evolutionDef.race;
    });
  }

  _moveBattleCardToGraveyard(player, index) {
    const [card] = player.battle.splice(index, 1);
    if (!card) return null;

    for (const underCard of card.evolutionStack || []) {
      const { evolutionStack: _stack, ...sourceCard } = underCard;
      player.graveyard.push({ ...sourceCard, tapped: false });
    }
    card.tapped = false;
    delete card.evolutionStack;
    player.graveyard.push(card);
    return card;
  }

  _evolveCard(playerIdx, card, def, hostUid, deferEffect = false) {
    const player = this.players[playerIdx];
    const hostIndex = player.battle.findIndex(
      (creature) =>
        creature.uid === hostUid &&
        this.getCardDef(creature)?.type === 'creature' &&
        this.getCardDef(creature).race === def.race
    );
    if (hostIndex === -1) return { error: `Choose one of your ${def.race} creatures to evolve.` };

    const [host] = player.battle.splice(hostIndex, 1);
    const { evolutionStack = [], ...hostCard } = host;
    card.evolutionStack = [...evolutionStack, hostCard];
    card.tapped = host.tapped;
    card.summoningSickness = false;
    player.battle.splice(hostIndex, 0, card);
    this.addLog(`${player.name} evolved ${this.getCardDef(host).name} into ${def.name}!`);
    this.emitEvent('evolve', {
      player: playerIdx,
      uid: card.uid,
      hostUid: host.uid,
      cardId: card.cardId
    });
    if (def.effect) {
      if (deferEffect) this.deferredShieldCreatureEffects.push({ playerIdx, def });
      else this._triggerEffect(playerIdx, def);
    }
    return { ok: true };
  }

  canPayMana(playerIdx, cardDef, free = false) {
    if (free || cardDef.cost === 0) return true;
    const p = this.players[playerIdx];
    const untapped = p.mana.filter((m) => !m.tapped);
    if (untapped.length < cardDef.cost) return false;
    const requiredCivilizations = getCardCivilizations(cardDef);
    if (requiredCivilizations.length === 0) return true;
    return untapped.some((manaCard) =>
      getCardCivilizations(this.getCardDef(manaCard)).some((civ) => requiredCivilizations.includes(civ))
    );
  }

  payMana(playerIdx, cardDef) {
    const p = this.players[playerIdx];
    const untapped = p.mana.filter((m) => !m.tapped);
    if (cardDef.cost === 0) return true;
    if (untapped.length < cardDef.cost) return false;
    const requiredCivilizations = getCardCivilizations(cardDef);
    const matchingManaIdx =
      requiredCivilizations.length === 0
        ? 0
        : untapped.findIndex((manaCard) =>
            getCardCivilizations(this.getCardDef(manaCard)).some((civ) => requiredCivilizations.includes(civ))
          );
    if (matchingManaIdx === -1) return false;

    const toTap = [untapped[matchingManaIdx]];
    for (let i = 0; i < untapped.length && toTap.length < cardDef.cost; i++) {
      if (i !== matchingManaIdx) toTap.push(untapped[i]);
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
    card.tapped = getCardCivilizations(this.getCardDef(card)).length > 1;
    p.mana.push(card);
    p.chargedManaThisTurn = true;
    const def = this.getCardDef(card);
    this.addLog(`${p.name} charged ${def.name} into Mana Zone.`);
    this.emitEvent('charge_mana', { player: playerIdx, uid: card.uid });
    return { ok: true };
  }

  playCard(playerIdx, cardUid, free = false, evolutionHostUid = null) {
    if (!free && (this.phase !== 'MAIN' || this.activePlayer !== playerIdx || this.pending)) {
      return { error: 'Cannot play card right now.' };
    }
    const p = this.players[playerIdx];
    const idx = p.hand.findIndex((c) => c.uid === cardUid);
    if (idx === -1) return { error: 'Card not in hand.' };

    const card = p.hand[idx];
    const def = this.getCardDef(card);
    const isEvolution = isEvolutionCreature(def);
    let hostIndex = -1;

    if (isEvolution) {
      hostIndex = p.battle.findIndex(
        (creature) =>
          creature.uid === evolutionHostUid &&
          this.getCardDef(creature)?.type === 'creature' &&
          this.getCardDef(creature).race === def.race
      );
      if (hostIndex === -1) {
        return { error: `Choose one of your ${def.race} creatures to evolve.` };
      }
    } else if (evolutionHostUid) {
      return { error: 'Only an Evolution Creature can evolve onto another creature.' };
    }

    if (!this.canPayMana(playerIdx, def, free)) {
      const civLabel = getCardCivilizations(def).join('/').toUpperCase() || 'COLORLESS';
      return { error: `Not enough ${civLabel} mana (need ${def.cost}).` };
    }

    if (!free) {
      this.payMana(playerIdx, def);
    }
    p.hand.splice(idx, 1);

    if (isEvolution) {
      return this._evolveCard(playerIdx, card, def, evolutionHostUid);
    }

    return this._resolvePlayedCard(playerIdx, card, def, free);
  }

  _resolvePlayedCard(playerIdx, card, def, free = false, deferCreatureEffect = false) {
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

    if (def.effect && deferCreatureEffect) {
      this.deferredShieldCreatureEffects.push({ playerIdx, def });
    } else if (def.effect) {
      this._triggerEffect(playerIdx, def);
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
        for (let i = pl.battle.length - 1; i >= 0; i--) {
          const creature = pl.battle[i];
          if (this.getCardDef(creature).power <= eff.maxPower) {
            destroyed.push(this.getCardDef(creature).name);
            this._moveBattleCardToGraveyard(pl, i);
          }
        }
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
        this._moveBattleCardToGraveyard(owner, idx);
        this.addLog(`${targetDef.name} was destroyed!`);
        this.emitEvent('destroy', { player: valid.owner, uid: targetUid });
      } else if (eff.type === 'bounce') {
        owner.battle.splice(idx, 1);
        for (const underCard of targetCard.evolutionStack || []) {
          owner.graveyard.push({ ...underCard, tapped: false, evolutionStack: undefined });
        }
        delete targetCard.evolutionStack;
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
    this._continueTurnStartResolution();
    this._continueShieldTriggerResolution();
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

    const breakerCount = attackerDef.keywords.includes('tripleBreaker')
      ? 3
      : attackerDef.keywords.includes('doubleBreaker')
        ? 2
        : 1;
    const breakCount = Math.min(defender.shields.length, breakerCount);
    this.pending = {
      id: `${Date.now()}-${Math.random()}`,
      type: 'SHIELD_SELECTION',
      player: attackerPlayer,
      attackerUid,
      attackerName: attackerDef.name,
      defender: defenderIdx,
      breakCount,
      validShieldUids: defender.shields.map((shield) => shield.uid)
    };
  }

  resolveShieldSelection(playerIdx, shieldUids) {
    const pending = this.pending;
    if (!pending || pending.type !== 'SHIELD_SELECTION' || pending.player !== playerIdx) {
      return { error: 'Tidak ada pemilihan shield yang menunggu.' };
    }
    if (!Array.isArray(shieldUids)) return { error: 'Pilihan shield tidak valid.' };
    const uniqueUids = [...new Set(shieldUids)];
    if (uniqueUids.length !== pending.breakCount || uniqueUids.some((uid) => !pending.validShieldUids.includes(uid))) {
      return { error: `Pilih tepat ${pending.breakCount} shield yang akan di-break.` };
    }

    const defender = this.players[pending.defender];
    const broken = uniqueUids.map((uid) => defender.shields.find((shield) => shield.uid === uid));
    if (broken.some((card) => !card)) return { error: 'Shield yang dipilih sudah tidak tersedia.' };
    const brokenUids = new Set(uniqueUids);
    defender.shields = defender.shields.filter((shield) => !brokenUids.has(shield.uid));
    defender.hand.push(...broken);
    this.pending = null;

    this.addLog(`${pending.attackerName} broke ${broken.length} shield(s)!`);
    this.emitEvent('shield_break', { defender: pending.defender, count: broken.length });

    const validTriggerUids = broken
      .filter((card) => this.getCardDef(card).keywords.includes('shieldTrigger'))
      .map((card) => card.uid);
    if (validTriggerUids.length > 0) {
      this.pending = {
        id: `${Date.now()}-${Math.random()}`,
        type: 'SHIELD_TRIGGER_ORDER',
        player: pending.defender,
        validTriggerUids
      };
    }
    return { ok: true };
  }

  resolveShieldTriggers(playerIdx, cardUids) {
    const pending = this.pending;
    if (!pending || pending.type !== 'SHIELD_TRIGGER_ORDER' || pending.player !== playerIdx) {
      return { error: 'Tidak ada deklarasi S-Trigger yang menunggu.' };
    }
    if (!Array.isArray(cardUids)) return { error: 'Urutan S-Trigger tidak valid.' };
    const uniqueUids = [...new Set(cardUids)];
    if (uniqueUids.length !== cardUids.length || uniqueUids.some((uid) => !pending.validTriggerUids.includes(uid))) {
      return { error: 'Pilihan S-Trigger tidak valid.' };
    }

    const player = this.players[playerIdx];
    const selectedCards = uniqueUids.map((uid) => player.hand.find((card) => card.uid === uid));
    if (selectedCards.some((card) => !card)) return { error: 'Kartu S-Trigger tidak ditemukan di tangan.' };
    const selectedUids = new Set(uniqueUids);
    player.hand = player.hand.filter((card) => !selectedUids.has(card.uid));
    this.shieldTriggerQueue = selectedCards.map((card) => ({ player: playerIdx, card }));
    this.pending = null;
    this._continueShieldTriggerResolution();
    return { ok: true };
  }

  _continueShieldTriggerResolution() {
    while (!this.pending && this.phase !== 'GAME_OVER') {
      if (this.shieldTriggerQueue.length > 0) {
        const next = this.shieldTriggerQueue.shift();
        const def = this.getCardDef(next.card);
        if (isEvolutionCreature(def)) {
          const validHostUids = this.getEvolutionHosts(next.player, def).map((host) => host.uid);
          if (validHostUids.length === 0) {
            this.players[next.player].hand.push(next.card);
            this.addLog(`${def.name} had no valid Evolution host and stayed in ${this.players[next.player].name}'s hand.`);
            continue;
          }
          this.pending = {
            id: `${Date.now()}-${Math.random()}`,
            type: 'EVOLUTION_CHOICE',
            player: next.player,
            card: next.card,
            cardName: def.name,
            validHostUids
          };
          return;
        }
        this._resolvePlayedCard(next.player, next.card, def, true, def.type === 'creature');
        continue;
      }

      if (this.deferredShieldCreatureEffects.length > 0) {
        const { playerIdx, def } = this.deferredShieldCreatureEffects.shift();
        this._triggerEffect(playerIdx, def);
        continue;
      }
      return;
    }
  }

  resolveEvolution(playerIdx, hostUid = null) {
    const pending = this.pending;
    if (!pending || pending.type !== 'EVOLUTION_CHOICE' || pending.player !== playerIdx) {
      return { error: 'No Evolution host choice is pending for you.' };
    }

    const player = this.players[playerIdx];
    if (!hostUid) {
      player.hand.push(pending.card);
      this.addLog(`${pending.cardName} was added to ${player.name}'s hand.`);
      this.pending = null;
      this._continueTurnStartResolution();
      this._continueShieldTriggerResolution();
      return { ok: true };
    }
    if (!pending.validHostUids.includes(hostUid)) return { error: 'Invalid Evolution host.' };

    this.pending = null;
    const result = this._evolveCard(playerIdx, pending.card, this.getCardDef(pending.card), hostUid, true);
    this._continueTurnStartResolution();
    this._continueShieldTriggerResolution();
    return result;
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
      this._moveBattleCardToGraveyard(
        defOwner,
        defOwner.battle.findIndex((c) => c.uid === defenderUid)
      );
      this.emitEvent('destroy', { player: defenderPlayer, uid: defenderUid });
    }
    if (atkDies) {
      this._moveBattleCardToGraveyard(
        atkOwner,
        atkOwner.battle.findIndex((c) => c.uid === attackerUid)
      );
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

    // Untap step; start-of-turn abilities resolve before the draw step.
    for (const c of np.mana) c.tapped = false;
    for (const c of np.battle) {
      c.tapped = false;
      c.summoningSickness = false;
    }

    this.addLog(`--- Turn ${this.turn}: ${np.name}'s Turn ---`);
    this.emitEvent('turn_start', { player: nextPlayer, turn: this.turn });
    this.turnStartEffectQueue = np.battle
      .map((card) => ({ playerIdx: nextPlayer, def: this.getCardDef(card) }))
      .filter(({ def }) => def?.startOfTurnEffect);
    this.pendingTurnStartDrawPlayer = nextPlayer;
    this._continueTurnStartResolution();
    return { ok: true };
  }

  _continueTurnStartResolution() {
    while (!this.pending && this.phase !== 'GAME_OVER' && this.turnStartEffectQueue.length > 0) {
      const { playerIdx, def } = this.turnStartEffectQueue.shift();
      this._triggerEffect(playerIdx, { ...def, effect: def.startOfTurnEffect });
    }

    if (
      this.phase !== 'GAME_OVER' &&
      !this.pending &&
      this.turnStartEffectQueue.length === 0 &&
      this.pendingTurnStartDrawPlayer !== null
    ) {
      const playerIdx = this.pendingTurnStartDrawPlayer;
      this.pendingTurnStartDrawPlayer = null;
      this.drawCards(playerIdx, 1);
    }
  }

  // ================= AI BOT LOGIC =================

  runBotStepIfNeeded() {
    if (this.phase === 'GAME_OVER') return false;

    if (this.phase === 'STARTING_PLAYER') {
      const botIdx = this.players.findIndex((player, idx) => player.isBot && !this.startingChoices[idx]);
      if (botIdx === -1) return false;
      const choices = ['rock', 'paper', 'scissors'];
      this.chooseStartingPlayer(botIdx, choices[Math.floor(Math.random() * choices.length)]);
      return true;
    }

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

      if (this.pending.type === 'SHIELD_SELECTION') {
        this.resolveShieldSelection(botIdx, this.pending.validShieldUids.slice(0, this.pending.breakCount));
        return true;
      }

      if (this.pending.type === 'SHIELD_TRIGGER_ORDER') {
        this.resolveShieldTriggers(botIdx, this.pending.validTriggerUids);
        return true;
      }

      if (this.pending.type === 'EVOLUTION_CHOICE') {
        this.resolveEvolution(botIdx, this.pending.validHostUids[0]);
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
      .filter((c) => {
        const def = this.getCardDef(c);
        return (
          this.canPayMana(botIdx, def) &&
          (!isEvolutionCreature(def) || this.getEvolutionHosts(botIdx, def).length > 0)
        );
      })
      .sort((a, b) => this.getCardDef(b).cost - this.getCardDef(a).cost);

    if (playable.length > 0) {
      const card = playable[0];
      const def = this.getCardDef(card);
      // Only play removal spell if there's an enemy creature
      const enemyHasCreatures = this.players[1 - botIdx].battle.length > 0;
      const isRemoval = def.type === 'spell' && def.effect && !['draw', 'ramp'].includes(def.effect.type);
      if (!isRemoval || enemyHasCreatures) {
        const evolutionHostUid = isEvolutionCreature(def)
          ? this.getEvolutionHosts(botIdx, def)[0]?.uid
          : null;
        this.playCard(botIdx, card.uid, false, evolutionHostUid);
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
        summoningSickness: c.summoningSickness,
        evolutionStackSize: c.evolutionStack?.length || 0
      };
    };

    return {
      roomId: this.roomId,
      viewerIndex: viewerIdx,
      turn: this.turn,
      activePlayer: this.activePlayer,
      phase: this.phase,
      startingChoiceDone: this.startingChoices.map(Boolean),
      startingAttempt: this.startingAttempt,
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
