import fs from 'node:fs/promises';

const data = JSON.parse(await fs.readFile('research/companion-data.json', 'utf8'));
const gdl = JSON.parse(await fs.readFile('research/gdl-items.json', 'utf8'));
const pages = gdl.pages;

function parseGdlRecipe(s) {
  if (!s) return null;
  const ingredients = [];
  const re = /(\d+)\s*×\s*([^;]+?)(?=;|$)/g;
  let m;
  while ((m = re.exec(s))) {
    ingredients.push({ name: m[2].trim(), amount: Number(m[1]) });
  }
  return ingredients;
}
function parseSize(size) {
  if (!size) return null;
  const m = size.match(/tier\s*(\d+)/i);
  if (m) return Number(m[1]);
  if (/^small/i.test(size)) return 1;
  if (/^medium/i.test(size)) return 2;
  if (/^large/i.test(size)) return 3;
  if (/^extra large/i.test(size)) return 4;
  return null;
}
const stationMap = {
  'Backpack': 'backpack',
  'Backpack Printer': 'backpack',
  'Small Printer': 'small-printer',
  'Medium Printer': 'medium-printer',
  'Large Printer': 'large-printer',
  'Smelting Furnace': 'smelting-furnace',
  'Chemistry Lab': 'chemistry-lab',
  'Soil Centrifuge': 'soil-centrifuge',
  'Atmospheric Condenser': 'atmospheric-condenser',
  'Trade Platform': 'trade-platform',
};
const diffs = [];
for (const item of data.items) {
  const g = pages[item.en];
  if (!g) continue;
  const grecipe = parseGdlRecipe(g.recipe);
  if (!grecipe) {
    diffs.push({ item: item.en, type: 'no gdl recipe', gdl: g.recipe, wiki: item.recipe });
    continue;
  }
  const ours = new Map(item.recipe.ingredients.map((i) => [i.name ? i.name : i.id, i.amount]));
  const theirs = new Map(grecipe.map((i) => [i.name, i.amount]));
  // convert ids back to English names
  const idToEn = new Map([...data.items, ...data.resources].map((x) => [x.id, x.en]));
  const oursEn = new Map([...ours.entries()].map(([k, v]) => [idToEn.get(k) ?? k, v]));
  let same = oursEn.size === theirs.size;
  if (same) for (const [k, v] of oursEn) if (theirs.get(k) !== v) same = false;
  if (!same) {
    diffs.push({
      item: item.en,
      type: 'recipe',
      gdl: g.recipe,
      wiki: [...oursEn.entries()].map(([k, v]) => `${v}x ${k}`).join('; '),
    });
  }
  const gstations = String(g.printedIn || '')
    .split(/\s*,\s*/)
    .map((s) => stationMap[s] ?? s)
    .filter(Boolean);
  if (gstations.length && !gstations.includes(item.station)) {
    diffs.push({ item: item.en, type: 'station', gdl: g.printedIn, wiki: item.station });
  }
  const gsize = parseSize(g.size);
  if (gsize && gsize !== item.tier) {
    diffs.push({ item: item.en, type: 'size', gdl: g.size, wiki: item.tier });
  }
  if (item.unlock.type === 'bytes' && g.unlock) {
    const gcost = Number(g.unlock.replace(/[^\d]/g, ''));
    if (gcost && gcost !== item.unlock.cost) {
      diffs.push({ item: item.en, type: 'unlock cost', gdl: g.unlock, wiki: item.unlock.cost });
    }
  }
}
console.log('diffs', diffs.length);
for (const d of diffs) console.log(JSON.stringify(d));
await fs.writeFile('research/gdl-diffs.json', JSON.stringify(diffs, null, 2));
