import fs from 'node:fs';

const allRows = JSON.parse(fs.readFileSync('research/all-catalog-rows.json', 'utf8'));
const current = JSON.parse(fs.readFileSync('research/item-assets-primary.json', 'utf8'));

// Small Camera was absent from the earlier recipe build because its wiki page
// omitted the `crafting` field. Large Fluid & Soil Canister was mapped to a
// non-catalog variant; the live catalog entry is LiquidCanister_T3_IT.
const assetOverrides = {
  'large-fluid-and-soil-canister': '/Game/Items/ItemTypes/Components/LiquidCanister_T3_IT',
  'small-camera': '/Game/Items/ItemTypes/Components/ItemType_Camera_T1',
};
const excluded = new Set(['rail-junction']);
const assetById = { ...current, ...assetOverrides };
for (const id of excluded) delete assetById[id];

const pageDefs = [
  { page: 1, key: 'ItemCategory_Backpack', label: '背包', en: 'Backpack', printer: '背包打印机' },
  { page: 2, key: 'ItemCategory_SmFab', label: '小型打印机', en: 'Small Printer', printer: '小型打印机' },
  { page: 3, key: 'ItemCategory_MedFab', label: '中型打印机', en: 'Medium Printer', printer: '中型打印机' },
  { page: 4, key: 'ItemCategory_LgFab', label: '大型打印机', en: 'Large Printer', printer: '大型打印机' },
];
const pageByKey = new Map(pageDefs.map((p) => [p.key, p]));

const byPath = new Map(allRows.map((r) => [r.gamePath, r]));
const baseRows = allRows.filter(
  (r) =>
    r.catalog.Category &&
    !r.catalog.BaseItemType &&
    pageByKey.has(r.catalog.Category.objectName) &&
    !r.catalog.bIsCreativeModeOnly &&
    !r.catalog.bHiddenUntilUnlocked,
);
baseRows.sort(
  (a, b) =>
    pageByKey.get(a.catalog.Category.objectName).page - pageByKey.get(b.catalog.Category.objectName).page ||
    (a.catalog.CategorySequenceNumber ?? 0) - (b.catalog.CategorySequenceNumber ?? 0),
);
const baseByClass = new Map(baseRows.map((r) => [r.rootClass, r]));
const variationColumnByPath = new Map();
for (const base of baseRows) {
  const variations = allRows
    .filter((r) => r.catalog.BaseItemType?.objectName === base.rootClass)
    .sort((a, b) => (a.catalog.VariationSequenceNumber ?? 0) - (b.catalog.VariationSequenceNumber ?? 0));
  variations.forEach((variation, index) => variationColumnByPath.set(variation.gamePath, index + 2));
}
const rowByBaseClass = new Map();
const rowItemsByPage = new Map(pageDefs.map((p) => [p.page, []]));
for (const base of baseRows) {
  const page = pageByKey.get(base.catalog.Category.objectName);
  const row = rowItemsByPage.get(page.page).length + 1;
  rowByBaseClass.set(base.rootClass, { base, page, row });
  rowItemsByPage.get(page.page).push(base);
}

const itemIdsByPath = new Map();
for (const [id, gamePath] of Object.entries(assetById)) {
  if (!itemIdsByPath.has(gamePath)) itemIdsByPath.set(gamePath, []);
  itemIdsByPath.get(gamePath).push(id);
}
const baseIdByClass = new Map();
for (const [id, gamePath] of Object.entries(assetById)) {
  const rowInfo = allRows.find((r) => r.gamePath === gamePath);
  if (rowInfo && !rowInfo.catalog.BaseItemType && pageByKey.has(rowInfo.catalog.Category?.objectName)) {
    baseIdByClass.set(rowInfo.rootClass, id);
  }
}

const layout = {};
const problems = [];
for (const [id, gamePath] of Object.entries(assetById)) {
  const entry = byPath.get(gamePath);
  if (!entry) {
    problems.push(`${id}: asset not found in catalog data (${gamePath})`);
    continue;
  }
  const isBaseRow = !entry.catalog.BaseItemType;
  let baseClass;
  let col;
  if (isBaseRow) {
    baseClass = entry.rootClass;
    col = 1;
  } else {
    baseClass = entry.catalog.BaseItemType?.objectName;
    const variation = entry.catalog.VariationSequenceNumber;
    if (variation == null) {
      problems.push(`${id}: catalog variation has no VariationSequenceNumber`);
      continue;
    }
    col = variationColumnByPath.get(entry.gamePath);
    if (!col) {
      problems.push(`${id}: variation is not in its base row's catalog list`);
      continue;
    }
  }
  const baseInfo = rowByBaseClass.get(baseClass);
  if (!baseInfo) {
    problems.push(`${id}: base row is not in the normal four-page catalog (${baseClass})`);
    continue;
  }
  const baseItemId = baseIdByClass.get(baseClass);
  if (!baseItemId) {
    problems.push(`${id}: base row ${baseClass} has no item in the current dataset`);
  }
  layout[id] = {
    page: baseInfo.page.page,
    pageKey: baseInfo.page.key,
    pageLabel: baseInfo.page.label,
    pageEn: baseInfo.page.en,
    row: baseInfo.row,
    col,
    baseItemId: baseItemId ?? null,
    baseClass,
    isBase: isBaseRow,
  };
}
const missingCatalog = Object.keys(assetById).filter((id) => !layout[id]);
fs.writeFileSync(
  'research/catalog-layout.json',
  JSON.stringify(
    {
      generatedAt: '2026-12-16',
      source: 'Astroneer 1.45.1 item assets (MasterItemList + ItemCatalogData)',
      pageDefs,
      rows: Object.fromEntries(
        pageDefs.map((p) => [p.page, rowItemsByPage.get(p.page).map((r, i) => ({ row: i + 1, baseClass: r.rootClass, basePath: r.gamePath }))]),
      ),
      items: layout,
    },
    null,
    2,
  ),
);
console.log('items mapped', Object.keys(layout).length, 'pages', pageDefs.length, 'rows', baseRows.length);
console.log('rows by page', Object.fromEntries(pageDefs.map((p) => [p.page, rowItemsByPage.get(p.page).length])));
console.log('missing catalog', missingCatalog.length, missingCatalog.slice(0, 10));
console.log('problems', problems.length);
for (const p of problems) console.log(' !', p);
// Quick sample rows
for (const page of pageDefs) {
  console.log(`\nPage ${page.page} ${page.label}:`);
  for (const [i, base] of rowItemsByPage.get(page.page).entries()) {
    const count = Object.values(layout).filter((x) => x.page === page.page && x.row === i + 1).length;
    console.log(`  row ${i + 1}: ${allRows.find((r) => r.rootClass === base.rootClass)?.en || base.rootClass} (${count} mapped)`);
  }
}
