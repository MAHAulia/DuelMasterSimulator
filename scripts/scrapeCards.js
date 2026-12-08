import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { CARDS } from '../shared/cards.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.join(__dirname, '..', 'public', 'cards');
fs.mkdirSync(OUT_DIR, { recursive: true });

const SEARCH_URL = 'https://db.duelmasters.us/search';
const IMG_BASE = 'https://img.duelmasters.us';

function normalizeName(str) {
  return str
    .toLowerCase()
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function main() {
  console.log(`Fetching ${SEARCH_URL} ...`);
  const res = await fetch(SEARCH_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();

  // Parse all <tr class="results-row" data-id="XXXX"> ... <td>num</td><td>Card Name</td>
  const rowRegex = /<tr\s+class="results-row"\s+data-id="([^"]+)">\s*<td>[^<]*<\/td>\s*<td>([^<]+)<\/td>/gi;
  const dbCards = [];
  let match;
  while ((match = rowRegex.exec(html)) !== null) {
    dbCards.push({
      dataId: match[1].trim(),
      name: match[2].trim(),
      norm: normalizeName(match[2])
    });
  }

  console.log(`Parsed ${dbCards.length} cards from /search.`);
  fs.writeFileSync(path.join(OUT_DIR, 'scraped-index.json'), JSON.stringify(dbCards, null, 2));

  const matchedIds = [];
  const unmatched = [];

  for (const card of Object.values(CARDS)) {
    const targetNorm = normalizeName(card.name);
    // Exact match first, then partial match
    let hit = dbCards.find((d) => d.norm === targetNorm);
    if (!hit) {
      hit = dbCards.find((d) => d.norm.includes(targetNorm) || targetNorm.includes(d.norm));
    }

    if (!hit) {
      unmatched.push(card.name);
      continue;
    }

    const imgUrl = `${IMG_BASE}/${hit.dataId}.webp`;
    const outPath = path.join(OUT_DIR, `${card.id}.webp`);
    try {
      const imgRes = await fetch(imgUrl);
      if (!imgRes.ok) {
        console.warn(`Failed ${imgUrl}: HTTP ${imgRes.status}`);
        unmatched.push(card.name);
        continue;
      }
      const buf = Buffer.from(await imgRes.arrayBuffer());
      fs.writeFileSync(outPath, buf);
      matchedIds.push(card.id);
      console.log(`✓ ${card.name} -> ${card.id}.webp (${hit.dataId})`);
    } catch (err) {
      console.warn(`Error downloading ${imgUrl}:`, err.message);
      unmatched.push(card.name);
    }
  }

  console.log(`\nDone! Downloaded ${matchedIds.length}/${Object.keys(CARDS).length} cards.`);
  if (unmatched.length > 0) {
    console.log('Unmatched cards:', unmatched);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
