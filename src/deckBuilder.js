import { CARDS, CIVILIZATIONS, getCardCivilizations, validateDeck } from '../shared/cards.js';

const STORAGE_KEY = 'duelmaster_custom_decks';
const PAGE_SIZE = 48;

export function loadCustomDecks() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveCustomDecks(decks) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(decks));
}

export class DeckBuilder {
  constructor({ onClose, onSaveDeck, onNotify }) {
    this.onClose = onClose;
    this.onSaveDeck = onSaveDeck;
    this.onNotify = onNotify;

    this.overlay = document.getElementById('deckbuilder-overlay');
    this.searchInput = document.getElementById('db-search');
    this.civSelect = document.getElementById('db-civ');
    this.typeSelect = document.getElementById('db-type');
    this.gridEl = document.getElementById('db-card-grid');
    this.pageInfoEl = document.getElementById('db-page-info');
    this.btnPrev = document.getElementById('db-prev');
    this.btnNext = document.getElementById('db-next');

    this.deckNameInput = document.getElementById('db-deck-name');
    this.deckCountEl = document.getElementById('db-deck-count');
    this.deckListEl = document.getElementById('db-deck-list');
    this.btnAutoFill = document.getElementById('db-autofill');
    this.btnClear = document.getElementById('db-clear');
    this.btnSave = document.getElementById('db-save');
    this.btnClose = document.getElementById('db-close');

    this.allCards = Object.values(CARDS);
    this.filtered = this.allCards;
    this.page = 0;
    this.editingId = null;
    this.deckCards = []; // array of cardIds (max 40)

    this._bindEvents();
  }

  _bindEvents() {
    const refilter = () => {
      this.page = 0;
      this._applyFilter();
    };
    this.searchInput.addEventListener('input', refilter);
    this.civSelect.addEventListener('change', refilter);
    this.typeSelect.addEventListener('change', refilter);

    this.btnPrev.addEventListener('click', () => {
      if (this.page > 0) {
        this.page--;
        this._renderGrid();
      }
    });
    this.btnNext.addEventListener('click', () => {
      const maxPage = Math.max(0, Math.ceil(this.filtered.length / PAGE_SIZE) - 1);
      if (this.page < maxPage) {
        this.page++;
        this._renderGrid();
      }
    });

    this.btnAutoFill.addEventListener('click', () => {
      const pool = this.filtered.length > 0 ? this.filtered : this.allCards;
      const counts = new Map();
      for (const id of this.deckCards) {
        const name = CARDS[id]?.name.trim().toLocaleLowerCase();
        if (name) counts.set(name, (counts.get(name) || 0) + 1);
      }
      let guard = 0;
      while (this.deckCards.length < 40 && guard < 500) {
        guard++;
        const pick = pool[Math.floor(Math.random() * pool.length)];
        const name = pick.name.trim().toLocaleLowerCase();
        if ((counts.get(name) || 0) < 4) {
          this.deckCards.push(pick.id);
          counts.set(name, (counts.get(name) || 0) + 1);
        }
      }
      this._renderDeck();
    });

    this.btnClear.addEventListener('click', () => {
      this.deckCards = [];
      this._renderDeck();
    });

    this.btnSave.addEventListener('click', () => {
      const deckError = validateDeck(this.deckCards);
      if (deckError) {
        this.onNotify(deckError);
        return;
      }
      const name = this.deckNameInput.value.trim() || 'My Custom Deck';
      const decks = loadCustomDecks();
      const id = this.editingId || `custom_${Date.now()}`;
      const saved = { id, name, cards: [...this.deckCards] };

      const idx = decks.findIndex((d) => d.id === id);
      if (idx >= 0) decks[idx] = saved;
      else decks.push(saved);

      saveCustomDecks(decks);
      this.close();
      this.onSaveDeck(saved);
    });

    this.btnClose.addEventListener('click', () => this.close());
  }

  open(existingDeck = null) {
    if (existingDeck) {
      this.editingId = existingDeck.id;
      this.deckNameInput.value = existingDeck.name;
      this.deckCards = [...existingDeck.cards];
    } else {
      this.editingId = null;
      this.deckNameInput.value = 'My Custom Deck';
      this.deckCards = [];
    }
    this.page = 0;
    this._applyFilter();
    this._renderDeck();
    this.overlay.classList.remove('hidden');
  }

  close() {
    this.overlay.classList.add('hidden');
    this.onClose?.();
  }

  _getCounts() {
    const counts = {};
    for (const id of this.deckCards) {
      counts[id] = (counts[id] || 0) + 1;
    }
    return counts;
  }

  _applyFilter() {
    const q = this.searchInput.value.trim().toLowerCase();
    const civ = this.civSelect.value;
    const type = this.typeSelect.value;

    this.filtered = this.allCards.filter((c) => {
      if (civ && !getCardCivilizations(c).includes(civ)) return false;
      if (type && c.type !== type) return false;
      if (q && !c.name.toLowerCase().includes(q) && !(c.race || '').toLowerCase().includes(q)) return false;
      return true;
    });
    this._renderGrid();
  }

  _getCardImgUrl(c) {
    return c.id.startsWith('dm_') && c.dataId ? `/api/card-img/${c.dataId}` : `/cards/${c.id}.webp`;
  }

  _addCard(cardId) {
    if (this.deckCards.length >= 40) {
      this.onNotify('Deck is already full (40/40 cards).');
      return;
    }
    const cardName = CARDS[cardId]?.name.trim().toLocaleLowerCase();
    const copiesByName = this.deckCards.filter(
      (id) => CARDS[id]?.name.trim().toLocaleLowerCase() === cardName
    ).length;
    if (copiesByName >= 4) {
      this.onNotify('Maximum 4 copies of a card allowed.');
      return;
    }
    this.deckCards.push(cardId);
    this._renderDeck();
  }

  _removeOne(cardId) {
    const idx = this.deckCards.lastIndexOf(cardId);
    if (idx !== -1) {
      this.deckCards.splice(idx, 1);
      this._renderDeck();
    }
  }

  _renderGrid() {
    const totalPages = Math.max(1, Math.ceil(this.filtered.length / PAGE_SIZE));
    const start = this.page * PAGE_SIZE;
    const slice = this.filtered.slice(start, start + PAGE_SIZE);

    this.pageInfoEl.textContent = `Page ${this.page + 1} / ${totalPages} (${this.filtered.length} cards)`;
    this.btnPrev.disabled = this.page === 0;
    this.btnNext.disabled = this.page >= totalPages - 1;

    this.gridEl.innerHTML = '';
    for (const c of slice) {
      const civs = getCardCivilizations(c).map((id) => CIVILIZATIONS[id]);
      const civ = civs[0] || CIVILIZATIONS.fire;
      const tile = document.createElement('div');
      tile.className = 'db-card-tile';
      tile.style.borderColor = civ.color;
      tile.innerHTML = `
        <img src="${this._getCardImgUrl(c)}" alt="${c.name}" loading="lazy" />
        <div class="db-card-meta">
          <div class="db-card-name" title="${c.name}">${c.name}</div>
          <div class="db-card-sub">${civs.map((item) => item.symbol).join('')} ${c.cost} • ${c.type === 'creature' ? `${c.power}` : c.type === 'tamaseed' ? 'Tamaseed' : 'Spell'}</div>
        </div>
      `;
      tile.addEventListener('click', () => this._addCard(c.id));
      this.gridEl.appendChild(tile);
    }
  }

  _renderDeck() {
    this.deckCountEl.textContent = `${this.deckCards.length} / 40 cards`;
    this.deckCountEl.style.color = this.deckCards.length === 40 ? '#22c55e' : '#f59e0b';

    const counts = this._getCounts();
    const uniqueIds = Object.keys(counts).sort((a, b) => (CARDS[a]?.cost || 0) - (CARDS[b]?.cost || 0));

    this.deckListEl.innerHTML = '';
    if (uniqueIds.length === 0) {
      this.deckListEl.innerHTML = '<div class="empty-rooms">Click cards on the left to add them (or click Auto-Fill 40).</div>';
      return;
    }

    for (const id of uniqueIds) {
      const c = CARDS[id];
      if (!c) continue;
      const civ = CIVILIZATIONS[getCardCivilizations(c)[0]] || CIVILIZATIONS.fire;
      const row = document.createElement('div');
      row.className = 'db-deck-row';
      row.innerHTML = `
        <span class="db-row-cost" style="background:${civ.color}">${c.cost}</span>
        <span class="db-row-name">${c.name}</span>
        <span class="db-row-qty">×${counts[id]}</span>
      `;
      const minus = document.createElement('button');
      minus.className = 'btn-mini';
      minus.textContent = '−';
      minus.addEventListener('click', () => this._removeOne(id));

      const plus = document.createElement('button');
      plus.className = 'btn-mini';
      plus.textContent = '+';
      plus.addEventListener('click', () => this._addCard(id));

      row.append(minus, plus);
      this.deckListEl.appendChild(row);
    }
  }
}
