import fs from 'node:fs/promises';

const BASE = 'https://teemo.dev/game-design/astroneer/wiki/';
const headers = { 'User-Agent': 'AstroneerCompanionBuilder/1.0 (personal non-commercial project)' };

function decode(s) {
  return s
    .replace(/&times;/g, '×')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}
function stripTags(s) {
  return decode(s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
}
function boxesToText(html) {
  return decode(
    html
      .replace(/<script[\s\S]*?<\/script>/g, '')
      .replace(/<style[\s\S]*?<\/style>/g, '')
      .replace(/<\/(p|div|li|h\d|tr|dd|dt)>/g, '\n')
      .replace(/<br\s*\/?>/g, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

const site = new Map();
for (const kind of ['items', 'modules', 'vehicles']) {
  const res = await fetch(`${BASE}${kind}/`, { headers });
  const html = await res.text();
  const seen = new Set();
  for (const m of html.matchAll(/<tr><td><a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const href = m[1];
    if (seen.has(href)) continue;
    seen.add(href);
    const name = stripTags(m[2]);
    if (!name) continue;
    const url = new URL(href, `${BASE}${kind}/`).href;
    if (!site.has(name)) site.set(name, { name, kind, url });
  }
  console.log(kind, 'entries', seen.size);
}
console.log('unique names', site.size);

const data = JSON.parse(await fs.readFile('research/companion-data.json', 'utf8'));
const names = data.items.map((it) => it.en);
const missing = [];
const wanted = [];
for (const name of names) {
  const hit = site.get(name);
  if (hit) wanted.push(hit);
  else missing.push(name);
}
console.log('matched', wanted.length, 'missing', missing.length);
if (missing.length) console.log('MISSING', missing.join(', '));

const out = {};
const errors = [];
async function fetchPage(entry) {
  const res = await fetch(entry.url, { headers });
  if (!res.ok) throw new Error(`${entry.url} HTTP ${res.status}`);
  const html = await res.text();
  const h1 = html.match(/<h1>([\s\S]*?)<\/h1>/)?.[1];
  const aside = html.match(/<aside class="wk-infobox"[\s\S]*?<\/aside>/)?.[0] ?? '';
  const text = boxesToText(aside);
  const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
  const field = (label) => {
    const line = lines.find((l) => l.startsWith(label + ' '));
    return line ? line.slice(label.length).trim() : null;
  };
  const kicker = stripTags(html.match(/<p class="wk-kicker">([\s\S]*?)<\/p>/)?.[1] ?? '');
  return {
    title: stripTags(h1 ?? entry.name),
    kind: entry.kind,
    url: entry.url,
    kicker,
    size: field('Size'),
    group: field('Group'),
    recipe: field('Recipe'),
    printedIn: field('Printed in'),
    unlock: field('Unlock cost'),
    internalId: field('Internal id'),
    infobox: text,
  };
}
for (let i = 0; i < wanted.length; i += 8) {
  const batch = wanted.slice(i, i + 8);
  const results = await Promise.allSettled(batch.map(fetchPage));
  for (let j = 0; j < results.length; j++) {
    const r = results[j];
    if (r.status === 'fulfilled') out[batch[j].name] = r.value;
    else errors.push(`${batch[j].name}: ${r.reason?.message ?? r.reason}`);
  }
  console.log('fetched', Math.min(i + 8, wanted.length), '/', wanted.length);
}
await fs.writeFile('research/gdl-items.json', JSON.stringify({ site: [...site.values()], pages: out, missing, errors }, null, 2));
console.log('errors', errors.length);
for (const e of errors) console.log(' !', e);
