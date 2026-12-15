import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { CARDS as EXISTING_CARDS } from '../shared/cards.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEARCH_URL = 'https://db.duelmasters.us/search';
const OUT_JSON = path.join(__dirname, '..', 'shared', 'allCards.json');

function decodeHtml(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

function slugify(str) {
  return str.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

async function main() {
  console.log(`Fetching ${SEARCH_URL} ...`);
  const res = await fetch(SEARCH_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const html = await res.text();

  const rowRegex = /<tr\s+class="results-row"\s+data-id="([^"]+)">([\s\S]*?)<\/tr>/gi;
  const tdRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;

  const existingByDataId = new Map();
  for (const c of Object.values(EXISTING_CARDS)) {
    if (c.dataId) {
      existingByDataId.set(String(c.dataId).padStart(4, '0'), c);
    }
  }

  const allCards = {};
  for (const [id, c] of Object.entries(EXISTING_CARDS)) {
    allCards[id] = { ...c };
  }

  const importedDataIds = new Set();
  let updated = 0;
  let added = 0;
  let match;
  while ((match = rowRegex.exec(html)) !== null) {
    const dataId = match[1].trim();
    const normalizedDataId = dataId.padStart(4, '0');
    if (importedDataIds.has(normalizedDataId)) {
      throw new Error(`Duplicate database card ID: ${dataId}`);
    }
    importedDataIds.add(normalizedDataId);

    const rowHtml = match[2];
    const tds = [];
    let tdMatch;
    tdRegex.lastIndex = 0;
    while ((tdMatch = tdRegex.exec(rowHtml)) !== null) {
      tds.push(tdMatch[1].trim());
    }
    if (tds.length < 10) {
      throw new Error(`Could not parse card row ${dataId}: expected at least 10 columns.`);
    }

    const rawName = decodeHtml(tds[1].replace(/<[^>]+>/g, ''));
    if (!rawName) {
      throw new Error(`Could not parse card row ${dataId}: card name is empty.`);
    }

    // Extract civilizations from title="..."
    const civTitles = [...tds[2].matchAll(/title="([^"]+)"/gi)].map((m) => m[1].toLowerCase());
    const validCivs = civTitles.filter((c) => ['fire', 'water', 'nature', 'light', 'darkness'].includes(c));
    const primaryCiv = validCivs[0] || 'fire';

    const cost = parseInt(tds[3].replace(/[^0-9]/g, ''), 10) || 1;
    const rawType = decodeHtml(tds[4].replace(/<[^>]+>/g, ''));
    const type = rawType.toLowerCase().includes('spell') ? 'spell' : 'creature';
    const race = decodeHtml(tds[5].replace(/<[^>]+>/g, '')) || (type === 'spell' ? 'Spell' : 'Creature');
    const rawPower = decodeHtml(tds[6].replace(/<[^>]+>/g, ''));
    const power = parseInt(rawPower.replace(/[^0-9]/g, ''), 10) || 0;
    const hasPlus = rawPower.includes('+');

    const setMatch = tds[9].match(/title="([^"]+)"/i);
    const setName = setMatch ? setMatch[1] : 'DM';

    const existing = existingByDataId.get(normalizedDataId);
    if (existing) {
      allCards[existing.id] = {
        ...existing,
        dataId,
        set: setName
      };
      updated++;
      continue;
    }

    const id = `dm_${dataId}_${slugify(rawName).slice(0, 28)}`;
    const keywords = [];
    if (hasPlus) keywords.push('powerAttacker');

    allCards[id] = {
      id,
      dataId,
      name: rawName,
      civ: primaryCiv,
      civs: validCivs.length > 1 ? validCivs : undefined,
      type,
      cost,
      power: type === 'creature' ? power : 0,
      race,
      set: setName,
      keywords,
      ...(hasPlus ? { powerAttacker: 2000 } : {}),
      text: `${setName} • ${rawType}${hasPlus ? ' • Power Attacker +2000' : ''}.`
    };
    added++;
  }

  if (importedDataIds.size === 0) {
    throw new Error('No card rows were found in the source database.');
  }

  fs.writeFileSync(OUT_JSON, JSON.stringify(allCards, null, 2));
  console.log(
    `Synced ${importedDataIds.size} source rows (${updated} updated, ${added} new). ` +
      `Total cards in shared/allCards.json: ${Object.keys(allCards).length}`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
