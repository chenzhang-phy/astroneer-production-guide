import fs from 'node:fs/promises';
import path from 'node:path';

const parsed = JSON.parse(await fs.readFile('research/items-parsed.json', 'utf8'));
const wikiPages = JSON.parse(await fs.readFile('research/wiki-items.json', 'utf8'));
const gdlPages = JSON.parse(await fs.readFile('research/gdl-items.json', 'utf8')).pages;
const nameMap = JSON.parse(await fs.readFile('research/name-map-all.json', 'utf8'));
const catalogLayout = JSON.parse(await fs.readFile('research/catalog-layout.json', 'utf8'));
const pageContent = new Map(wikiPages.map((p) => [p.title, p.content]));
const { itemAliases, extraNames, stationInfo, goals, resourceInfo, tradeOptions, centrifuge, usageInfo } = await import('./data-config.mjs');

const CRAFT_STATIONS = ['Backpack', 'Backpack Printer', 'Small Printer', 'Medium Printer', 'Large Printer', 'Smelting Furnace'];
const REFINED_TITLES = new Set(['Aluminum', 'Carbon', 'Ceramic', 'Copper', 'Glass', 'Iron', 'Titanium', 'Tungsten', 'Zinc']);
const EXTRA_EXCLUDE = new Set(['Dropship', 'Glitch Shelter', 'PUM-KN Shelter', 'RUBY', 'Vault Seeker', 'Rail Junction']);
const TIER_MAP = { small: 1, medium: 2, large: 3, 'extra large': 4, xl: 4 };
const GDL_STATION_MAP = {
  Backpack: 'backpack',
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

function gdlRecipe(s) {
  if (!s) return null;
  const out = [];
  const re = /(\d+)\s*×\s*([^;]+?)(?=;|$)/g;
  let m;
  while ((m = re.exec(s))) out.push({ name: m[2].trim(), amount: Number(m[1]) });
  return out.length ? out : null;
}
function gdlSize(size) {
  const m = String(size || '').match(/tier\s*(\d+)/i);
  return m ? Number(m[1]) : null;
}

const slug = (s) =>
  s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

function normalizeTier(t) {
  if (t == null) return null;
  if (/^\d+$/.test(String(t).trim())) return Number(t);
  return TIER_MAP[String(t).trim().toLowerCase()] ?? null;
}

function parseRecipe(raw) {
  if (!raw) return null;
  let s = raw;
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/br>/gi, '\n');
  // Some pages write "x3 {{ItemLink|Resin}}".
  s = s.replace(/(^|[\n,;])\s*x\s*(\d+)(?=\s|\{\{|\[\[)/gim, '$1$2x ');
  const re = /(?:(\d+)\s*[x×]\s*)?(?:\{\{ItemLink\|([^}|]+)(?:\|[^}]*)?\}\}|\[\[([^\]|]+)(?:\|[^\]]+)?\]\])(?:\s*[x×]\s*(\d+))?/g;
  const map = new Map();
  let m;
  while ((m = re.exec(s))) {
    const label = (m[2] || m[3] || '').trim();
    if (!label) continue;
    const amount = Number(m[1] || m[4] || 1);
    map.set(label, (map.get(label) || 0) + amount);
  }
  if (!map.size) return null;
  return {
    output: 1,
    ingredients: [...map.entries()].map(([name, amount]) => ({ name, amount })),
  };
}

function parseUnlock(raw, title) {
  const s = String(raw || '').replace(/<!--[\s\S]*?-->/g, '').trim();
  if (/^unlocked( by missions?)?$/i.test(s)) {
    return /mission/i.test(s) ? { type: 'mission', cost: 0 } : { type: 'starter', cost: 0 };
  }
  if (/missions?/i.test(s)) return { type: 'mission', cost: 0 };
  const n = s.replace(/,/g, '').match(/\d+/);
  if (n) return { type: 'bytes', cost: Number(n[0]) };
  if (extraNames.unlockFallbacks?.[title] != null) return { type: 'bytes', cost: extraNames.unlockFallbacks[title] };
  return { type: 'none', cost: 0 };
}

function categoryFor(type, group) {
  const t = String(type || '').toLowerCase();
  const g = String(group || '').toLowerCase();
  if (/railway/.test(t)) return '载具与运输';
  if (/vehicle|rover|shuttle|aircraft|scout|deployable|consumable|lightweight|personal mobility|accessory/.test(t) || /vehicle mod|vehicles/.test(g)) return '载具与运输';
  if (/reusable/.test(t)) return '载具与运输';
  if (/printer|crafting|production|research|trade|refinery/.test(t) || /printer/.test(g)) return '制造设备';
  if (/automation|activation|sensor|recipe filter/.test(t)) return '自动化与逻辑';
  if (/power/.test(t)) return '电力';
  if (/oxygen/.test(t)) return '供氧';
  if (/base building|storage|utility|module|shelter|walkway/.test(t)) return '平台与储存';
  if (/terrain tool|augment/.test(t)) return '地形工具';
  if (/illumination/.test(t)) return '照明';
  if (/recreational/.test(t)) return '装饰与娱乐';
  if (/exploration|research/.test(t)) return '探索与研究';
  if (/tool|excavation|widget|explosive/.test(t) || !t) return '工具';
  return '其他';
}

const items = [];
const idByEnglish = new Map();
const titleToId = new Map();

for (const p of parsed) {
  if (!CRAFT_STATIONS.includes(p.crafting)) continue;
  if (p.crafting === 'Smelting Furnace' && REFINED_TITLES.has(p.page)) continue;
  if (EXTRA_EXCLUDE.has(p.page)) continue;
  const content = pageContent.get(p.page) || '';
  if (/\{\{(?:Glitchwalkers|Removed)/i.test(content)) continue;
  if (/^Event$/i.test(p.type || '')) continue;
  if (!p.recipe || /^N\/A$/i.test(p.recipe)) continue;
  const parsedRecipe = parseRecipe(p.recipe);
  if (!parsedRecipe) continue;

  const en = p.name || p.page;
  const disambiguated = en === 'Large Rover Seat' ? en : en;
  const id = slug(disambiguated);
  if (idByEnglish.has(en)) {
    console.warn('duplicate English item, skipped', en);
    continue;
  }
  const zh = extraNames.zh?.[en] || nameMap[en] || en;
  if (!nameMap[en] && !extraNames.zh?.[en]) console.warn('missing zh name', en);

  const unlock = parseUnlock(p.unlock, p.page);
  const stationRaw = p.crafting === 'Backpack Printer' ? 'Backpack' : p.crafting;
  const station = stationRaw === 'Backpack' ? 'backpack' : slug(stationRaw);
  const tier = normalizeTier(p.tier);

  const item = {
    id,
    en,
    zh,
    kind: 'item',
    tier,
    category: categoryFor(p.type, p.group),
    type: p.type || '',
    group: p.group || '',
    station,
    recipe: parsedRecipe,
    unlock,
    starter: unlock.type === 'starter',
    mission: unlock.type === 'mission',
    base: true,
    pageTitle: p.page,
    aliases: [],
    notes: [],
    printNote: extraNames.printNotes?.[en] || '',
  };
  items.push(item);
  idByEnglish.set(en, id);
  titleToId.set(p.page, id);
}

// Some craftable items are described on pages that were not transcluding Template:Item at
// scrape time. All of them were checked manually and are kept in data-config.
for (const extra of extraNames.manualItems || []) {
  if (idByEnglish.has(extra.en)) continue;
  items.push(extra);
  idByEnglish.set(extra.en, extra.id);
  titleToId.set(extra.en, extra.id);
}

// Add station-derived data and aliases.
for (const item of items) {
  item.aliases = [...new Set([item.en, item.zh, ...(itemAliases[item.id] || [])])];
  item.catalog = catalogLayout.items[item.id] || null;
  item.usage = usageInfo[item.id] || null;
  if (item.station && stationInfo[item.station]?.id) item.stationItemId = stationInfo[item.station].id;
}

const itemById = new Map(items.map((i) => [i.id, i]));
const itemIdByName = new Map(items.map((i) => [i.en, i.id]));

// Resources are not blueprints, but they are full participants in the production graph.
const resources = [];
for (const [en, info] of Object.entries(resourceInfo)) {
  const id = slug(en);
  const zh = extraNames.zh?.[en] || nameMap[en] || en;
  const resource = {
    id,
    en,
    zh,
    kind: 'resource',
    resourceType: info.type,
    category: '资源',
    tier: 1,
    base: true,
    unlock: { type: 'none', cost: 0 },
    station: info.station || null,
    recipe: info.recipe
      ? { output: info.recipe.output || 1, ingredients: info.recipe.ingredients.map(([n, a]) => ({ name: n, amount: a })) }
      : null,
    source: info.source || null,
    natural: info.natural || null,
    centrifuge: centrifuge[en] || null,
    trade: tradeOptions[en] || null,
    aliases: [...new Set([en, zh, ...(info.aliases || [])])],
    notes: info.notes || [],
  };
  if (resource.station && stationInfo[resource.station]?.id) resource.stationItemId = stationInfo[resource.station].id;
  resources.push(resource);
}

const all = [...items, ...resources];
const byId = new Map(all.map((i) => [i.id, i]));
const byName = new Map(all.map((i) => [i.en, i.id]));

// The community wiki's individual item pages occasionally lag behind the game data.
// Game Design Lab publishes a 1.44.4 export derived from the game's own data tables;
// for recipes, stations, sizes and numeric unlock costs we let that export win, while
// initial-unlock / mission status remains from the official wiki's page copy.
for (const item of items) {
  const g = gdlPages[item.en];
  if (!g) continue;
  const gr = gdlRecipe(g.recipe);
  if (gr) item.recipe = { output: 1, ingredients: gr };
  if (g.printedIn) {
    const stations = g.printedIn.split(/\s*,\s*/).map((x) => GDL_STATION_MAP[x.trim()]).filter(Boolean);
    if (stations.length) {
      const unique = [...new Set(stations)];
      // If an item can be made in both, prefer the backpack printer: it is the
      // more convenient option and matches the official wiki's recipe tables.
      const primary = unique.includes('backpack') ? 'backpack' : unique[0];
      item.station = primary;
      item.alternateStations = unique.filter((s) => s !== primary);
    }
  }
  const size = gdlSize(g.size);
  if (size) item.tier = size;
  if (item.unlock.type === 'bytes' && g.unlock) {
    const cost = Number(String(g.unlock).replace(/[^\d]/g, ''));
    if (cost) item.unlock.cost = cost;
  }
}

// Resolve ingredient names to ids and validate everything.
const errors = [];
for (const entity of all) {
  if (!entity.recipe) continue;
  for (const ing of entity.recipe.ingredients) {
    const id = byName.get(ing.name) || titleToId.get(ing.name);
    if (!id) {
      errors.push(`${entity.en}: unknown ingredient "${ing.name}"`);
      continue;
    }
    ing.id = id;
    delete ing.name;
  }
  if (entity.recipe.ingredients.some((x) => !x.id)) entity.recipe = null;
}

const dupIds = all.map((x) => x.id).filter((id, idx, arr) => arr.indexOf(id) !== idx);
if (dupIds.length) errors.push('duplicate ids: ' + [...new Set(dupIds)].join(', '));

const missingZh = all.filter((x) => !x.zh || x.zh === x.en).map((x) => x.en);
if (missingZh.length) errors.push('missing zh names: ' + missingZh.join(', '));

const missingStation = all.filter((x) => x.station && !stationInfo[x.station]).map((x) => `${x.en} -> ${x.station}`);
if (missingStation.length) errors.push('unknown stations: ' + missingStation.join(', '));

const badGoalTargets = goals
  .flatMap((g) => [g.target, ...(g.related || [])].map((id) => `${g.id} -> ${id}`))
  .filter((x) => !byId.has(x.split(' -> ')[1]));
if (badGoalTargets.length) errors.push('bad goal targets: ' + badGoalTargets.join(', '));

const badAliasKeys = Object.keys(itemAliases).filter((id) => !byId.has(id));
if (badAliasKeys.length) errors.push('alias keys with no item: ' + badAliasKeys.join(', '));

const badUsageKeys = Object.keys(usageInfo || {}).filter((id) => !byId.has(id));
if (badUsageKeys.length) errors.push('usage keys with no item: ' + badUsageKeys.join(', '));

const badStarter = items.filter((i) => i.starter && i.unlock.type !== 'starter').map((i) => i.en);
if (badStarter.length) errors.push('bad starter flags: ' + badStarter.join(', '));

const missingCatalog = items.filter((i) => !i.catalog).map((i) => i.en);
if (missingCatalog.length) errors.push('items without catalog location: ' + missingCatalog.join(', '));

// Cycle detection.
const visiting = new Set();
const visited = new Set();
function visit(id, trail) {
  if (visiting.has(id)) {
    errors.push('cycle: ' + [...trail, id].join(' -> '));
    return;
  }
  if (visited.has(id)) return;
  visiting.add(id);
  const entity = byId.get(id);
  for (const ing of entity?.recipe?.ingredients || []) visit(ing.id, [...trail, id]);
  visiting.delete(id);
  visited.add(id);
}
for (const entity of all) visit(entity.id, []);

// Every tree item must eventually terminate in a leaf.
function countTree(id, qty = 1, seen = new Set()) {
  const entity = byId.get(id);
  if (!entity) throw new Error('missing ' + id);
  if (!entity.recipe) return { nodes: 1, maxDepth: 0, raw: { [id]: qty } };
  if (seen.has(id)) return { nodes: 1, maxDepth: 0, raw: {} };
  const nextSeen = new Set(seen).add(id);
  let nodes = 1;
  let maxDepth = 0;
  const raw = {};
  const batches = Math.ceil(qty / entity.recipe.output);
  for (const ing of entity.recipe.ingredients) {
    const child = countTree(ing.id, ing.amount * batches, nextSeen);
    nodes += child.nodes;
    maxDepth = Math.max(maxDepth, 1 + child.maxDepth);
    for (const [k, v] of Object.entries(child.raw)) raw[k] = (raw[k] || 0) + v;
  }
  return { nodes, maxDepth, raw };
}

const stats = [];
for (const item of items) {
  try {
    const s = countTree(item.id);
    stats.push({ id: item.id, ...s });
  } catch (e) {
    errors.push(`${item.en}: ${e.message}`);
  }
}
const maxTree = stats.reduce((a, b) => (a.nodes > b.nodes ? a : b), { nodes: 0 });

const data = {
  meta: {
    gameVersion: '1.45.1.0',
    checkedAt: '2026-12-16',
    recipeDataVersion: '1.44.4（Game Design Lab 对游戏数据表的导出，含电力数据；1.45.1 补丁说明未改动本工具涉及的基础配方与解锁成本）',
    scope:
      '基础游戏中在官方 Wiki 有配方页/物品模板的可制作物品（含 2026 年免费更新物品）。不含限时活动、Glitchwalkers 付费 DLC、Megatech 付费巨型建筑/巨型模块，以及少数没有官方 Wiki 配方页的纯装饰。轨道分歧器按游戏目录中的实际蓝图“轨道分歧器套装”收录。',
    explanation:
      'Astroneer 的研究目录按制作设备分为背包、小型打印机、中型打印机、大型打印机四页；每页中一行对应一种基础物品系列，行内从左到右是基础物品及其变体。各蓝图仍用字节单独解锁，不存在“必须先点父科技”的前置树。本工具按游戏中的页／行／列位置定位蓝图，并把真正有先后关系的“配方依赖”画成产业链；功能设备、自动化和电源还会显示使用步骤、摆放要求及耗电／发电／储电数据。页面、行列号和“小型镜头”等条目来自本机 1.45.1 游戏物品资产；初始解锁、任务解锁与中文名来自官方 Wiki 和本机简中文本；配方、制作台、尺寸、字节数与电力数据由 1.44.4 游戏数据表交叉校正；使用方式参考官方 Wiki 与 Steam 更新说明。',
    sources: [
      { label: 'Astroneer Wiki（物品页、资源页、机器页）', url: 'https://astroneer.wiki.gg/' },
      { label: '中文 Astroneer Wiki 标准译名', url: 'https://astroneer.fandom.com/zh/wiki/Astroneer_Wiki:%E6%A0%87%E5%87%86%E8%AF%91%E5%90%8D%E5%88%97%E8%A1%A8' },
      { label: 'ASTRONEER 1.45.1 本机简体中文语言文件（Game.locres）', url: '' },
      { label: 'ASTRONEER: Megatech 官方补丁说明', url: 'https://blog.astroneer.space/patch-notes/megatech-update/' },
      { label: 'Patch 1.45.1 官方补丁说明', url: 'https://blog.astroneer.space/patch-notes/patch-45/' },
      { label: 'Game Design Lab 1.44.4 游戏数据表（配方/制作台/尺寸/字节交叉核对）', url: 'https://teemo.dev/game-design/astroneer/wiki/' },
      { label: 'ASTRONEER 1.45.1 本机物品资产（ItemCatalogData：制作设备页、基础物品、行内变体顺序）', url: '' },
      { label: 'Game Design Lab：氧气、电力与氧气桩（1.44.4 电力负荷/发电/储电数据）', url: 'https://teemo.dev/game-design/astroneer/systems/oxygen-and-power/' },
      { label: 'Astroneer 官方 Wiki 的 Auto Extractor、Auto Arm、Atmospheric Condenser 等设备页', url: 'https://astroneer.wiki.gg/wiki/Auto_Extractor' },
      { label: 'Astroneer 2025 年 11 月 Automation 设备说明（Auto Extractor 顶部储物与使用建议）', url: 'https://store.steampowered.com/news/posts/?appids=361420&enddate=1763773786&feed=steam_community_announcements' },
    ],
  },
  catalogPages: catalogLayout.pageDefs,
  catalogRows: catalogLayout.rows,
  stations: stationInfo,
  goals,
  items,
  resources,
  stats: {
    items: items.length,
    catalogItems: items.filter((i) => i.catalog).length,
    catalogPages: catalogLayout.pageDefs.length,
    catalogRows: Object.values(catalogLayout.rows).reduce((a, rows) => a + rows.length, 0),
    resources: resources.length,
    bytesToUnlockAll: items.filter((i) => i.unlock.type === 'bytes').reduce((a, i) => a + i.unlock.cost, 0),
    starterCount: items.filter((i) => i.starter).length,
    missionCount: items.filter((i) => i.mission).length,
    maxTree,
  },
  errors,
};

await fs.writeFile('research/companion-data.json', JSON.stringify(data, null, 2));
await fs.mkdir('astroneer-companion', { recursive: true });
await fs.writeFile(
  'astroneer-companion/data.js',
  `/* Generated by scripts/build-data.mjs — do not edit by hand. */\nwindow.ASTRO_DATA = ${JSON.stringify(data)};\n`,
);

console.log('items', items.length, 'resources', resources.length);
console.log('starters', data.stats.starterCount, 'mission items', data.stats.missionCount);
console.log('paid blueprints', items.filter((i) => i.unlock.type === 'bytes').length, 'bytes all', data.stats.bytesToUnlockAll);
console.log('categories', [...new Set(items.map((i) => i.category))].join(', '));
console.log('largest tree', maxTree);
console.log('errors', errors.length);
for (const e of errors) console.log(' !', e);
if (errors.length) process.exitCode = 1;
