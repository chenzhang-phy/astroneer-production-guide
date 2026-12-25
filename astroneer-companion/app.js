/* Astroneer 产业链助手 — offline companion */
(function () {
  'use strict';

  const DATA = window.ASTRO_DATA;
  if (!DATA) {
    document.addEventListener('DOMContentLoaded', () => {
      document.body.insertAdjacentHTML('afterbegin', '<p style="padding:24px;color:#ffb0bd">数据文件 data.js 没有加载成功，请确认它和本页面在同一个文件夹。</p>');
    });
    return;
  }

  const ITEMS = DATA.items;
  const RESOURCES = DATA.resources;
  const ALL = [...ITEMS, ...RESOURCES];
  const GOALS = DATA.goals;
  const STATIONS = DATA.stations;
  const TIER_LABELS = { 1: '小型', 2: '中型', 3: '大型', 4: '超大型' };
  const RESOURCE_TYPE_LABELS = {
    natural: '自然资源',
    refined: '精炼资源',
    gas: '大气资源',
    composite: '复合资源',
    special: '特殊资源',
  };
  const PLANET_ZH = {
    Sylva: '希尔瓦',
    Desolo: '德索罗',
    Calidor: '卡利多',
    Vesania: '弗沙尼亚',
    Novus: '诺福斯',
    Glacio: '格拉西欧',
    Atrox: '阿特洛克斯',
  };
  const CATEGORY_COLORS = {
    '制造设备': '#ffb45e',
    '平台与储存': '#7fb5e8',
    '电力': '#ffd166',
    '自动化与逻辑': '#6ce0d0',
    '载具与运输': '#f48fb1',
    '工具': '#9bb8d9',
    '地形工具': '#d0a3ff',
    '供氧': '#77d8ff',
    '探索与研究': '#a6e48a',
    '照明': '#ffe6a7',
    '装饰与娱乐': '#d1a6ff',
  };
  const RESOURCE_COLORS = {
    natural: '#7fe0a8',
    refined: '#ffb86e',
    gas: '#70d9ff',
    composite: '#b9a1ff',
    special: '#ffd166',
  };
  const CATEGORY_ORDER = ['制造设备', '平台与储存', '电力', '自动化与逻辑', '载具与运输', '工具', '地形工具', '供氧', '探索与研究', '照明', '装饰与娱乐'];
  const STATION_ORDER = ['backpack', 'small-printer', 'medium-printer', 'large-printer', 'smelting-furnace', 'chemistry-lab', 'soil-centrifuge', 'atmospheric-condenser', 'trade-platform'];
  const POWER_ADVICE_IDS = ['rtg', 'medium-generator', 'small-generator', 'large-solar-panel', 'large-wind-turbine'];
  const RESOURCE_ORDER = { natural: 1, refined: 2, gas: 3, composite: 4, special: 5 };
  const STORAGE_KEY = 'astroneer-companion-progress-v1';
  const MAX_TARGET_QTY = 999;

  const BY_ID = new Map(ALL.map((x) => [x.id, x]));
  const ITEM_BY_ID = new Map(ITEMS.map((x) => [x.id, x]));
  const GOAL_BY_ID = new Map(GOALS.map((x) => [x.id, x]));
  const STARTER_IDS = new Set(ITEMS.filter((x) => x.starter).map((x) => x.id));
  const ITEM_IDS = new Set(ITEMS.map((x) => x.id));
  const QUERY_ITEM_IDS = new Set(ALL.map((x) => x.id));

  const USED_IN = new Map();
  for (const entity of ALL) {
    if (!entity.recipe) continue;
    for (const ing of entity.recipe.ingredients) {
      if (!USED_IN.has(ing.id)) USED_IN.set(ing.id, []);
      const arr = USED_IN.get(ing.id);
      if (!arr.includes(entity.id)) arr.push(entity.id);
    }
  }

  const state = {
    route: { view: 'home' },
    goalId: null,
    qty: 1,
    collapsed: new Set(),
    scale: 1,
    techQuery: '',
    techStatus: 'all',
    techCategory: 'all',
    techOpen: new Set([1, 2, 3, 4]),
    unlocked: new Set(),
    storageError: false,
  };

  const ui = {
    suggestions: [],
    activeSuggestion: -1,
    modalId: null,
    currentGraph: null,
    lastFocus: null,
    toastTimer: null,
    openUsageNext: false,
  };

  const DOM = {};
  const doesStorageWork = (() => {
    try {
      const k = '__astroneer_companion_test__';
      localStorage.setItem(k, '1');
      localStorage.removeItem(k);
      return true;
    } catch {
      return false;
    }
  })();

  /* ------------------------------------------------------------------ */
  /* Basic helpers                                                       */
  /* ------------------------------------------------------------------ */

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ESC[ch]);
  }
  function icon(name, className) {
    return `<svg class="icon${className ? ' ' + className : ''}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }
  function formatNum(value) {
    return Number(value).toLocaleString('zh-CN');
  }
  function formatPower(value) {
    return Number(value).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  }
  function tierLabel(tier) {
    return TIER_LABELS[tier] || '';
  }
  function catalogText(entity, compact) {
    const catalog = entity && entity.catalog;
    if (!catalog) return '不在研究目录';
    return compact
      ? `第${catalog.page}页·${catalog.row}行·${catalog.col}个`
      : `第 ${catalog.page} 页（${catalog.pageLabel}）· 第 ${catalog.row} 行 · 第 ${catalog.col} 个`;
  }
  function stationInfo(stationId) {
    return STATIONS[stationId] || { zh: stationId || '未知设备', en: '', placement: '', tier: 0 };
  }
  function entityOf(idOrEntity) {
    return typeof idOrEntity === 'string' ? BY_ID.get(idOrEntity) : idOrEntity;
  }
  function isBlueprint(entityOrId) {
    const entity = entityOf(entityOrId);
    return Boolean(entity && entity.unlock && entity.unlock.type !== 'none');
  }
  function isUnlocked(entityOrId) {
    const entity = entityOf(entityOrId);
    if (!entity) return false;
    if (STARTER_IDS.has(entity.id)) return true;
    return state.unlocked.has(entity.id);
  }
  function resourceColor(entity) {
    if (entity.resourceType) return RESOURCE_COLORS[entity.resourceType] || '#74d7ff';
    return CATEGORY_COLORS[entity.category] || '#6fb8ff';
  }
  function entityName(entityOrId) {
    const entity = entityOf(entityOrId);
    return entity ? entity.zh : String(entityOrId);
  }
  function entityEnglish(entityOrId) {
    const entity = entityOf(entityOrId);
    return entity ? entity.en : '';
  }
  function stationLabel(stationId) {
    return stationInfo(stationId).zh;
  }
  function displayCategory(entity) {
    return entity.kind === 'resource' ? '资源' : entity.category;
  }
  function displayKind(entity) {
    if (entity.kind === 'resource') return `资源 · ${RESOURCE_TYPE_LABELS[entity.resourceType] || '资源'}`;
    return `${tierLabel(entity.tier)}物品`;
  }
  function recipeFormulaChips(ingredients, multiplier) {
    const m = multiplier || 1;
    return ingredients
      .map((ing) => {
        const amount = ing.amount * m;
        return `<span class="formula-chip"><b>${formatNum(amount)}×</b>${esc(entityName(ing.id))}</span>`;
      })
      .join('');
  }
  function recipeLine(ingredients, multiplier) {
    const m = multiplier || 1;
    return ingredients
      .map((ing) => `${formatNum(ing.amount * m)}× ${entityName(ing.id)}`)
      .join(' + ');
  }
  function unlockLocation(entity) {
    const catalog = entity && entity.catalog;
    if (!catalog) return '研究目录外';
    return `研究目录 · 第 ${catalog.page} 页（${catalog.pageLabel}）· 第 ${catalog.row} 行 · 第 ${catalog.col} 个`;
  }
  function unlockMeta(entity) {
    if (!isBlueprint(entity)) return '';
    if (entity.unlock.type === 'bytes') return `${unlockLocation(entity)} · ${formatNum(entity.unlock.cost)} 字节`;
    if (entity.unlock.type === 'mission') return '任务解锁 · 不消耗研究字节';
    if (entity.unlock.type === 'starter') return '初始解锁';
    return '';
  }
  function powerKindCondition(power) {
    if (!power) return '';
    if (power.kind === 'solar') return '只在白天发电，受星球日照影响';
    if (power.kind === 'wind') return '有风时发电，受星球风力影响';
    if (power.kind === 'generator') return power.fuel ? `消耗${power.fuel}，持续运行` : '持续运行';
    return '';
  }
  function powerChipMarkup(entity) {
    const power = entity && entity.usage && entity.usage.power;
    if (!power) return '';
    let text = '';
    let cls = '';
    if (power.kind === 'load') {
      text = `耗电 ${formatPower(power.draw)} U/s`;
      cls = 'is-load';
    } else if (power.kind === 'storage') {
      text = `储电 ${formatNum(power.storage)} U`;
      cls = 'is-storage';
    } else if (power.kind === 'none') {
      text = '无需供电';
      cls = 'is-none';
    } else if (power.output != null) {
      text = `发电 ${formatPower(power.output)} U/s`;
      cls = 'is-source';
    } else {
      return '';
    }
    return `<span class="power-chip ${cls}" title="U/s 表示每秒电力单位${power.kind === 'storage' ? '；电池容量用 U 表示' : ''}">${icon('bolt')}${esc(text)}</span>`;
  }
  function powerAdviceRows(draw) {
    const rows = [];
    for (const id of POWER_ADVICE_IDS) {
      const item = ITEM_BY_ID.get(id);
      const power = item && item.usage && item.usage.power;
      if (!power || !power.output) continue;
      const count = Math.ceil(draw / power.output);
      rows.push({ item, power, count, total: count * power.output });
    }
    return rows;
  }
  function powerAdviceMarkup(draw) {
    const rows = powerAdviceRows(draw);
    if (!rows.length) return '';
    return `<ul class="power-advice-list">${rows
      .map(
        ({ item, power, count, total }) =>
          `<li><b>${esc(item.zh)} ×${count}</b><span>${formatPower(total)} U/s · ${esc(powerKindCondition(power))}</span></li>`,
      )
      .join('')}</ul>`;
  }
  function stationPowerLabel(stationId) {
    const station = stationInfo(stationId);
    const blueprint = station && station.id ? ITEM_BY_ID.get(station.id) : null;
    const power = blueprint && blueprint.usage && blueprint.usage.power;
    if (power && power.kind === 'load' && power.draw > 0) return `耗电 ${formatPower(power.draw)} U/s`;
    return '';
  }
  function usagePowerBlockMarkup(entity) {
    const usage = entity && entity.usage;
    const power = usage && usage.power;
    if (!power) return '';
    const title = power.kind === 'storage' ? '储电' : power.kind === 'load' || power.kind === 'none' ? '供电' : '发电';
    let body = '';
    if (power.kind === 'none') {
      body = '<p>不需要供电，放好即可使用。</p>';
    } else if (power.kind === 'load') {
      if (power.advice === false) {
        body = `<p>耗电 <b>${formatPower(power.draw)} U/s</b>。由背包或载具电池供电，不能直接接发电机。</p>`;
      } else {
        body = `<p>运行时耗电 <b>${formatPower(power.draw)} U/s</b>。可以直接接到已有电网，只要剩余供电足够。</p>`;
        const advice = powerAdviceMarkup(power.draw);
        if (advice) {
          body += `<div class="power-combos"><div class="power-combos-title">或者用这些电源组合</div>${advice}</div>`;
        }
        body += '<p class="usage-mini">U/s 是每秒电力单位；太阳能/风能受星球与时间影响，需要配电池缓冲；多台设备同时运行时，耗电要相加。</p>';
      }
    } else if (power.kind === 'storage') {
      const parts = [`容量 <b>${formatNum(power.storage)} U</b>`];
      if (power.charge) parts.push(`充电 ${formatPower(power.charge)} U/s`);
      if (power.discharge) parts.push(`放电 ${formatPower(power.discharge)} U/s`);
      body = `<p>${parts.join(' · ')}。</p>`;
      body += `<p class="usage-mini">${power.disposable ? '一次性电源，耗尽后消失，不能充电。' : '接入电网会自动充放电。'}</p>`;
    } else {
      const fuel = power.kind === 'generator' ? (power.fuel ? `燃料：${power.fuel}` : '不需要燃料') : '';
      body = `<p>额定输出 <b>${formatPower(power.output)} U/s</b>${fuel ? ` · ${esc(fuel)}` : ''}。</p>`;
      const condition = powerKindCondition(power);
      if (condition) {
        body += `<p class="usage-mini">${esc(condition)}。${power.kind === 'solar' || power.kind === 'wind' ? '配套电池后才能在夜间/无风时继续供电。' : ''}</p>`;
      }
    }
    return `<div class="usage-power-block"><h4>${icon('bolt')} ${title}</h4>${body}</div>`;
  }
  function usageBodyMarkup(entity) {
    const usage = entity && entity.usage;
    if (!usage) return '';
    const lead = usage.summary ? `<p class="usage-lead">${esc(usage.summary)}</p>` : '';
    const steps = usage.steps && usage.steps.length
      ? `<ol class="usage-steps">${usage.steps.map((step) => `<li>${esc(step)}</li>`).join('')}</ol>`
      : '';
    const power = usagePowerBlockMarkup(entity);
    const tips = usage.tips && usage.tips.length
      ? `<div class="usage-tips"><h4>${icon('info')} 小贴士</h4><ul>${usage.tips.map((tip) => `<li>${esc(tip)}</li>`).join('')}</ul></div>`
      : '';
    return `<div class="usage-grid">
      <div class="usage-how">${lead}${steps}</div>
      <div class="usage-side">${power}${tips}</div>
    </div>`;
  }
  function targetUsageMarkup(entity) {
    const usage = entity && entity.usage;
    if (!usage) return '';
    return `<details class="target-usage">
      <summary>
        <span class="target-usage-icon">${icon('info')}</span>
        <span class="target-usage-label">使用与通电</span>
        <span class="target-usage-headline">${esc(usage.headline || usage.summary || '')}</span>
        ${powerChipMarkup(entity)}
        ${icon('chevron', 'target-usage-caret')}
      </summary>
      <div class="target-usage-body">${usageBodyMarkup(entity)}</div>
    </details>`;
  }
  function goalTitle(goal) {
    return goal ? goal.title : '';
  }

  function bestGasPlanets(source) {
    if (!source || !source.gasPPU) return [];
    return Object.entries(source.gasPPU)
      .sort((a, b) => b[1] - a[1])
      .map(([planet, ppu]) => ({ planet, ppu }));
  }
  function planetList(planets) {
    if (!planets || !planets.length) return '任意基础行星';
    return planets.map((p) => PLANET_ZH[p] || p).join('、');
  }
  function sourceShort(entity) {
    if (entity.recipe) return recipeLine(entity.recipe.ingredients, 1);
    const source = entity.source;
    if (!source) return '';
    if (source.gasPPU) {
      const best = bestGasPlanets(source);
      if (best.length) return `最佳 ${PLANET_ZH[best[0].planet] || best[0].planet} ${best[0].ppu} PPU`;
      return '大气冷凝';
    }
    if (source.planets && source.planets.length) return `${planetList(source.planets)} · 矿脉`;
    if (entity.id === 'soil') return '任意基础行星 · 用小罐装';
    if (entity.id === 'organic') return '植被/植物 · 可用树液采集器';
    if (entity.id === 'scrap') return '破碎闲置物品';
    if (entity.id === 'exo-chip') return 'EXO 缓存 / 交易平台';
    return source.label || source.method || '';
  }
  function sourceMetaLine(entity) {
    if (entity.recipe) return stationLabel(entity.station);
    return (entity.source && entity.source.label) || '采集';
  }

  function normalizeText(value) {
    return String(value == null ? '' : value)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s\u3000]+/g, '')
      .replace(/[，。！？、,.!?;；:："'“”‘’（）()【】\[\]<>《》〈〉·—–\-_/\\|]/g, '');
  }

  const USAGE_INTENT_PHRASES = [
    '怎么使用', '怎么用', '如何使用', '怎么通电', '怎么供电', '怎么接电', '拿什么通电', '用什么通电',
    '要什么电', '需要多少电', '怎么摆', '怎么放', '怎么操作', '怎么开启', '使用方法', '使用说明',
  ];
  const INTENT_PHRASES = [
    '我想知道', '我想问一下', '我想问', '我想', '我需要', '我要怎么', '我要怎样', '我要',
    '请问', '帮我查一下', '帮我', '麻烦', '请', '怎么才能', '怎么样才能', '怎样才', '怎么', '如何', '怎样',
    '才能', '才可以', '可以', '需要什么', '要什么', '需要', '想知道', '告诉我', '给我',
    '做一个', '造一个', '建一个', '弄一个', '要制作', '要合成', '要生产', '要造', '要建',
    ...USAGE_INTENT_PHRASES,
    '制造', '建造', '制作', '合成', '生产', '打印', '获得', '获取', '得到', '收集',
    '流程图', '产业链', '科技树', '研究目录', '流程', '配方', '解锁', '位置',
    '在哪里', '在哪', '哪里', '原料', '材料', '什么东西', '东西', '物品', '方法', '步骤',
    '一个', '一台', '一座', '造', '做', '建', '弄', '要', '的',
  ].sort((a, b) => b.length - a.length);

  function isUsageIntentQuery(raw) {
    const q = normalizeText(raw);
    return USAGE_INTENT_PHRASES.some((phrase) => q.includes(phrase));
  }

  function stripIntent(raw) {
    let s = String(raw == null ? '' : raw).toLowerCase();
    for (const phrase of INTENT_PHRASES) s = s.split(phrase).join(' ');
    return s;
  }

  function queryVariants(raw) {
    const q0 = normalizeText(raw);
    const q1 = normalizeText(stripIntent(raw));
    return [...new Set([q0, q1].filter(Boolean))];
  }

  function aliasScore(q, alias) {
    if (!q || !alias) return 0;
    if (alias === q) return 1000;
    if (alias.startsWith(q)) return 840 - Math.min(70, alias.length - q.length);
    if (q.length >= 2 && alias.includes(q)) return 620 - Math.min(70, alias.length - q.length);
    if (alias.length >= 2 && q.includes(alias)) return 430 - Math.min(70, q.length - alias.length);
    return 0;
  }

  function scoreText(text, raw, variants) {
    const aliases = Array.isArray(text) ? text : [text];
    const normalizedAliases = aliases.map(normalizeText).filter(Boolean);
    let best = 0;
    for (const q of variants) {
      for (const a of normalizedAliases) best = Math.max(best, aliasScore(q, a));
    }
    // Keep the raw query as a fallback for things like "怎么去别的星球".
    if (!variants.length) return 0;
    return best;
  }

  function searchPool() {
    const pool = [];
    for (const goal of GOALS) {
      pool.push({
        kind: 'goal',
        id: goal.id,
        target: goal.target,
        title: goal.title,
        en: '',
        sub: goal.note,
        badge: '功能目标',
        aliases: [goal.title, ...(goal.aliases || [])],
        boost: 45,
      });
    }
    for (const entity of ALL) {
      pool.push({
        kind: entity.kind,
        id: entity.id,
        title: entity.zh,
        en: entity.en,
        sub: entity.kind === 'resource'
          ? `资源 · ${RESOURCE_TYPE_LABELS[entity.resourceType] || '资源'}`
          : `${tierLabel(entity.tier)}物品 · ${entity.category}`,
        badge: entity.kind === 'resource' ? '资源' : '物品',
        aliases: entity.aliases && entity.aliases.length ? entity.aliases : [entity.zh, entity.en],
        boost: 0,
      });
    }
    return pool;
  }

  const SEARCH_POOL = searchPool();

  function getSuggestions(raw) {
    const variants = queryVariants(raw);
    if (!variants.length) return [];
    const scored = [];
    for (const candidate of SEARCH_POOL) {
      let score = 0;
      for (const q of variants) {
        for (const aliasRaw of candidate.aliases) {
          const alias = normalizeText(aliasRaw);
          score = Math.max(score, aliasScore(q, alias));
        }
      }
      if (score > 0) scored.push({ ...candidate, score: score + candidate.boost });
    }
    scored.sort((a, b) => b.score - a.score || a.title.length - b.title.length || a.title.localeCompare(b.title, 'zh-Hans-CN'));

    // If a goal matched, don't also show the same item as a separate item result too far away.
    const goalTargets = new Set();
    const chosenGoals = [];
    for (const item of scored) {
      if (item.kind !== 'goal') continue;
      if (chosenGoals.length >= 4) break;
      if (goalTargets.has(item.target)) continue;
      goalTargets.add(item.target);
      chosenGoals.push(item);
    }
    const chosenItems = [];
    for (const item of scored) {
      if (item.kind === 'goal') continue;
      if (goalTargets.has(item.id)) continue;
      if (chosenItems.length >= 7) break;
      chosenItems.push(item);
    }
    return [...chosenGoals, ...chosenItems];
  }

  function updateSuggestions() {
    const value = DOM.searchInput.value;
    const suggestions = getSuggestions(value);
    ui.suggestions = suggestions;
    ui.activeSuggestion = -1;

    if (!value.trim()) {
      hideSuggestions();
      return;
    }

    if (!suggestions.length) {
      DOM.suggestions.innerHTML = `<div class="sg-empty">没有找到 <b>${esc(value.trim())}</b>。<br>试试更短的名字，比如“RTG”“漫游车”“氧气”，或者用英文名。</div>`;
      DOM.suggestions.hidden = false;
      DOM.searchInput.setAttribute('aria-expanded', 'true');
      return;
    }

    const goalResults = suggestions.filter((x) => x.kind === 'goal');
    const entityResults = suggestions.filter((x) => x.kind !== 'goal');
    let html = '';
    if (goalResults.length) {
      html += `<div class="sg-group-title">功能目标</div>`;
      for (const result of goalResults) {
        const index = suggestions.indexOf(result);
        html += suggestionMarkup(result, index);
      }
    }
    if (entityResults.length) {
      html += `<div class="sg-group-title">物品与资源</div>`;
      for (const result of entityResults) {
        const index = suggestions.indexOf(result);
        html += suggestionMarkup(result, index);
      }
    }
    DOM.suggestions.innerHTML = html;
    DOM.suggestions.hidden = false;
    DOM.searchInput.setAttribute('aria-expanded', 'true');
  }

  function suggestionMarkup(result, index) {
    const isGoal = result.kind === 'goal';
    const entity = isGoal ? null : BY_ID.get(result.id);
    const mark = isGoal ? icon('route') : entity && entity.kind === 'resource' ? icon('dot') : icon('layers');
    return `<button type="button" class="suggestion${isGoal ? ' is-goal' : ''}" role="option" aria-selected="false" data-suggestion-index="${index}">
      <span class="sg-mark">${mark}</span>
      <span class="sg-copy">
        <span class="sg-title">${esc(result.title)}${result.en ? `<span class="en">${esc(result.en)}</span>` : ''}</span>
        <span class="sg-sub">${esc(result.sub)}</span>
      </span>
      <span class="sg-badge">${esc(result.badge)}</span>
    </button>`;
  }

  function hideSuggestions() {
    ui.suggestions = [];
    ui.activeSuggestion = -1;
    if (!DOM.suggestions) return;
    DOM.suggestions.hidden = true;
    DOM.suggestions.innerHTML = '';
    DOM.searchInput.setAttribute('aria-expanded', 'false');
  }

  function renderActiveSuggestion() {
    if (!DOM.suggestions) return;
    DOM.suggestions.querySelectorAll('.suggestion').forEach((el, idx) => {
      const active = idx === ui.activeSuggestion;
      el.classList.toggle('is-active', active);
      el.setAttribute('aria-selected', active ? 'true' : 'false');
      if (active) el.scrollIntoView({ block: 'nearest' });
    });
  }

  function chooseSuggestion(index) {
    const result = ui.suggestions[index];
    if (!result) return;
    ui.openUsageNext = isUsageIntentQuery(DOM.searchInput.value);
    if (result.kind === 'goal') {
      const goal = GOAL_BY_ID.get(result.id);
      if (!goal) return;
      DOM.searchInput.value = goal.title;
      hideSuggestions();
      navigate(buildHash(goal.target, goal.id));
      return;
    }
    DOM.searchInput.value = result.title;
    hideSuggestions();
    navigate(buildHash(result.id));
  }

  function handleSearchSubmit() {
    if (!DOM.searchInput.value.trim()) {
      DOM.searchInput.focus();
      return;
    }
    if (!ui.suggestions.length) updateSuggestions();
    if (!ui.suggestions.length) return;
    chooseSuggestion(ui.activeSuggestion >= 0 ? ui.activeSuggestion : 0);
  }

  /* ------------------------------------------------------------------ */
  /* Persistence                                                         */
  /* ------------------------------------------------------------------ */

  function readSavedUnlocked() {
    if (!doesStorageWork) {
      state.storageError = true;
      return new Set();
    }
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch {
      state.storageError = true;
      return new Set();
    }
    if (!raw) return new Set();
    try {
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.unlocked) ? parsed.unlocked : [];
      return new Set(list.filter((id) => typeof id === 'string' && ITEM_IDS.has(id) && !STARTER_IDS.has(id)));
    } catch {
      state.storageError = true;
      return new Set();
    }
  }

  function persistProgress() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          app: 'astroneer-companion',
          version: 1,
          updatedAt: new Date().toISOString(),
          unlocked: [...state.unlocked].sort(),
        }),
      );
      state.storageError = false;
      return true;
    } catch {
      state.storageError = true;
      return false;
    }
  }

  function unlockedBlueprintCount() {
    return ITEMS.reduce((total, item) => total + (isUnlocked(item.id) ? 1 : 0), 0);
  }

  function updateTechBadge() {
    if (!DOM.techCount) return;
    DOM.techCount.textContent = `${unlockedBlueprintCount()}/${ITEMS.length}`;
  }

  /* ------------------------------------------------------------------ */
  /* Toast                                                               */
  /* ------------------------------------------------------------------ */

  function showToast(message, options = {}) {
    if (!DOM.toastRoot) return;
    const actionLabel = options.actionLabel || '';
    DOM.toastRoot.innerHTML = `<div class="toast">${icon(options.icon || 'check')}<div class="toast-msg">${esc(message)}</div>${actionLabel ? `<button type="button" class="toast-action" data-toast-action>${esc(actionLabel)}</button>` : ''}</div>`;
    if (typeof options.action === 'function') {
      const btn = DOM.toastRoot.querySelector('[data-toast-action]');
      if (btn) {
        btn.addEventListener('click', () => {
          DOM.toastRoot.innerHTML = '';
          options.action();
        }, { once: true });
      }
    }
    window.clearTimeout(ui.toastTimer);
    ui.toastTimer = window.setTimeout(() => {
      if (DOM.toastRoot) DOM.toastRoot.innerHTML = '';
    }, options.duration || 6000);
  }

  /* ------------------------------------------------------------------ */
  /* Unlock state changes                                                */
  /* ------------------------------------------------------------------ */

  function refreshAfterProgressChange() {
    updateTechBadge();
    if (ui.modalId) renderModal();
    if (state.route.view === 'build') {
      renderBuild({ preserveScroll: true });
    } else if (state.route.view === 'tech') {
      renderTechProgress();
      renderTechList();
    }
  }

  function setBlueprintUnlocked(id, unlocked, options = {}) {
    const item = ITEM_BY_ID.get(id);
    if (!item || item.starter) return;
    const before = new Set(state.unlocked);
    const has = state.unlocked.has(id);
    if (unlocked === has) return;
    if (unlocked) state.unlocked.add(id);
    else state.unlocked.delete(id);
    const saved = persistProgress();
    refreshAfterProgressChange();

    if (options.focusTechId) {
      window.requestAnimationFrame(() => {
        const input = document.querySelector(`.tech-check[data-tech-id="${options.focusTechId}"]`);
        if (input) input.focus();
      });
    }

    if (options.toast !== false) {
      const action = () => {
        state.unlocked = before;
        persistProgress();
        refreshAfterProgressChange();
        showToast('已撤销这一步操作', { icon: 'reset' });
      };
      let message = unlocked
        ? `已解锁「${item.zh}」，后续产业链不再提示它的研究目录位置`
        : `已取消「${item.zh}」的已解锁标记`;
      if (!saved) message += '（浏览器存储不可用，本次进度未保存）';
      showToast(message, {
        icon: unlocked ? 'check' : 'reset',
        actionLabel: '撤销',
        action,
      });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Trees, layout and analysis                                          */
  /* ------------------------------------------------------------------ */

  function buildTree(id, qty, path, depth, collapsed, ancestors) {
    const entity = BY_ID.get(id);
    const node = {
      id,
      entity,
      qty,
      path,
      depth,
      children: [],
      collapsed: false,
      batches: 0,
      output: 0,
      hiddenChildren: 0,
    };
    if (!entity || !entity.recipe) return node;
    node.batches = Math.ceil(qty / entity.recipe.output);
    node.output = node.batches * entity.recipe.output;
    node.collapsed = collapsed.has(path);
    if (node.collapsed) {
      node.hiddenChildren = entity.recipe.ingredients.length;
      return node;
    }
    const nextAncestors = ancestors ? new Set(ancestors).add(id) : new Set([id]);
    for (const ing of entity.recipe.ingredients) {
      if (nextAncestors.has(ing.id)) {
        node.cycle = true;
        continue;
      }
      node.children.push(buildTree(ing.id, ing.amount * node.batches, `${path}/${ing.id}`, depth + 1, collapsed, nextAncestors));
    }
    return node;
  }

  function analyzeTree(root) {
    const raw = new Map();
    const produced = new Map();
    const equipment = new Set();
    const locked = new Map();
    let maxDepth = 0;

    function addLocked(id, patch) {
      const item = ITEM_BY_ID.get(id);
      if (!item || !isBlueprint(item)) return;
      const current = locked.get(id) || { item, device: false, chain: false };
      current.device = current.device || Boolean(patch.device);
      current.chain = current.chain || Boolean(patch.chain);
      locked.set(id, current);
    }

    const stack = [root];
    while (stack.length) {
      const node = stack.pop();
      const entity = node.entity;
      maxDepth = Math.max(maxDepth, node.depth);
      if (!entity) continue;
      if (entity.recipe) {
        const entry = produced.get(entity.id) || {
          id: entity.id,
          item: entity,
          batches: 0,
          amount: 0,
          maxDepth: 0,
        };
        entry.batches += node.batches;
        entry.amount += node.batches * entity.recipe.output;
        entry.maxDepth = Math.max(entry.maxDepth, node.depth);
        produced.set(entity.id, entry);
      } else {
        raw.set(entity.id, (raw.get(entity.id) || 0) + node.qty);
      }
      if (entity.station) {
        equipment.add(entity.station);
        const station = stationInfo(entity.station);
        if (station.id && isBlueprint(ITEM_BY_ID.get(station.id)) && !isUnlocked(station.id)) {
          addLocked(station.id, { device: true });
        }
      }
      if (isBlueprint(entity) && !isUnlocked(entity.id)) {
        addLocked(entity.id, { chain: true });
      }
      for (const child of node.children) stack.push(child);
    }

    const blueprints = [...locked.values()].sort((a, b) => {
      const tierDiff = (a.item.tier || 0) - (b.item.tier || 0);
      if (tierDiff) return tierDiff;
      const costDiff = (b.item.unlock.cost || 0) - (a.item.unlock.cost || 0);
      if (costDiff) return costDiff;
      return a.item.zh.localeCompare(b.item.zh, 'zh-Hans-CN');
    });
    const bytes = blueprints.reduce((sum, entry) => sum + (entry.item.unlock.type === 'bytes' ? entry.item.unlock.cost : 0), 0);
    const missionCount = blueprints.filter((entry) => entry.item.unlock.type === 'mission').length;
    const lockedDeviceCount = blueprints.filter((entry) => entry.device).length;

    const equipmentList = [...equipment].sort((a, b) => {
      const ia = STATION_ORDER.indexOf(a);
      const ib = STATION_ORDER.indexOf(b);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
    });

    const rawList = [...raw.entries()]
      .map(([id, qty]) => ({ item: BY_ID.get(id), qty }))
      .sort((a, b) => {
        const ta = a.item.resourceType ? RESOURCE_ORDER[a.item.resourceType] || 9 : 9;
        const tb = b.item.resourceType ? RESOURCE_ORDER[b.item.resourceType] || 9 : 9;
        if (ta !== tb) return ta - tb;
        return a.item.zh.localeCompare(b.item.zh, 'zh-Hans-CN');
      });

    const steps = [...produced.values()].sort((a, b) => {
      if (b.maxDepth !== a.maxDepth) return b.maxDepth - a.maxDepth;
      const sa = STATION_ORDER.indexOf(a.item.station);
      const sb = STATION_ORDER.indexOf(b.item.station);
      if ((sa < 0 ? 99 : sa) !== (sb < 0 ? 99 : sb)) return (sa < 0 ? 99 : sa) - (sb < 0 ? 99 : sb);
      return a.item.zh.localeCompare(b.item.zh, 'zh-Hans-CN');
    });

    return {
      blueprints,
      bytes,
      missionCount,
      lockedDeviceCount,
      equipment: equipmentList,
      raw: rawList,
      produced,
      steps,
      maxDepth,
      rawCount: rawList.length,
    };
  }

  const NODE_W = 178;
  const NODE_BASE_H = 92;
  const NODE_BADGE_H = 21;
  const NODE_BADGES_TOP = 6;
  const NODE_BADGES_BOTTOM = 9;
  const NODE_BADGE_GAP = 3;
  const GAP_X = 34;
  const GAP_Y = 20;
  const GRAPH_PAD = 20;

  function nodeBadgeCount(node) {
    return nodeBadges(node).length;
  }

  function nodeHeight(node) {
    const count = nodeBadgeCount(node);
    if (!count) return NODE_BASE_H;
    return NODE_BASE_H + NODE_BADGES_TOP + count * NODE_BADGE_H + (count - 1) * NODE_BADGE_GAP + NODE_BADGES_BOTTOM;
  }

  function layoutTree(root) {
    function measure(node) {
      node.h = nodeHeight(node);
      if (!node.children.length) {
        node.subH = node.h;
        return node.h;
      }
      let childrenH = 0;
      for (const child of node.children) childrenH += measure(child);
      childrenH += GAP_Y * (node.children.length - 1);
      node.subH = Math.max(node.h, childrenH);
      return node.subH;
    }
    measure(root);
    let maxDepth = 0;
    function place(node, depth, top) {
      node.x = depth * (NODE_W + GAP_X);
      // Top-align every parent with its first child. Chains then read straight
      // across the top row, and sibling branches fan downward below them.
      node.y = top;
      maxDepth = Math.max(maxDepth, depth);
      if (!node.children.length) return;
      let total = 0;
      for (const child of node.children) total += child.subH;
      total += GAP_Y * (node.children.length - 1);
      let cursor = top + (node.subH - total) / 2;
      for (const child of node.children) {
        place(child, depth + 1, cursor);
        cursor += child.subH + GAP_Y;
      }
    }
    place(root, 0, 0);
    return {
      root,
      width: maxDepth * (NODE_W + GAP_X) + NODE_W + GRAPH_PAD * 2,
      height: root.subH + GRAPH_PAD * 2,
      maxDepth,
    };
  }

  function walkNodes(root, callback) {
    const stack = [root];
    while (stack.length) {
      const node = stack.pop();
      callback(node);
      for (const child of node.children) stack.push(child);
    }
  }

  function nodeMeta(entity) {
    const station = entity.station ? stationLabel(entity.station) : '';
    const draw = entity.station ? stationPowerLabel(entity.station) : '';
    if (station && draw) return `${station} · ${draw}`;
    if (entity.recipe) return station || sourceMetaLine(entity);
    return sourceMetaLine(entity);
  }

  function nodeBadges(node) {
    const entity = node.entity;
    const badges = [];
    if (isBlueprint(entity) && !isUnlocked(entity.id)) {
      const bytes = entity.unlock.type === 'bytes';
      badges.push({
        id: entity.id,
        className: bytes ? '' : ' is-mission',
        icon: bytes ? 'lock' : 'route',
        label: bytes ? `${catalogText(entity, true)} · ${formatNum(entity.unlock.cost)}B` : '任务解锁',
        title: bytes ? `${unlockLocation(entity)}；需要 ${formatNum(entity.unlock.cost)} 字节。点击标记为已解锁` : '点击标记任务解锁已完成',
      });
    }
    const station = STATIONS[entity.station];
    if (station && station.id) {
      const device = ITEM_BY_ID.get(station.id);
      if (device && isBlueprint(device) && !isUnlocked(device.id)) {
        badges.push({
          id: device.id,
          className: ' is-device',
          icon: 'lock',
          label: `设备未解锁 · ${device.zh}`,
          title: `${device.catalog ? `研究目录：${catalogText(device)}。` : ''}这项制作需要先解锁设备；点击标记设备已解锁`,
        });
      }
    }
    return badges;
  }

  function nodeBadgesMarkup(node) {
    const badges = nodeBadges(node);
    if (!badges.length) return '';
    return `<div class="node-badges">${badges
      .map(
        (badge) =>
          `<button type="button" class="node-badge${badge.className}" data-unlock="${esc(badge.id)}" title="${esc(badge.title)}">${icon(badge.icon)}<span>${esc(badge.label)}</span></button>`,
      )
      .join('')}</div>`;
  }

  function nodeMarkup(node) {
    const entity = node.entity;
    const role = node.depth === 0 ? '目标' : entity.recipe ? '中间物' : '基础原料';
    const toggle = entity.recipe
      ? `<button type="button" class="node-toggle" data-toggle-path="${esc(node.path)}" aria-expanded="${node.collapsed ? 'false' : 'true'}" aria-label="${node.collapsed ? '展开原料' : '收起原料'}" title="${node.collapsed ? '展开原料' : '收起原料'}">${icon(node.collapsed ? 'plus' : 'minus')}</button>`
      : '';
    const roleClass = node.depth === 0 ? ' is-root' : '';
    const collapsedClass = node.collapsed ? ' is-collapsed' : '';
    return `<div class="node${roleClass}${collapsedClass}" style="left:${GRAPH_PAD + node.x}px;top:${GRAPH_PAD + node.y}px;width:${NODE_W}px;height:${node.h}px;--cat:${resourceColor(entity)}" data-node-id="${esc(entity.id)}">
      <button type="button" class="node-main" data-open-item="${esc(entity.id)}" aria-label="查看 ${esc(entity.zh)} 详情">
        <span class="node-top">
          <span class="node-qty">×${formatNum(node.qty)}</span>
          <span class="node-role">${role}</span>
        </span>
        <span class="node-name" title="${esc(entity.zh)}">${esc(entity.zh)}</span>
        <span class="node-en" title="${esc(entity.en)}">${esc(entity.en)}</span>
        <span class="node-meta">${esc(nodeMeta(entity))}</span>
      </button>
      ${toggle}
      ${nodeBadgesMarkup(node)}
    </div>`;
  }

  function flowGraphMarkup(graph) {
    const edges = [];
    const nodes = [];
    walkNodes(graph.root, (node) => {
      nodes.push(nodeMarkup(node));
      if (node.children.length) {
        const x1 = GRAPH_PAD + node.x + NODE_W;
        const y1 = GRAPH_PAD + node.y + node.h / 2;
        for (const child of node.children) {
          const x2 = GRAPH_PAD + child.x;
          const y2 = GRAPH_PAD + child.y + child.h / 2;
          const mid = (x1 + x2) / 2;
          const cls = child.entity.recipe ? 'edge' : 'edge to-raw';
          edges.push(`<path class="${cls}" d="M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}"/>`);
        }
      }
    });
    const scale = state.scale;
    return `<div class="flow-scale" style="width:${graph.width * scale}px;height:${graph.height * scale}px">
      <div class="flow-canvas" style="width:${graph.width}px;height:${graph.height}px;transform:scale(${scale})">
        <svg class="flow-edges" width="${graph.width}" height="${graph.height}" viewBox="0 0 ${graph.width} ${graph.height}" aria-hidden="true">${edges.join('')}</svg>
        ${nodes.join('')}
      </div>
    </div>`;
  }

  function buildFlowGraph() {
    const target = BY_ID.get(state.route.id);
    if (!target) return null;
    const displayTree = buildTree(state.route.id, state.qty, 'root', 0, state.collapsed);
    return layoutTree(displayTree);
  }

  function renderFlowOnly(options = {}) {
    const flowScroll = document.getElementById('flowScroll');
    const stage = document.getElementById('flowStage');
    if (!stage) return;
    const left = flowScroll ? flowScroll.scrollLeft : 0;
    const top = flowScroll ? flowScroll.scrollTop : 0;
    const graph = buildFlowGraph();
    if (!graph) return;
    ui.currentGraph = graph;
    stage.innerHTML = flowGraphMarkup(graph);
    const readout = document.getElementById('zoomReadout');
    if (readout) readout.textContent = `${Math.round(state.scale * 100)}%`;
    if (flowScroll) {
      flowScroll.scrollLeft = options.resetScroll ? 0 : left;
      flowScroll.scrollTop = options.resetScroll ? 0 : top;
    }
    if (options.focusPath) {
      window.requestAnimationFrame(() => {
        const btn = document.querySelector(`[data-toggle-path="${cssEscape(options.focusPath)}"]`);
        if (btn) btn.focus();
      });
    }
  }

  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(value);
    return String(value).replace(/["\\]/g, '\\$&');
  }

  function fitFlowOnEntry() {
    if (!state.route || state.route.view !== 'build') return;
    const flowScroll = document.getElementById('flowScroll');
    const graph = ui.currentGraph;
    if (!flowScroll || !graph) return;
    if (flowScroll.clientWidth < 100) return;
    const fit = (flowScroll.clientWidth - 2) / graph.width;
    // On narrow screens a tiny fitted chart is harder to read than a horizontally
    // scrollable one, so only auto-fit when the result stays reasonably legible.
    if (fit >= 0.65 && fit < 1) {
      state.scale = Math.floor(fit * 100) / 100;
      renderFlowOnly({ resetScroll: true });
    }
  }

  function zoomFlow(direction) {
    if (direction === 'fit') {
      const flowScroll = document.getElementById('flowScroll');
      const graph = buildFlowGraph();
      if (!flowScroll || !graph) return;
      const available = Math.max(240, flowScroll.clientWidth - 2);
      state.scale = Math.min(1, Math.max(0.55, available / graph.width));
      renderFlowOnly({ resetScroll: false });
      return;
    }
    const next = Math.round((state.scale + (direction > 0 ? 0.1 : -0.1)) * 10) / 10;
    state.scale = Math.min(1.3, Math.max(0.6, next));
    renderFlowOnly({ preserveScroll: true });
  }

  /* ------------------------------------------------------------------ */
  /* Modal                                                               */
  /* ------------------------------------------------------------------ */

  function sourceDetailsMarkup(entity) {
    if (!entity.source) return '';
    const source = entity.source;
    const rows = [];
    if (source.planets && source.planets.length) {
      rows.push(`<div class="formula-chips">${source.planets.map((p) => `<span class="formula-chip">${esc(PLANET_ZH[p] || p)}</span>`).join('')}</div>`);
    }
    if (source.gasPPU) {
      const planets = bestGasPlanets(source);
      rows.push(`<div class="formula-chips">${planets.map(({ planet, ppu }) => `<span class="formula-chip"><b>${ppu}</b> ${esc(PLANET_ZH[planet] || planet)} PPU</span>`).join('')}</div>`);
      rows.push(`<p class="modal-note" style="margin-top:8px">PPU 越高越快：100 PPU 约 10 秒/单位，25 PPU 约 40 秒/单位；一罐装 5 单位。高 PPU 的行星优先。</p>`);
    }
    if (entity.centrifuge) {
      rows.push(`<p class="modal-note" style="margin-top:8px">土壤离心机：装满 <b>${entity.centrifuge.soil}</b> 罐土壤，选择“${esc(entity.zh)}”，得到 <b>${entity.centrifuge.yield}</b> 个。</p>`);
    }
    if (entity.trade) {
      const currency = BY_ID.get(normalizeText(entity.trade.currency) === 'scrap' ? 'scrap' : 'astronium');
      const currencyName = currency ? currency.zh : entity.trade.currency;
      rows.push(`<p class="modal-note" style="margin-top:8px">交易平台：${esc(currencyName)} × ${entity.trade.cost} → ${esc(entity.zh)} × ${entity.trade.yield}。</p>`);
    }
    return `${rows.join('')}`;
  }

  function modalMarkup(entity) {
    const isItem = entity.kind === 'item';
    const station = entity.station ? stationInfo(entity.station) : null;
    const stationItem = station && station.id ? ITEM_BY_ID.get(station.id) : null;
    const altStations = (entity.alternateStations || []).map((s) => stationInfo(s)?.zh).filter(Boolean);
    const usedIn = USED_IN.get(entity.id) || [];
    const targetDifferent = !(state.route.view === 'build' && state.route.id === entity.id);

    let body = '';
    body += `<section class="modal-section">
      <h3>基本信息</h3>
      <dl class="modal-kv">
        <dt>类型</dt><dd>${esc(displayCategory(entity))}${entity.kind === 'resource' ? ' · ' + esc(RESOURCE_TYPE_LABELS[entity.resourceType] || '资源') : ''}</dd>
        ${isItem ? `<dt>物品尺寸</dt><dd>${tierLabel(entity.tier)}</dd>` : ''}
        ${isItem && entity.catalog ? `<dt>研究目录位置</dt><dd>第 ${entity.catalog.page} 页（${esc(entity.catalog.pageLabel)}）· 第 ${entity.catalog.row} 行 · 第 ${entity.catalog.col} 个</dd>` : ''}
        ${station ? `<dt>制作设备</dt><dd>${esc(station.zh)}${station.en ? ` <span class="muted">${esc(station.en)}</span>` : ''}${altStations.length ? `；也可在 ${esc(altStations.join('、'))} 制作` : ''}<br><span class="muted">${esc(station.placement)}</span></dd>` : ''}
        ${!entity.recipe && entity.source ? `<dt>获取方式</dt><dd>${esc(entity.source.label || entity.source.method || '采集')}</dd>` : ''}
      </dl>
    </section>`;

    if (entity.recipe) {
      body += `<section class="modal-section">
        <h3>配方（每批产出 ${formatNum(entity.recipe.output)} 个）</h3>
        <div class="formula-chips">${recipeFormulaChips(entity.recipe.ingredients, 1)}</div>
        ${entity.printNote ? `<p class="modal-note" style="margin-top:8px">${esc(entity.printNote)}</p>` : ''}
      </section>`;
    }
    if (!entity.recipe && entity.source) {
      body += `<section class="modal-section">
        <h3>获取方式</h3>
        <p class="modal-note">${esc(entity.source.note || '')}</p>
        ${sourceDetailsMarkup(entity)}
      </section>`;
    }

    if (entity.usage) {
      body += `<section class="modal-section usage-modal-section">
        <h3>使用与通电</h3>
        <div class="usage-headline-row">
          <p class="usage-headline">${esc(entity.usage.headline || '')}</p>
          ${powerChipMarkup(entity)}
        </div>
        ${usageBodyMarkup(entity)}
      </section>`;
    }

    if (isBlueprint(entity)) {
      if (isUnlocked(entity)) {
        body += `<section class="modal-section">
          <h3>解锁状态</h3>
          <p class="modal-note is-ok">${icon('check')} 已解锁。后续产业链中不再提示它的研究目录位置。</p>
        </section>`;
      } else {
        const isBytes = entity.unlock.type === 'bytes';
        body += `<section class="modal-section">
          <h3>解锁状态</h3>
          <p class="modal-note is-locked">${isBytes ? `需要 ${formatNum(entity.unlock.cost)} 字节，位置：${esc(unlockLocation(entity))}。` : '通过任务解锁，不消耗研究字节。'}${isBytes ? '<br>标记为已解锁后，后续产业链不再提示研究目录位置。' : ''}</p>
        </section>`;
      }
    } else if (station && stationItem && isBlueprint(stationItem) && !isUnlocked(stationItem)) {
      body += `<section class="modal-section">
        <h3>设备提示</h3>
        <p class="modal-note is-locked">制作它需要先解锁设备「${esc(stationItem.zh)}」（${esc(unlockLocation(stationItem))} · ${formatNum(stationItem.unlock.cost)} 字节）。</p>
      </section>`;
    }

    if (entity.printNote && !entity.recipe) {
      body += `<section class="modal-section"><p class="modal-note">${esc(entity.printNote)}</p></section>`;
    }

    if (usedIn.length) {
      body += `<section class="modal-section">
        <h3>用于制作</h3>
        <div class="usage-list">${usedIn.slice(0, 16).map((id) => `<button type="button" class="usage-chip" data-modal-item="${esc(id)}">${esc(entityName(id))}</button>`).join('')}${usedIn.length > 16 ? `<span class="usage-chip" style="cursor:default">+${usedIn.length - 16} 更多</span>` : ''}</div>
      </section>`;
    }

    const actions = [];
    if (targetDifferent) actions.push(`<button type="button" class="btn btn-primary" data-modal-chain="${esc(entity.id)}">${icon('route')} 查看这条产业链</button>`);
    if (isBlueprint(entity) && !isUnlocked(entity)) {
      actions.push(`<button type="button" class="btn btn-ok" data-modal-unlock="${esc(entity.id)}">${icon('check')} 标记为已解锁</button>`);
    }
    actions.push(`<button type="button" class="btn btn-ghost" data-modal-close>关闭</button>`);

    return `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="modalTitle">
      <div class="modal-head">
        <div>
          <div class="mini-kicker">${isItem ? `${tierLabel(entity.tier)}物品 · ${entity.category}` : `资源 · ${RESOURCE_TYPE_LABELS[entity.resourceType] || '资源'}`}</div>
          <h2 id="modalTitle">${esc(entity.zh)}</h2>
          <div class="modal-en">${esc(entity.en)}</div>
        </div>
        <button type="button" class="icon-btn modal-close" data-modal-close aria-label="关闭详情">${icon('x')}</button>
      </div>
      <div class="modal-body">
        ${body}
        <div class="modal-actions">${actions.join('')}</div>
      </div>
    </div>`;
  }

  function renderModal() {
    if (!ui.modalId || !BY_ID.has(ui.modalId)) {
      DOM.modalRoot.innerHTML = '';
      DOM.modalRoot.classList.remove('is-open');
      document.body.classList.remove('modal-open');
      return;
    }
    const entity = BY_ID.get(ui.modalId);
    DOM.modalRoot.innerHTML = modalMarkup(entity);
    DOM.modalRoot.classList.add('is-open');
    document.body.classList.add('modal-open');
  }

  function openItemModal(id, opener) {
    if (!BY_ID.has(id)) return;
    ui.modalId = id;
    ui.lastFocus = opener || document.activeElement;
    renderModal();
    window.requestAnimationFrame(() => {
      const closeBtn = DOM.modalRoot.querySelector('[data-modal-close]');
      if (closeBtn) closeBtn.focus();
    });
  }

  function closeModal() {
    if (!ui.modalId) return;
    ui.modalId = null;
    DOM.modalRoot.classList.remove('is-open');
    DOM.modalRoot.innerHTML = '';
    document.body.classList.remove('modal-open');
    if (ui.lastFocus && typeof ui.lastFocus.focus === 'function' && document.contains(ui.lastFocus)) {
      try { ui.lastFocus.focus(); } catch { /* noop */ }
    }
    ui.lastFocus = null;
  }

  /* ------------------------------------------------------------------ */
  /* Build view                                                          */
  /* ------------------------------------------------------------------ */

  function goalBannerMarkup(goal, currentId) {
    if (!goal) return '';
    const isTargetPage = goal.target === currentId;
    const targetItem = BY_ID.get(goal.target);
    const related = (goal.related || []).map((id) => BY_ID.get(id)).filter((item) => item && item.id !== currentId);
    return `<div class="goal-banner">
      <div class="goal-banner-mark">${icon('route')}</div>
      <div class="goal-banner-copy">
        <div class="goal-banner-title"><span>功能目标：${esc(goal.title)}</span>${isTargetPage ? '' : '<span class="pill pill-amber">当前查看相关物品</span>'}</div>
        <p>${esc(goal.note)}</p>
        ${related.length || !isTargetPage ? `<div class="goal-related">
          ${!isTargetPage && targetItem ? `<button type="button" class="btn btn-primary" data-goal-jump="${esc(goal.target)}" data-goal-id="${esc(goal.id)}">${icon('arrow-right')} 回到目标：${esc(targetItem.zh)}</button>` : ''}
          ${related.map((item) => `<button type="button" class="btn" data-goal-jump="${esc(item.id)}" data-goal-id="${esc(goal.id)}">${esc(item.zh)}</button>`).join('')}
        </div>` : ''}
      </div>
    </div>`;
  }

  function targetNoteMarkup(target) {
    if (target.recipe) {
      const station = stationInfo(target.station);
      const alt = (target.alternateStations || []).map((s) => stationInfo(s)?.zh).filter(Boolean);
      const requirement = station.id ? `${esc(station.zh)}${esc(station.placement)}` : esc(station.placement);
      return `由 <b>${esc(station.zh)}</b> 制作；<span class="muted">${requirement}</span>${alt.length ? `；也可在 ${esc(alt.join('、'))} 制作` : ''}。${target.printNote ? ` ${esc(target.printNote)}。` : ''}`;
    }
    if (target.source) return esc(target.source.note || '');
    return '';
  }

  function emptyStateMarkup(message) {
    return `<div class="empty-state">${icon('info')}<span>${esc(message)}</span></div>`;
  }

  function planMarkup(analysis) {
    const rows = analysis.blueprints
      .map((entry) => {
        const item = entry.item;
        const bytes = item.unlock.type === 'bytes';
        const tags = [];
        if (entry.chain) tags.push('<span class="tag chain">产业链</span>');
        if (entry.device) tags.push('<span class="tag">设备</span>');
        return `<div class="plan-row${entry.device && !entry.chain ? ' is-device' : ''}">
          <div class="plan-mark">${icon('lock')}</div>
          <div class="plan-text">
            <div class="plan-name">${esc(item.zh)}<span class="en">${esc(item.en)}</span></div>
            <div class="plan-meta">${bytes ? `${esc(unlockLocation(item))} · ${formatNum(item.unlock.cost)} 字节` : '任务解锁'} ${tags.join('')}</div>
          </div>
          <button type="button" class="mark-btn" data-unlock="${esc(item.id)}" title="标记为已解锁">${icon('check')} 标记</button>
        </div>`;
      })
      .join('');
    if (!analysis.blueprints.length) {
      return `<div class="plan-total is-clear"><b>0</b><span>所需蓝图已全部解锁</span></div>
        <div class="plan-list">
          <div class="empty-state">${icon('check')}<span>这条产业链需要的蓝图都已解锁。以后流程图里也不会再出现研究目录提示。</span></div>
        </div>`;
    }
    return `<div class="plan-total"><b>${formatNum(analysis.blueprints.length)}</b><span>项蓝图尚未解锁${analysis.bytes ? ` · 共 ${formatNum(analysis.bytes)} 字节` : ''}${analysis.missionCount ? ` · 其中 ${analysis.missionCount} 项任务解锁` : ''}</span></div>
      <div class="plan-list">${rows}</div>
      <div class="raw-more">点“标记”后，该项会从清单和流程节点上消失；可在“科技进度”中取消。点“撤销”即可恢复刚才的操作。</div>`;
  }

  function equipmentMarkup(analysis) {
    if (!analysis.equipment.length) {
      return `<div class="equip-list">${emptyStateMarkup('目标本身或它的原料不需要制作设备。')}</div>`;
    }
    const rows = analysis.equipment
      .map((stationId) => {
        const station = stationInfo(stationId);
        const stationItem = station.id ? ITEM_BY_ID.get(station.id) : null;
        let stateClass = 'is-builtin';
        let stateText = '背包自带';
        let name = station.zh;
        if (stationItem) {
          const unlocked = isUnlocked(stationItem.id);
          stateClass = unlocked ? '' : 'is-locked';
          stateText = unlocked ? '蓝图已解锁' : '蓝图未解锁';
          if (station.id === 'small-printer' || station.id === 'medium-printer' || station.id === 'large-printer') {
            stateText = unlocked ? '初始解锁' : '蓝图未解锁';
          }
        }
        const nameMarkup = stationItem
          ? `<button type="button" class="equip-name" data-modal-item="${esc(stationItem.id)}">${esc(name)}<span class="en">${esc(station.en)}</span></button>`
          : `<div class="equip-name">${esc(name)}<span class="en">${esc(station.en)}</span></div>`;
        const lockedDevice = stationItem && isBlueprint(stationItem) && !isUnlocked(stationItem.id);
        const placementText = `${station.placement}${lockedDevice && stationItem.catalog ? ` · ${unlockLocation(stationItem)}` : ''}`;
        return `<div class="equip-row">
          <div class="equip-mark">${icon('save')}</div>
          <div class="equip-copy">${nameMarkup}<div class="equip-placement">${esc(placementText)}</div></div>
          <span class="equip-state ${stateClass}">${esc(stateText)}</span>
        </div>`;
      })
      .join('');
    return `<div class="equip-list">${rows}</div>`;
  }

  function stepsMarkup(analysis) {
    if (!analysis.steps.length) {
      return `<div class="steps-body">${emptyStateMarkup('目标本身是基础原料，不需要加工步骤。直接看下面的原料获取方式。')}</div>`;
    }
    const rows = analysis.steps
      .map((step, index) => {
        const item = step.item;
        const totalIngredients = item.recipe.ingredients
          .map((ing) => `${formatNum(ing.amount * step.batches)}× ${entityName(ing.id)}`)
          .join(' + ');
        return `<li class="step-item">
          <span class="step-num">${index + 1}</span>
          <div class="step-copy">
            <div class="step-title">在 <b>${esc(stationLabel(item.station))}</b> ${item.kind === 'resource' ? (item.resourceType === 'refined' ? '熔炼' : '合成') : '打印'} <b>${formatNum(step.amount)} 个 ${esc(item.zh)}</b></div>
            <div class="step-formula"><span>原料：${esc(totalIngredients)}</span>${step.batches > 1 ? `<span>· ${formatNum(step.batches)} 批</span>` : ''}</div>
          </div>
        </li>`;
      })
      .join('');
    return `<div class="steps-body"><ol class="step-list">${rows}</ol></div>`;
  }

  function rawMarkup(analysis) {
    if (!analysis.raw.length) return `<div class="raw-body">${emptyStateMarkup('没有需要额外采集的基础原料。')}</div>`;
    const rows = analysis.raw
      .map(({ item, qty }) => `<button type="button" class="raw-item" data-modal-item="${esc(item.id)}">
        <span class="raw-item-top"><span class="raw-item-name">${esc(item.zh)}</span><span class="raw-item-qty">×${formatNum(qty)}</span></span>
        <span class="raw-item-source">${esc(sourceShort(item))}</span>
      </button>`)
      .join('');
    return `<div class="raw-body"><div class="raw-grid">${rows}</div><div class="raw-more">数量已按目标数量合并。点任意原料可查看可选来源，例如土壤离心机、交易平台和大气冷凝机。</div></div>`;
  }

  function renderBuild(options = {}) {
    const target = BY_ID.get(state.route.id);
    if (!target) {
      state.route = { view: 'notfound', id: state.route.id };
      renderCurrent();
      return;
    }

    const view = DOM.view;
    const previousWindowY = options.preserveScroll ? window.scrollY : 0;
    const flowScrollBefore = document.getElementById('flowScroll');
    const flowLeftBefore = flowScrollBefore ? flowScrollBefore.scrollLeft : 0;
    const flowTopBefore = flowScrollBefore ? flowScrollBefore.scrollTop : 0;

    const fullTree = buildTree(target.id, state.qty, 'root', 0, new Set());
    const displayTree = buildTree(target.id, state.qty, 'root', 0, state.collapsed);
    const analysis = analyzeTree(fullTree);
    const graph = layoutTree(displayTree);
    ui.currentGraph = graph;
    const goal = state.goalId ? GOAL_BY_ID.get(state.goalId) : null;

    const layers = analysis.maxDepth + 1;
    const totalRawUnits = analysis.raw.reduce((sum, entry) => sum + entry.qty, 0);
    const targetStation = target.station ? stationInfo(target.station) : null;
    const headPills = [];
    if (target.kind === 'item') headPills.push(`<span class="pill pill-teal">${tierLabel(target.tier)}物品</span>`);
    else headPills.push(`<span class="pill pill-teal">${esc(RESOURCE_TYPE_LABELS[target.resourceType] || '资源')}</span>`);
    headPills.push(`<span class="pill">${esc(displayCategory(target))}</span>`);
    if (targetStation) headPills.push(`<span class="pill">${esc(targetStation.zh)}</span>`);
    if (goal && goal.target === target.id) headPills.push('<span class="pill pill-amber">功能目标</span>');

    const statCards = [
      `<div class="stat-card ${analysis.blueprints.length ? 'stat-locked' : 'stat-ok'}">
        <div class="stat-label">待解锁蓝图</div>
        <div class="stat-value">${formatNum(analysis.blueprints.length)}<small>项</small></div>
        <div class="stat-detail">${analysis.blueprints.length ? `共 ${formatNum(analysis.bytes)} 字节${analysis.missionCount ? ` · ${analysis.missionCount} 项任务` : ''}` : '所需蓝图都已解锁'}</div>
      </div>`,
      `<div class="stat-card">
        <div class="stat-label">制作设备</div>
        <div class="stat-value">${formatNum(analysis.equipment.length)}<small>种</small></div>
        <div class="stat-detail">${analysis.equipment.length ? (analysis.lockedDeviceCount ? `${analysis.lockedDeviceCount} 种设备蓝图未解锁` : '设备蓝图已全部解锁') : '无需制作设备'}</div>
      </div>`,
      `<div class="stat-card">
        <div class="stat-label">基础原料</div>
        <div class="stat-value">${formatNum(analysis.rawCount)}<small>种</small></div>
        <div class="stat-detail">按目标数量合并 · 共 ${formatNum(totalRawUnits)} 件</div>
      </div>`,
      `<div class="stat-card">
        <div class="stat-label">流程层级</div>
        <div class="stat-value">${formatNum(layers)}<small>层</small></div>
        <div class="stat-detail">${analysis.maxDepth ? '成品 → 中间物 → 基础原料' : '目标本身是基础原料'}</div>
      </div>`,
    ].join('');

    const qtyValue = Math.min(MAX_TARGET_QTY, Math.max(1, Math.round(Number(state.qty) || 1)));
    const markup = `
      <section class="build-view">
        ${goalBannerMarkup(goal, target.id)}
        <div class="build-head">
          <div class="build-head-main">
            <div class="mini-kicker">${goal ? '功能目标' : '产业链查询'}</div>
            <h1>${esc(target.zh)}<span class="en">${esc(target.en)}</span></h1>
            <div class="meta-row">${headPills.join('')}</div>
            <p class="target-note">${targetNoteMarkup(target)}</p>
          </div>
          <div class="qty-box">
            <span class="qty-label">要造多少个？</span>
            <div class="qty-control">
              <button type="button" data-qty="-1" aria-label="数量减一">${icon('minus')}</button>
              <input id="qtyInput" type="number" inputmode="numeric" min="1" max="${MAX_TARGET_QTY}" step="1" value="${qtyValue}" aria-label="目标数量">
              <button type="button" data-qty="1" aria-label="数量加一">${icon('plus')}</button>
            </div>
          </div>
        </div>

        ${targetUsageMarkup(target)}

        <div class="summary-grid">${statCards}</div>

        <section class="panel flow-panel">
          <div class="flow-head">
            <div>
              <h2>生产流程图</h2>
              <p>成品在最左，原料逐层向右展开。每个节点标出需求数量、制作设备、设备耗电与未解锁状态。</p>
              <span class="flow-pan-hint">${icon('arrow-right')} 左右滑动查看后续环节</span>
            </div>
            <div class="flow-tools">
              <button type="button" class="zoom-btn" data-flow-zoom="out" aria-label="缩小流程图">${icon('minus')}</button>
              <span class="zoom-readout" id="zoomReadout">${Math.round(state.scale * 100)}%</span>
              <button type="button" class="zoom-btn" data-flow-zoom="in" aria-label="放大流程图">${icon('plus')}</button>
              <button type="button" class="zoom-btn" data-flow-zoom="fit">${icon('fit')} 适应</button>
              <button type="button" class="zoom-btn" data-flow-zoom="expand">${icon('expand')} 全部展开</button>
            </div>
          </div>
          <div class="flow-scroll" id="flowScroll" tabindex="0" aria-label="产业链流程图">
            <div class="flow-stage" id="flowStage">${flowGraphMarkup(graph)}</div>
          </div>
          <div class="flow-footnote">
            <span><b>点击节点</b> 看配方详情</span>
            <span><b>右上角 +/−</b> 收起或展开原料</span>
            <span><b>节点底部标签</b> 标记蓝图或设备已解锁</span>
            <span><b>绿色边</b> 到基础原料</span>
          </div>
        </section>

        <div class="after-grid">
          <section class="panel plan-panel">
            <div class="panel-head">
              <div><h2>解锁计划</h2><p>按研究目录位置列出这条产业链还需要解锁的蓝图。</p></div>
            </div>
            <div class="plan-body">${planMarkup(analysis)}</div>
          </section>
          <section class="panel equip-panel">
            <div class="panel-head">
              <div><h2>制作设备与平台</h2><p>每种设备只需解锁一次；点击名称可看设备自身的配方。</p></div>
            </div>
            ${equipmentMarkup(analysis)}
          </section>
        </div>

        <div class="after-grid">
          <section class="panel steps-panel">
            <div class="panel-head">
              <div><h2>施工顺序</h2><p>从原料端往成品端排好的加工步骤。</p></div>
            </div>
            ${stepsMarkup(analysis)}
          </section>
          <section class="panel raw-panel">
            <div class="panel-head">
              <div><h2>基础原料清单</h2><p>整条链最底层需要采集、冷凝或回收的物品。</p></div>
            </div>
            ${rawMarkup(analysis)}
          </section>
        </div>
      </section>`;

    view.innerHTML = markup;
    if (options.focusQty) {
      const qtyInput = document.getElementById('qtyInput');
      if (qtyInput) qtyInput.focus();
    }
    if (options.preserveScroll) {
      window.scrollTo(0, previousWindowY);
      const flowScroll = document.getElementById('flowScroll');
      if (flowScroll) {
        flowScroll.scrollLeft = flowLeftBefore;
        flowScroll.scrollTop = flowTopBefore;
      }
    }
    document.title = `${target.zh} · 产业链 · Astroneer 助手`;
  }

  /* ------------------------------------------------------------------ */
  /* Home                                                                */
  /* ------------------------------------------------------------------ */

  function renderHome() {
    const goals = GOALS.map((goal) => `<button type="button" class="goal-chip" data-home-goal="${esc(goal.id)}" title="${esc(goal.note)}">${icon('route')}${esc(goal.title)}</button>`).join('');
    const stats = [
      [formatNum(DATA.stats.items), '收录可制作蓝图'],
      [formatNum(DATA.stats.resources), '资源与中间体'],
      [formatNum(DATA.stats.bytesToUnlockAll), '收录蓝图付费字节'],
      [`${formatNum(DATA.stats.catalogPages || 4)} 页`, `${formatNum(DATA.stats.catalogRows || 40)} 行 · 研究目录`],
    ]
      .map(([value, label]) => `<div class="home-stat"><b>${value}</b><span>${label}</span></div>`)
      .join('');
    DOM.view.innerHTML = `
      <section class="home">
        <div class="home-hero">
          <div class="home-hero-copy">
            <span class="mini-kicker">Astroneer 1.45.1 · 基础游戏数据</span>
            <h1>把成品倒推成<em>清晰的产业链</em></h1>
            <p class="home-lead">输入想造的东西，或者描述想实现的功能。它会一路拆到最基础的原料，告诉你<strong>每一步用哪台设备、放在什么平台、需要多少原料、原料又怎么做，以及蓝图在研究目录的哪一页、哪一行、第几个；造好后还会说明怎么摆放、使用和接电</strong>。</p>
            <div class="home-actions">
              <button type="button" class="btn btn-primary" data-home-target="rtg">${icon('route')} 从 RTG 示例开始</button>
              <a class="btn" href="#/tech">${icon('save')} 打开科技进度</a>
              <span class="home-help">按 <kbd>F</kbd> 随时搜索</span>
            </div>
          </div>
          <div class="hero-orbit" aria-hidden="true">
            <div class="ring r1"></div><div class="ring r2"></div><div class="ring r3"></div>
            <div class="planet"></div>
            <div class="moon m1"></div><div class="moon m2"></div><div class="moon m3"></div>
          </div>
        </div>

        <div class="home-stats">${stats}</div>

        <div class="home-section-title">常用功能目标</div>
        <div class="goal-strip">${goals}</div>

        <div class="home-section-title">这个工具能做什么</div>
        <div class="feature-grid">
          <article class="feature-card">
            <div class="feature-icon">${icon('route')}</div>
            <h3>从成品反推流程图</h3>
            <p>自动展开所有中间步骤，标出每步的需求数量、制作设备、耗电、原料和基础材料。可以缩放、折叠分支，也可以点开任意节点看配方；造好后的设备还能查看摆放、使用步骤和供电建议。</p>
          </article>
          <article class="feature-card">
            <div class="feature-icon">${icon('layers')}</div>
            <h3>按游戏目录的行列定位</h3>
            <p>四页对应背包、小型、中型、大型打印机；每行是一种基础物品系列，行内按游戏顺序排列它的变体。支持搜索和筛选，显示解锁字节、精确的页／行／第几个。</p>
          </article>
          <article class="feature-card">
            <div class="feature-icon">${icon('save')}</div>
            <h3>记住解锁进度</h3>
            <p>点一下节点上的锁标签，后续整条产业链就不再提示该蓝图的研究目录位置。进度保存在此浏览器中，可随时导出或导入。</p>
          </article>
        </div>

        <div class="home-note">
          ${icon('info')}
          <div><strong>关于“科技树”：</strong>Astroneer 的研究目录并没有“先点父科技”的前置树，它按制作设备分为背包、小型打印机、中型打印机、大型打印机四页；每页中一行对应一种基础物品系列，行内是基础物品及其变体，每张蓝图用字节单独解锁。本工具用游戏中的页／行／列来定位蓝图，同时把真正有先后关系的<strong>配方依赖</strong>画成流程图。当前收录基础游戏中官方 Wiki 有配方页的物品（含 2026 免费更新）；不含限时活动、付费 DLC 巨型建筑和少数纯装饰。</div>
        </div>
      </section>`;
    document.title = 'Astroneer 产业链助手';
  }

  function renderNotFound() {
    DOM.view.innerHTML = `<section class="home">
      <div class="panel" style="padding:34px;max-width:760px;margin:40px auto">
        <div class="mini-kicker">没有找到</div>
        <h1 style="margin:12px 0;font-size:clamp(28px,4vw,42px)">这个目标不在数据里</h1>
        <p style="color:var(--muted);line-height:1.8">请回到首页重新搜索。当前版本收录基础游戏的可制作物品和功能目标，不包含限时活动与付费巨型建筑。</p>
        <p style="margin-top:20px"><a class="btn btn-primary" href="#/">${icon('arrow-right')} 回到首页</a></p>
      </div>
    </section>`;
    document.title = '页面未找到 · Astroneer 助手';
  }

  /* ------------------------------------------------------------------ */
  /* Tech progress                                                       */
  /* ------------------------------------------------------------------ */

  function techStats() {
    const unlocked = ITEMS.filter((item) => isUnlocked(item.id)).length;
    const paid = ITEMS.filter((item) => item.unlock.type === 'bytes');
    const paidUnlocked = paid.filter((item) => isUnlocked(item.id));
    const remaining = paid.reduce((sum, item) => sum + (isUnlocked(item.id) ? 0 : item.unlock.cost), 0);
    const totalBytes = paid.reduce((sum, item) => sum + item.unlock.cost, 0);
    const mission = ITEMS.filter((item) => item.unlock.type === 'mission');
    const missionUnlocked = mission.filter((item) => isUnlocked(item.id)).length;
    return {
      total: ITEMS.length,
      unlocked,
      percent: ITEMS.length ? Math.round((unlocked / ITEMS.length) * 100) : 0,
      paidCount: paid.length,
      paidUnlocked: paidUnlocked.length,
      remaining,
      totalBytes,
      missionCount: mission.length,
      missionUnlocked,
      starterCount: STARTER_IDS.size,
    };
  }

  function techProgressMarkup() {
    const stats = techStats();
    const storageWarning = state.storageError
      ? `<div class="storage-warning">${icon('info')} 浏览器的本地存储目前不可用，解锁进度不会自动保存。请使用“导出进度”另存一份。</div>`
      : '';
    return `${storageWarning}
      <div class="progress-panel panel">
        <div class="progress-main">
          <div class="progress-top">
            <span class="progress-title">蓝图解锁进度</span>
            <span class="progress-numbers"><b>${formatNum(stats.unlocked)}</b> / ${formatNum(stats.total)} 个蓝图 · ${stats.percent}%</span>
          </div>
          <div class="progress-track" role="progressbar" aria-label="蓝图解锁进度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${stats.percent}"><div class="progress-fill" style="width:${stats.percent}%"></div></div>
          <div class="progress-meta">
            <span>初始解锁 ${formatNum(stats.starterCount)} 项</span>
            <span>任务解锁 ${formatNum(stats.missionUnlocked)} / ${formatNum(stats.missionCount)}</span>
            <span>付费蓝图还剩 <b>${formatNum(stats.remaining)}</b> 字节（共 ${formatNum(stats.totalBytes)}）</span>
          </div>
        </div>
        <div class="progress-actions">
          <button type="button" class="btn btn-ghost" data-tech-export>${icon('download')} 导出进度</button>
          <label class="btn btn-ghost" for="importFile">${icon('upload')} 导入进度</label>
          <input id="importFile" type="file" accept="application/json,.json" hidden>
          <button type="button" class="btn btn-danger" data-tech-reset>${icon('reset')} 重置</button>
        </div>
      </div>`;
  }

  function bindTechDetails() {
    const list = document.getElementById('techList');
    if (!list) return;
    list.querySelectorAll('details.tech-group').forEach((details) => {
      details.addEventListener('toggle', () => {
        const page = Number(details.dataset.page);
        if (!page) return;
        if (details.open) state.techOpen.add(page);
        else state.techOpen.delete(page);
      });
    });
  }

  function normalizeTechFilter(entity) {
    const q = normalizeText(state.techQuery);
    if (q) {
      const haystack = [entity.zh, entity.en, ...(entity.aliases || [])].map(normalizeText).join('|');
      if (!haystack.includes(q)) return false;
    }
    if (state.techCategory !== 'all' && entity.category !== state.techCategory) return false;
    if (state.techStatus === 'locked' && isUnlocked(entity.id)) return false;
    if (state.techStatus === 'unlocked' && !isUnlocked(entity.id)) return false;
    return true;
  }

  function techCardMarkup(item) {
    const unlocked = isUnlocked(item.id);
    const bytes = item.unlock.type === 'bytes';
    const catalog = item.catalog;
    let statusClass = '';
    let statusText = '';
    if (item.starter) {
      statusClass = 'is-starter';
      statusText = '初始解锁';
    } else if (unlocked) {
      statusClass = 'is-unlocked';
      statusText = '已解锁';
    } else if (bytes) {
      statusText = `${formatNum(item.unlock.cost)} 字节`;
    } else if (item.unlock.type === 'mission') {
      statusClass = 'is-mission';
      statusText = '任务解锁';
    }
    const checked = unlocked ? ' checked' : '';
    const disabled = item.starter ? ' disabled' : '';
    const pos = catalog && catalog.col ? catalog.col : 1;
    const location = catalog ? `第 ${catalog.page} 页（${catalog.pageLabel}）· 第 ${catalog.row} 行 · 第 ${catalog.col} 个` : '';
    return `<div class="tech-cell${unlocked ? ' is-unlocked' : ''}" style="--cat:${resourceColor(item)}" title="${esc(item.zh)} · ${esc(location)}${item.category ? ` · ${esc(displayCategory(item))}` : ''}">
      <div class="tech-cell-top">
        <input class="tech-check" type="checkbox" data-tech-check="${esc(item.id)}" data-tech-id="${esc(item.id)}" aria-label="标记 ${esc(item.zh)} 为已解锁"${checked}${disabled}>
        <span class="tech-pos" title="本行第 ${pos} 个">第${pos}个</span>
      </div>
      <button type="button" class="tech-open" data-open-chain="${esc(item.id)}">
        <span class="tech-name">${esc(item.zh)}</span>
        <span class="tech-en">${esc(item.en)}</span>
      </button>
      <span class="tech-status ${statusClass}">${esc(statusText)}</span>
    </div>`;
  }

  function renderTechList() {
    const listEl = document.getElementById('techList');
    if (!listEl) return;
    const filtered = ITEMS.filter(normalizeTechFilter);
    const filtering = Boolean(state.techQuery.trim()) || state.techStatus !== 'all' || state.techCategory !== 'all';
    const pageDefs = [...(DATA.catalogPages || [])].sort((a, b) => a.page - b.page);
    const groups = pageDefs
      .map((page) => {
        const pageItems = ITEMS.filter((item) => item.catalog && item.catalog.page === page.page);
        const visible = filtered.filter((item) => item.catalog && item.catalog.page === page.page);
        if (!visible.length) return '';
        const rows = new Map();
        for (const item of visible) {
          const row = item.catalog.row;
          if (!rows.has(row)) rows.set(row, []);
          rows.get(row).push(item);
        }
        const rowMarkup = [...rows.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(
            ([row, items]) => `<div class="tech-row">
              <div class="tech-row-head">
                <span class="tech-row-no">第 ${row} 行</span>
                <span class="tech-row-count">${items.length} 个</span>
              </div>
              <div class="tech-row-cells">${items.sort((a, b) => a.catalog.col - b.catalog.col).map(techCardMarkup).join('')}</div>
            </div>`,
          )
          .join('');
        const totalRows = (DATA.catalogRows && DATA.catalogRows[page.page] && DATA.catalogRows[page.page].length) || rows.size;
        const rowNote = filtering && rows.size !== totalRows ? `${rows.size} / ${totalRows} 行` : `${totalRows} 行`;
        const open = state.techOpen.has(page.page) ? ' open' : '';
        const countLabel = visible.length === pageItems.length ? `${pageItems.length} 项` : `${visible.length} / ${pageItems.length} 项`;
        return `<details class="tech-group" data-page="${page.page}"${open}>
          <summary><span>研究目录 · 第 ${page.page} 页 · ${esc(page.label)}</span><span class="group-note">${rowNote}</span><span class="group-count">${countLabel}</span></summary>
          <div class="tech-rows">${rowMarkup}</div>
        </details>`;
      })
      .filter(Boolean)
      .join('');
    listEl.innerHTML = groups || `<div class="tech-empty">没有匹配的蓝图。清空搜索词，或把筛选改成“全部蓝图”再试。</div>`;
    bindTechDetails();
  }

  function renderTechProgress() {
    const progress = document.getElementById('techProgress');
    if (progress) progress.innerHTML = techProgressMarkup();
  }

  function renderTech() {
    const categories = CATEGORY_ORDER.filter((category) => ITEMS.some((item) => item.category === category));
    const categoryOptions = categories
      .map((category) => `<option value="${esc(category)}"${state.techCategory === category ? ' selected' : ''}>${esc(category)}</option>`)
      .join('');
    const statusOptions = [
      ['all', '全部蓝图'],
      ['locked', '未解锁'],
      ['unlocked', '已解锁'],
    ]
      .map(([value, label]) => `<option value="${value}"${state.techStatus === value ? ' selected' : ''}>${label}</option>`)
      .join('');
    DOM.view.innerHTML = `<section class="tech-view">
      <div class="tech-head">
        <div>
          <span class="mini-kicker">研究目录</span>
          <h1>科技进度</h1>
          <p>这里按游戏研究目录的四页及行顺序列出本工具收录的全部蓝图：每一行是一种基础物品系列，行内从左到右就是基础物品及其变体。勾选即表示“已解锁”；初始解锁的蓝图不能取消。点击名称可以查看对应的产业链。</p>
        </div>
      </div>
      <div id="techProgress">${techProgressMarkup()}</div>
      <section class="panel tech-panel">
        <div class="tech-toolbar">
          <input id="techSearch" data-tech-search type="search" placeholder="搜索蓝图（中文 / 英文 / 别名）" value="${esc(state.techQuery)}" aria-label="搜索蓝图">
          <select id="techCategory" data-tech-category aria-label="按类别筛选">
            <option value="all">全部类别</option>${categoryOptions}
          </select>
          <select id="techStatus" data-tech-status aria-label="按解锁状态筛选">${statusOptions}</select>
        </div>
        <div id="techList" class="tech-list"></div>
      </section>
      <div class="tech-note">${icon('info')}<div><strong>这不是前置科技树。</strong> Astroneer 的研究目录按制作设备分为背包、小型打印机、中型打印机、大型打印机四页；每页的每一行对应一种基础物品系列，行内的顺序与游戏一致。上面的“第几页／第几行／第几个”就是游戏目录里的位置。真正会互相卡住的是配方：比如化学实验室要用到钨，而钨需要熔炼炉和卡利多的钨锰铁矿。产业链页面会把这些依赖展开。</div></div>
    </section>`;
    renderTechList();
    document.title = '科技进度 · Astroneer 助手';
  }

  /* ------------------------------------------------------------------ */
  /* Progress import / export                                            */
  /* ------------------------------------------------------------------ */

  function exportProgress() {
    const payload = {
      app: 'astroneer-companion',
      version: 1,
      exportedAt: new Date().toISOString(),
      unlocked: [...state.unlocked].sort(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `astroneer-progress-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('已导出进度文件。请把它保存在安全的位置，换浏览器时可再导入。', { icon: 'download' });
  }

  async function importProgressFromFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.unlocked) ? parsed.unlocked : null;
      if (!list) throw new Error('not a progress file');
      if (!window.confirm('导入会替换当前进度，确定继续吗？')) return;
      const next = new Set(
        list.filter((id) => typeof id === 'string' && ITEM_IDS.has(id) && !STARTER_IDS.has(id)),
      );
      state.unlocked = next;
      persistProgress();
      refreshAfterProgressChange();
      showToast(`已导入 ${next.size} 项手动解锁进度。`, { icon: 'upload' });
    } catch {
      showToast('导入失败：这不是本工具导出的进度 JSON 文件。', { icon: 'info', duration: 7000 });
    }
  }

  function resetProgress() {
    if (!window.confirm('确定要清除全部手动解锁进度吗？初始解锁的蓝图不受影响。')) return;
    const before = new Set(state.unlocked);
    state.unlocked.clear();
    persistProgress();
    refreshAfterProgressChange();
    showToast('已重置手动解锁进度。', {
      icon: 'reset',
      actionLabel: '撤销',
      action: () => {
        state.unlocked = before;
        persistProgress();
        refreshAfterProgressChange();
        showToast('已撤销重置', { icon: 'reset' });
      },
    });
  }

  /* ------------------------------------------------------------------ */
  /* Navigation and page-level rendering                                 */
  /* ------------------------------------------------------------------ */

  function buildHash(id, goalId) {
    const base = `#/build/${encodeURIComponent(id)}`;
    return goalId ? `${base}?goal=${encodeURIComponent(goalId)}` : base;
  }

  function parseRoute() {
    const raw = (location.hash || '').replace(/^#\/?/, '');
    if (!raw) return { view: 'home' };
    if (raw === 'tech' || raw.startsWith('tech?') || raw.startsWith('tech/')) return { view: 'tech' };
    if (raw.startsWith('build/')) {
      const [pathPart, queryPart] = raw.split('?');
      let id = '';
      try {
        id = decodeURIComponent(pathPart.slice('build/'.length));
      } catch {
        return { view: 'notfound', id: '' };
      }
      if (!BY_ID.has(id)) return { view: 'notfound', id };
      const params = new URLSearchParams(queryPart || '');
      const goalId = params.get('goal');
      return { view: 'build', id, goal: goalId && GOAL_BY_ID.has(goalId) ? goalId : null };
    }
    return { view: 'home' };
  }

  function navigate(hash) {
    if (location.hash === hash) {
      handleRouteChange(true);
      return;
    }
    location.hash = hash;
  }

  function handleRouteChange(scrollTop) {
    const parsed = parseRoute();
    state.route = parsed;
    state.goalId = parsed.goal || null;
    state.qty = 1;
    state.collapsed = new Set();
    state.scale = 1;
    ui.modalId = null;
    DOM.modalRoot.classList.remove('is-open');
    DOM.modalRoot.innerHTML = '';
    document.body.classList.remove('modal-open');

    // Keep the search box in sync with the current page so switching tabs does not
    // leave a stale query sitting in the top bar.
    if (state.route.view === 'build') {
      const target = BY_ID.get(state.route.id);
      const goal = state.goalId ? GOAL_BY_ID.get(state.goalId) : null;
      DOM.searchInput.value = goal && target && goal.target === target.id ? goal.title : target ? target.zh : '';
    } else if (state.route.view === 'home' || state.route.view === 'tech') {
      DOM.searchInput.value = '';
    }
    hideSuggestions();
    renderCurrent();
    if (ui.openUsageNext) {
      ui.openUsageNext = false;
      if (state.route.view === 'build') {
        const usageDetails = document.querySelector('.target-usage');
        if (usageDetails) usageDetails.open = true;
      }
    }
    if (state.route.view === 'build') {
      window.requestAnimationFrame(() => fitFlowOnEntry());
    }
    if (scrollTop) window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }

  function updateNav() {
    const isTech = state.route.view === 'tech';
    const isBuild = state.route.view === 'home' || state.route.view === 'build' || state.route.view === 'notfound';
    DOM.navBuild.classList.toggle('is-active', isBuild);
    DOM.navTech.classList.toggle('is-active', isTech);
    if (isBuild) DOM.navBuild.setAttribute('aria-current', 'page'); else DOM.navBuild.removeAttribute('aria-current');
    if (isTech) DOM.navTech.setAttribute('aria-current', 'page'); else DOM.navTech.removeAttribute('aria-current');
  }

  function renderCurrent(options = {}) {
    updateNav();
    if (state.route.view === 'home') {
      renderHome();
    } else if (state.route.view === 'build') {
      renderBuild(options);
    } else if (state.route.view === 'tech') {
      renderTech();
    } else {
      renderNotFound();
    }
    updateTechBadge();
  }

  /* ------------------------------------------------------------------ */
  /* Event handlers                                                      */
  /* ------------------------------------------------------------------ */

  function handleHomeAction(attribute, event) {
    const el = event.target.closest(`[${attribute}]`);
    if (!el) return false;
    const id = el.getAttribute(attribute);
    if (attribute === 'data-home-goal') {
      const goal = GOAL_BY_ID.get(id);
      if (goal) {
        DOM.searchInput.value = goal.title;
        navigate(buildHash(goal.target, goal.id));
      }
    } else if (attribute === 'data-home-target') {
      DOM.searchInput.value = BY_ID.get(id)?.zh || '';
      navigate(buildHash(id));
    }
    return true;
  }

  function onSearchInput() {
    updateSuggestions();
  }

  function onSearchSubmit(event) {
    event.preventDefault();
    handleSearchSubmit();
  }

  function onSearchKeyDown(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!ui.suggestions.length || DOM.suggestions.hidden) return;
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      ui.activeSuggestion = (ui.activeSuggestion + delta + ui.suggestions.length) % ui.suggestions.length;
      renderActiveSuggestion();
    } else if (event.key === 'Escape') {
      hideSuggestions();
    }
  }

  function onSuggestionClick(event) {
    const btn = event.target.closest('.suggestion');
    if (!btn) return;
    chooseSuggestion(Number(btn.dataset.suggestionIndex));
  }

  function onViewClick(event) {
    const target = event.target;

    const unlockBtn = target.closest('[data-unlock]');
    if (unlockBtn) {
      const id = unlockBtn.getAttribute('data-unlock');
      setBlueprintUnlocked(id, true);
      return;
    }

    const goalJump = target.closest('[data-goal-jump]');
    if (goalJump) {
      const id = goalJump.getAttribute('data-goal-jump');
      const goalId = goalJump.getAttribute('data-goal-id');
      navigate(buildHash(id, goalId));
      return;
    }

    const homeGoal = target.closest('[data-home-goal]');
    if (homeGoal) {
      const goal = GOAL_BY_ID.get(homeGoal.getAttribute('data-home-goal'));
      if (goal) {
        DOM.searchInput.value = goal.title;
        navigate(buildHash(goal.target, goal.id));
      }
      return;
    }
    const homeTarget = target.closest('[data-home-target]');
    if (homeTarget) {
      const id = homeTarget.getAttribute('data-home-target');
      DOM.searchInput.value = BY_ID.get(id)?.zh || '';
      navigate(buildHash(id));
      return;
    }

    const openChain = target.closest('[data-open-chain]');
    if (openChain) {
      const id = openChain.getAttribute('data-open-chain');
      const item = BY_ID.get(id);
      DOM.searchInput.value = item ? item.zh : '';
      navigate(buildHash(id));
      return;
    }

    const toggle = target.closest('[data-toggle-path]');
    if (toggle) {
      const path = toggle.getAttribute('data-toggle-path');
      if (state.collapsed.has(path)) state.collapsed.delete(path);
      else state.collapsed.add(path);
      renderFlowOnly({ focusPath: path });
      return;
    }

    const zoom = target.closest('[data-flow-zoom]');
    if (zoom) {
      const action = zoom.getAttribute('data-flow-zoom');
      if (action === 'in') zoomFlow(1);
      else if (action === 'out') zoomFlow(-1);
      else if (action === 'fit') zoomFlow('fit');
      else if (action === 'expand') {
        state.collapsed.clear();
        renderFlowOnly();
      }
      return;
    }

    const qtyBtn = target.closest('[data-qty]');
    if (qtyBtn) {
      const delta = Number(qtyBtn.getAttribute('data-qty'));
      changeQty((Number(state.qty) || 1) + delta);
      return;
    }

    const openItem = target.closest('[data-open-item]');
    if (openItem) {
      openItemModal(openItem.getAttribute('data-open-item'), openItem);
      return;
    }

    const modalItem = target.closest('[data-modal-item]');
    if (modalItem) {
      openItemModal(modalItem.getAttribute('data-modal-item'), modalItem);
      return;
    }

    const exportBtn = target.closest('[data-tech-export]');
    if (exportBtn) {
      exportProgress();
      return;
    }

    const resetBtn = target.closest('[data-tech-reset]');
    if (resetBtn) {
      resetProgress();
      return;
    }
  }

  function changeQty(next) {
    const value = Math.min(MAX_TARGET_QTY, Math.max(1, Math.round(Number(next) || 1)));
    if (value === state.qty) return;
    state.qty = value;
    renderBuild({ preserveScroll: true, focusQty: true });
  }

  function onViewInput(event) {
    const target = event.target;
    if (target.matches('[data-tech-search]')) {
      state.techQuery = target.value;
      renderTechList();
    }
  }

  function onViewChange(event) {
    const target = event.target;
    if (target.matches('#qtyInput')) {
      changeQty(target.value);
      return;
    }
    if (target.matches('[data-tech-check]')) {
      const id = target.getAttribute('data-tech-id');
      setBlueprintUnlocked(id, target.checked, { focusTechId: id });
      return;
    }
    if (target.matches('[data-tech-category]')) {
      state.techCategory = target.value;
      renderTechList();
      return;
    }
    if (target.matches('[data-tech-status]')) {
      state.techStatus = target.value;
      renderTechList();
      return;
    }
    if (target.matches('#importFile')) {
      const file = target.files && target.files[0];
      target.value = '';
      if (file) importProgressFromFile(file);
    }
  }

  function onViewKeyDown(event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const openItem = event.target.closest && event.target.closest('[data-open-item]');
    // node-main is a button, so native keyboard activation already works; this is a no-op guard for non-buttons.
    if (!openItem) return;
  }

  function onDocumentClick(event) {
    if (!event.target.closest('#searchZone')) hideSuggestions();
  }

  function onDocumentKeyDown(event) {
    if (event.key === 'Escape') {
      if (ui.modalId) closeModal();
      else hideSuggestions();
      return;
    }
    const active = document.activeElement;
    const isTyping = active && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.isContentEditable);
    if (!isTyping && !ui.modalId && (event.key === 'f' || event.key === 'F') && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const techSearch = state.route.view === 'tech' ? document.getElementById('techSearch') : null;
      const input = techSearch || DOM.searchInput;
      input.focus();
      input.select();
    }
  }

  function onModalClick(event) {
    if (event.target === DOM.modalRoot) {
      closeModal();
      return;
    }
    const close = event.target.closest('[data-modal-close]');
    if (close) {
      closeModal();
      return;
    }
    const chain = event.target.closest('[data-modal-chain]');
    if (chain) {
      const id = chain.getAttribute('data-modal-chain');
      const item = BY_ID.get(id);
      const goal = state.goalId;
      closeModal();
      if (item) {
        DOM.searchInput.value = item.zh;
        navigate(buildHash(id));
      }
      return;
    }
    const unlock = event.target.closest('[data-modal-unlock]');
    if (unlock) {
      setBlueprintUnlocked(unlock.getAttribute('data-modal-unlock'), true);
      return;
    }
    const modalItem = event.target.closest('[data-modal-item]');
    if (modalItem) {
      openItemModal(modalItem.getAttribute('data-modal-item'), modalItem);
    }
  }

  function renderFooterMeta() {
    if (DOM.dataVersion) {
      DOM.dataVersion.textContent = `数据核对：${DATA.meta.checkedAt} · 游戏版本 ${DATA.meta.gameVersion} · 配方/电力/字节表 ${DATA.meta.recipeDataVersion}`;
    }
    if (DOM.sourceLinks) {
      DOM.sourceLinks.innerHTML = (DATA.meta.sources || [])
        .map((source) => {
          const label = esc(source.label);
          return source.url ? `<a href="${esc(source.url)}" target="_blank" rel="noreferrer">${label}</a>` : `<span>${label}</span>`;
        })
        .join('');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Init                                                                */
  /* ------------------------------------------------------------------ */

  function init() {
    DOM.searchInput = document.getElementById('searchInput');
    DOM.searchForm = document.getElementById('searchForm');
    DOM.suggestions = document.getElementById('suggestions');
    DOM.searchZone = document.getElementById('searchZone');
    DOM.view = document.getElementById('view');
    DOM.navBuild = document.getElementById('navBuild');
    DOM.navTech = document.getElementById('navTech');
    DOM.techCount = document.getElementById('techCount');
    DOM.modalRoot = document.getElementById('modalRoot');
    DOM.toastRoot = document.getElementById('toastRoot');
    DOM.dataVersion = document.getElementById('dataVersion');
    DOM.sourceLinks = document.getElementById('sourceLinks');
    DOM.importFile = document.getElementById('importFile');

    state.unlocked = readSavedUnlocked();
    renderFooterMeta();
    updateTechBadge();

    DOM.searchForm.addEventListener('submit', onSearchSubmit);
    DOM.searchInput.addEventListener('input', onSearchInput);
    DOM.searchInput.addEventListener('focus', () => {
      if (DOM.searchInput.value.trim()) updateSuggestions();
    });
    DOM.searchInput.addEventListener('keydown', onSearchKeyDown);
    DOM.suggestions.addEventListener('click', onSuggestionClick);
    DOM.view.addEventListener('click', onViewClick);
    DOM.view.addEventListener('input', onViewInput);
    DOM.view.addEventListener('change', onViewChange);
    DOM.view.addEventListener('keydown', onViewKeyDown);
    DOM.modalRoot.addEventListener('click', onModalClick);
    document.addEventListener('click', onDocumentClick);
    document.addEventListener('keydown', onDocumentKeyDown);
    window.addEventListener('hashchange', () => handleRouteChange(true));

    handleRouteChange(false);
    if (state.storageError) {
      showToast(doesStorageWork ? '读取旧进度失败：本地存储里的进度文件格式不正确，已从空进度开始。' : '浏览器本地存储不可用，进度将不会自动保存；请在“科技进度”中导出。', { icon: 'info', duration: 7000 });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
