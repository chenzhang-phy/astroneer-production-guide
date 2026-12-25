import fs from 'node:fs/promises';

const pages = JSON.parse(await fs.readFile('research/wiki-items.json', 'utf8'));

function extractTemplate(content, name = 'Item') {
  const start = content.search(new RegExp(`\\{\\{${name}\\s*\\n`));
  if (start < 0) return null;
  let depth = 0;
  let i = start;
  while (i < content.length - 1) {
    if (content[i] === '{' && content[i + 1] === '{') {
      depth++;
      i += 2;
    } else if (content[i] === '}' && content[i + 1] === '}') {
      depth--;
      i += 2;
      if (depth === 0) return content.slice(start + 2, i - 2);
    } else {
      i++;
    }
  }
  return null;
}

const rows = [];
for (const p of pages) {
  const body = extractTemplate(p.content);
  if (!body) {
    console.log('NO ITEM TEMPLATE:', p.title);
    continue;
  }
  const fields = {};
  for (const line of body.split('\n')) {
    const fm = line.match(/^\s*\|\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/);
    if (fm) fields[fm[1]] = fm[2].trim();
  }
  rows.push({ page: p.title, timestamp: p.timestamp, ...fields });
}
await fs.writeFile('research/items-parsed.json', JSON.stringify(rows, null, 2));
console.log('rows', rows.length);
const stat = {};
for (const r of rows) for (const k of ['recipe', 'crafting', 'unlock', 'tier', 'type', 'group']) if (!r[k]) stat[k] = (stat[k] ?? 0) + 1;
console.log('missing', stat);
