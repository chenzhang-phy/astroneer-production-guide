import fs from 'node:fs/promises';
import path from 'node:path';

const base = 'https://astroneer.wiki.gg/api.php';
const headers = {
  'User-Agent': 'AstroneerCompanionBuilder/1.0 (personal non-commercial project)',
  'Accept': 'application/json',
};
const pages = new Map();
let cont = {};
let round = 0;
do {
  const url = new URL(base);
  url.searchParams.set('action', 'query');
  url.searchParams.set('generator', 'embeddedin');
  url.searchParams.set('geititle', 'Template:Item');
  url.searchParams.set('geinamespace', '0');
  url.searchParams.set('geilimit', '50');
  url.searchParams.set('prop', 'revisions');
  url.searchParams.set('rvslots', 'main');
  url.searchParams.set('rvprop', 'content|timestamp');
  url.searchParams.set('format', 'json');
  url.searchParams.set('formatversion', '2');
  for (const [k, v] of Object.entries(cont)) url.searchParams.set(k, v);
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (data.error) throw new Error(JSON.stringify(data.error));
  for (const p of data.query?.pages ?? []) {
    const rev = p.revisions?.[0];
    if (rev) pages.set(p.title, { title: p.title, timestamp: rev.timestamp, content: rev.slots.main.content });
  }
  cont = data.continue ?? {};
  round++;
  console.log('round', round, 'pages', pages.size);
} while (Object.keys(cont).length);

const out = path.join(process.cwd(), 'research', 'wiki-items.json');
await fs.writeFile(out, JSON.stringify([...pages.values()], null, 2));
console.log('wrote', out, pages.size);
