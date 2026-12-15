import test from 'node:test';
import assert from 'node:assert/strict';
import { CARDS } from '../shared/cards.js';

const missingPrintings = [
  '0019', '0029', '0050', '0063', '0090', '0098',
  '0417', '0423', '0468', '0695', '0753'
];

test('card database keeps every printing identified by a unique data ID', () => {
  const cardsWithDataId = Object.values(CARDS).filter((card) => card.dataId);
  const dataIds = cardsWithDataId.map((card) => String(card.dataId));
  assert.equal(new Set(dataIds).size, dataIds.length);

  for (const dataId of missingPrintings) {
    assert.ok(cardsWithDataId.some((card) => String(card.dataId) === dataId), `missing printing ${dataId}`);
  }
});
