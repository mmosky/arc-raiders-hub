import { RARITY_META, ACTION_META } from '../../data/game-data.js';
import {
  dataset, loadFullDataset, state, saveState, applyThemeAndPerf, watchSystemTheme,
  setDisplayPreference, setWorkshopLevel, finishUpgrade,
  setItemCount, toggleEventAlert, getEffectiveDecision, getPlan, findItem, sourcesFor, resolveExamples,
} from './store.js';
import { calendarWindow, eventHelp, getCalendar } from './events.js';
import { openLayoutEditor, readHomeLayout, visibleTiles } from './home.js';

const officialWiki = 'https://arc.qq.com/act/a20261201tools/index.html';
const officialLink = text => `<a class="official-link" href="${officialWiki}" target="_blank" rel="noopener noreferrer">${text} ↗</a>`;

const ui = {
  lootQuery: '', lootAction: 'all', lootRarity: 'all', lootSort: 'price-desc',
  lootLimit: 36, cmdOpen: false, cmdQuery: '', selectedItemId: null, trail: [],
  homeLayout: readHomeLayout(), levelRoute: 'solo',
  planView: 'benches', onlyMissing: true, yieldSort: 'base', arcSort: 'threat',
};
let plan;
let stockDirty = false;
let toastTimer = null;
let isComposing = false;

function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('is-show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-show'), 2200);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function formatPrice(n) {
  return `${Number(n || 0).toLocaleString('zh-CN')} 币`;
}

const icons = {
  home: 'M3 10 12 3l9 7v10h-6v-7H9v7H3Z',
  box: 'm3 7 9-5 9 5v10l-9 5-9-5ZM3 7l9 5 9-5m-9 5v10M7 5l9 5',
  calendar: 'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2m-8 3h2',
  rise: 'M3 17l7-7 4 4 7-8M14 6h7v7',
  grip: 'M9 6h.1M15 6h.1M9 12h.1M15 12h.1M9 18h.1M15 18h.1',
  up: 'm5 15 7-7 7 7',
  down: 'm5 9 7 7 7-7',
  auto: 'M12 3a9 9 0 1 1 0 18 9 9 0 1 1 0-18Zm0 0v18M15 7v10m3-7v4',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M20.5 14a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z',
  tiles: 'M3 4h7v7H3zm11 0h7v7h-7zM3 15h7v5H3zm11 0h7v5h-7z',
  next: 'm9 5 7 7-7 7',
  layout: 'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  map: 'm3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2ZM9 3v15m6-12v15',
  tools: 'M14 6a5 5 0 0 0-1 6l-9 8a2 2 0 0 1-2-3l8-8a6 6 0 0 1 7-7l-4 4 4 4 4-4a6 6 0 0 1-8 7',
  arc: 'M3 17v-7l4-5h10l4 5v7l-4 3H7ZM7 11h10v4H7ZM12 5V2',
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6',
  seed: 'M12 21v-7C5 14 3 10 3 6c6 0 9 3 9 8Zm0 2c0-8 3-12 9-12 0 6-3 10-9 10',
  list: 'm3 6 1.5 1.5L7 4m3 2h11M3 13l1.5 1.5L7 11m3 2h11M3 19h3m4 0h11',
  star: 'm12 2 3 6.5 7 1-5 5 1 7L12 18l-6 3.5 1-7-5-5 7-1Z',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  close: 'm6 6 12 12M18 6 6 18',
  check: 'm4 12 5 5L20 6',
  pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  equipment_bench: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM12 7v9m-4-5h8',
  explosives_bench: 'M16 10a7 7 0 1 1-4-3l3-3 4 4Zm1-4 3-3m1 3h1m-5-4V1',
  med_station: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
  refiner: 'M8 3h8M10 3v7L4 19q-1 2 2 2h12q3 0 2-2l-6-9V3M7 15h10',
  scrappy: 'M3 10q0-6 4-6l3 2 2-4 2 4q6-1 5 7l3 2-4 1q-1 6-12 5l1-4q-6-4-4-7ZM15 11h.1',
  weapon_bench: 'M3 12h5m8 0h5m-9-9v5m0 8v5m8-9a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
};

function icon(name, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name] || icons.tools}"/></svg>`;
}

function renderItemIcon(item) {
  const allowed = typeof item.image === 'string' && item.image.startsWith('https://cdn.arctracker.io/');
  const img = allowed ? `<img class="item-icon-img" src="${escapeHtml(item.image)}" alt="" referrerpolicy="no-referrer" loading="lazy" decoding="async" fetchpriority="low">` : '';
  return `<span class="item-icon-slot rarity-${item.rarity}" aria-hidden="true">${img}<span>${escapeHtml(item.nameZh.replace(/^“/, '').slice(0, 1))}</span></span>`;
}

function materialLink(id, label, className = 'text-link') {
  const item = findItem(id);
  if (!item) return escapeHtml(label || id);
  return `<button type="button" class="${className}" data-open-item="${escapeHtml(id)}">${escapeHtml(label || item.nameZh)}</button>`;
}

function places(item) {
  return dataset.maps.flatMap(m => m.finds.filter(f => f.items.includes(item.id))
    .map(f => `${m.nameZh} · ${f.spot}`));
}

function drops(item) {
  return dataset.bots.filter(b => b.dropIds.includes(item.id)).map(b => b.nameZh);
}

function where(item) {
  const spot = places(item)[0];
  if (spot) return spot;
  const enemies = drops(item);
  if (enemies.length) return `${enemies.slice(0, 2).join('、')}${enemies.length > 2 ? '等' : ''}掉落`;
  return item.areas.slice(0, 2).join('、') || (item.craftBenches.length ? '可制作' : item.category);
}

const aliases = {
  assorted_seeds: '跑种子 刷种子 种子 seed seeds', rusted_gear: '生锈的齿轮 齿轮 sxcl',
  toaster: '面包机 kmbj', industrial_battery: '工业电池', rusted_tools: '生锈工具',
  power_cable: '电源线', hornet_driver: '大黄蜂驱动器', wasp_driver: '黄蜂驱动器',
  apricot: '杏', prickly_pear: '仙人掌果', bastion_cell: '堡垒电池',
};
const normalized = value => value.toLowerCase().replace(/[“”\s·]/g, '');
function matchRank(item, q) {
  const names = [item.nameZh, item.nameEn, ...(item.aliases || [])].map(normalized);
  if (names.includes(q)) return 0;
  if (names.some(n => n.includes(q)) || aliases[item.id]?.includes(q)) return 1;
  const terms = [item.category, item.tip, ...item.areas,
    item.areas.includes('离巢设施') ? 'Exodus 设施' : '',
    item.rawType === 'Modification' ? '武器配件' : '',
    ...item.allWorkshopReqs.map(r => r.workshopId === 'scrappy' ? 'scrappy 公鸡 小鸡' : ''),
    ...item.allWorkshopReqs.map(r => r.workshopName), ...item.questReqs.map(r => r.questName)];
  return terms.some(term => normalized(term).includes(q)) ? 2 : 3;
}

function filterItems(query, action = 'all', rarity = 'all', sort = 'price-desc') {
  const q = normalized(query);
  const scores = [];
  for (const item of dataset.items) {
    if (rarity !== 'all' && item.rarity !== rarity) continue;
    const rank = q ? matchRank(item, q) : 0;
    if (rank === 3) continue;
    const decision = getEffectiveDecision(item);
    if (action === 'parts') {
      if (!item.recycleValue && !Object.keys(item.salvagesInto).length) continue;
    } else if (action !== 'all' && decision.action !== action) continue;
    const value = sort === 'per-kg' ? item.valuePerKg : item.price;
    const keep = sort === 'keep-first' && decision.action === 'keep' ? 1 : 0;
    scores.push({ item, rank, keep, value });
  }
  scores.sort((a, b) => a.rank - b.rank || b.keep - a.keep || b.value - a.value);
  return scores.map(row => row.item);
}

function targetFor(query) {
  const q = normalized(query);
  if (!q) return null;
  if (['种子', '跑种子', '刷种子', 'seed', 'seeds'].includes(q)) return findItem('assorted_seeds');
  return dataset.items.find(i => sourcesFor(i.id).length && [i.nameZh, i.nameEn, ...(i.aliases || [])].some(n => normalized(n) === q));
}

function usefulPart(item) {
  return plan.missing.find(row => item.recyclesInto[row.item.id])?.item;
}

function renderItemRow(item, perKg = false) {
  const decision = getEffectiveDecision(item);
  const action = decision.action;
  const part = usefulPart(item);
  const sub = decision.reason || (part ? `可拆出${part.nameZh} ×${item.recyclesInto[part.id]}` : item.category);
  const label = action === 'keep' && decision.needed ? `留 ${decision.needed} 件` : ACTION_META[action].short;
  return `<button type="button" class="item-row liquid-press" data-open-item="${escapeHtml(item.id)}">
    <span class="item-left">${renderItemIcon(item)}
      <span class="item-name-group"><span class="item-name">${escapeHtml(item.nameZh)}</span>
      <span class="item-sub">${escapeHtml(sub)}</span></span>
    </span>
    <span class="item-right">
      <span class="badge-glass badge-${action}">${label}</span>
      <span class="item-price num-tabular">${perKg === true && item.weight ? formatPrice(item.valuePerKg) + '/kg' : formatPrice(item.price)}</span>
    </span>
  </button>`;
}

function renderFooterBar() {
  const timestamp = dataset.meta.generatedAt || '';
  const updated = Date.parse(timestamp.replace(' ', 'T').replace(' UTC', 'Z'));
  const date = Number.isFinite(updated) ? `${updateTime.format(updated)}（北京时间）` : escapeHtml(timestamp);
  return `<footer class="footer-status glass-l1">
    <span>ARCRUN.NET　${dataset.items.length} 件物资 · ${dataset.workshops.length} 个工作台 · ${dataset.maps.length} 张地图 · ${dataset.bots.length} 种 ARC</span>
    ${officialLink('官方百科')}
    <span>${dataset.offline ? '离线数据' : '数据更新'}　${date}
    ${renderInfoTip('工作台 2–5 级升级材料和部分物资数值参照官方百科。基础数据来自 RaidTheory/arcraiders-data，建造材料和制作配方以游戏内为准。', 'align-right align-top')}</span>
  </footer>`;
}

function renderInfoTip(text, alignClass = '') {
  return `
    <span class="info-tip">
      <button type="button" class="info-tip-btn" aria-label="查看说明">?</button>
      <span class="info-tip-pop ${alignClass}" role="tooltip">${escapeHtml(text)}</span>
    </span>
  `;
}

function renderSeedTerm(heading = false) {
  const id = heading ? 'seed-heading-tip' : 'seed-shortcut-tip';
  const label = `${icon('seed', heading ? 22 : 18)}跑种子`;
  return `<div class="seed-term">
    ${heading ? `<h2 class="card-title">${label}</h2>` :
      `<button type="button" data-find-sources="assorted_seeds" aria-describedby="${id}">${label}</button>`}
    <button type="button" class="seed-help" aria-label="什么是跑种子？" aria-describedby="${id}">
      <span aria-hidden="true">?</span>
    </button>
    <span class="info-tip-pop" role="tooltip" id="${id}">收集混合种子，找塞莱斯特换物资。种子可以直接捡，也可以拆解多余的杏子和柠檬获得。</span>
  </div>`;
}

function searchBox(id, value) {
  return `<div class="search-input-shell">
    ${icon('search', 20)}
    <input id="${id}-search-input" aria-label="搜索物资" class="search-input" type="search"
      placeholder="搜物资，如种子、齿轮、引擎" value="${escapeHtml(value)}" autocomplete="off">
    <button type="button" class="link-btn" id="clear-${id}-search" ${value ? '' : 'hidden'}>清空</button>
    <span class="kbd-hint" id="${id}-search-kbd" ${value ? 'hidden' : ''}>/</span>
  </div>`;
}

function syncClear(id, value) {
  document.getElementById(`clear-${id}-search`).hidden = !value;
  document.getElementById(`${id}-search-kbd`).hidden = Boolean(value);
}

function sourceLink(target) {
  const count = sourcesFor(target.id).length;
  if (!count) return '';
  return `<button class="source-link" type="button" data-find-sources="${escapeHtml(target.id)}">
    ${icon(target.id === 'assorted_seeds' ? 'seed' : 'box', 20)}
    <span>能拆出${escapeHtml(target.nameZh)}的物资 · ${count} 种</span>${icon('arrow')}</button>`;
}

function quickResults(query, limit) {
  const matches = filterItems(query, 'all', 'all', 'keep-first');
  const target = targetFor(query);
  return `${target ? sourceLink(target) : ''}${matches.slice(0, limit).map(i => renderItemRow(i)).join('') ||
    '<p class="card-subtitle">没找到这件物资，试试名称中的两个字。</p>'}`;
}

function updateHomeSearchPartial() {
  const query = document.getElementById('home-search-input').value;
  const el = document.getElementById('home-instant-results');
  el.innerHTML = query.trim() ? quickResults(query, 6) : '';
  syncClear('home', query);
}

function renderHomeView() {
  const order = visibleTiles(ui.homeLayout);
  if (!order.length) {
    return '<p class="card-subtitle" id="home-empty">已隐藏所有首页板块。在右上角的「页面设置」中打开「首页布局」即可恢复。</p>' + renderFooterBar();
  }
  const pinned = plan.benches.find(b => b.ws.id === state.pinned);
  const shortlist = pinned ? pinned.reqs.map(benchMaterial).filter(row => row.missing) : plan.missing;
  const featured = ['assorted_seeds', 'rusted_gear', 'toaster', 'dog_collar'].map(findItem).filter(Boolean);
  const planIndex = order.indexOf('plan');
  const itemsIndex = order.indexOf('items');
  const pair = planIndex >= 0 && itemsIndex >= 0 && Math.abs(planIndex - itemsIndex) === 1 ? 'col-6' : 'col-12';
  const tiles = {
    events: renderEventPanel,
    level: renderLevelGuide,
    plan: () => `<article class="bento-card glass-l1 ${pair}" id="home-plan">
      <div class="card-head"><h2 class="card-title">${pinned ? escapeHtml(pinned.ws.nameZh) + ' · 还缺什么' : '这趟带什么回来'}</h2>
        <button class="link-btn" data-plan-view="list">全部清单</button></div>
      <div class="material-list">${shortlist.slice(0, 4).map(r => renderMaterial(r, where(r.item))).join('') ||
        `<p class="ready">${plan.list.length ? '下一级材料已齐，可以去工作台了。' : '所有工作台都已满级。'}</p>`}</div>
    </article>`,
    items: () => `<article class="bento-card glass-l1 ${pair}" id="home-items">
      <div class="card-head"><h2 class="card-title">常用物资</h2><button class="link-btn" data-goto-tab="loot">查全部</button></div>
      <div class="item-list">${featured.map(i => renderItemRow(i)).join('')}</div>
    </article>`,
    maps: renderHomeMapLinks,
  };
  // Insert around the original search input to preserve focus and IME composition.
  const hero = document.getElementById('home-hero');
  const index = order.indexOf('search');
  if (index > 0) hero.insertAdjacentHTML('beforebegin', order.slice(0, index).map(id => tiles[id]()).join(''));
  hero.insertAdjacentHTML('afterend', order.slice(index + 1).map(id => tiles[id]()).join(''));
  return renderFooterBar();
}

function levelEvent() {
  const now = Date.now();
  const event = calendar.entries.find(e => e.nameZh === '诱导行动' && e.endTime > now);
  if (!event) return calendar.status === 'ready' ? '本次排期暂无诱导行动，先沿撤离路线清理 ARC。' : '';
  const time = event.startTime <= now ? '进行中，' + eventTime(event.endTime) + ' 结束' : eventTime(event.startTime) + ' 开始';
  return `<button class="text-link" data-map="${escapeHtml(event.mapId)}">
    ${renderEventIcon(event) || icon('calendar', 16)}诱导行动 · ${escapeHtml(eventMap(event))} · ${time}${icon('arrow', 16)}</button>`;
}

const levelRoutes = {
  solo: {
    label: '单人搜刮',
    steps: [
      ['掩埋废城选近点', '离医院近就搜药柜，离住宅区近就翻抽屉。沿一侧逐屋搜，少在两片区域之间来回跑。'],
      ['只打挡路的 ARC', '遇到黄蜂，集中点射同一侧的推进器。确认安全再搜残骸，听到交火就换栋楼。'],
      ['沿撤离方向收尾', '先确认哪个出口还开着。沿途开箱和成功撤离都能赚经验，别为腾背包反复停下。'],
    ],
    maps: ['buried_city'],
  },
  start: {
    label: '新手起步',
    steps: [
      ['先挑同路任务', '先看任务奖励，优先选标有经验、目标又在大坝战场同一区域的任务。进图先标撤离点。'],
      ['顺路搜一片', '靠近居民公寓就逐层翻柜，靠近发电厂就搜工具箱。任务点太远，先搜身边这片再走。'],
      ['带着材料撤离', '拿齐目标物就往出口走，路上只打能快速解决的小型 ARC。回基地交任务，再接下一趟。'],
    ],
    maps: ['dam_battlegrounds'],
  },
  team: {
    label: '组队打 ARC',
    steps: [
      ['找一场诱导行动', '备好弹药和治疗品。先找有掩体、能退回室内的位置，再激活诱导器。每一波 ARC 都会更强。'],
      ['集中火力拆弱点', '碰到火箭手，先躲过齐射，再一起打推进器。遇到跳跃者，用门框挡扑击，等它落地再扔燃烧弹。'],
      ['轮流搜残骸', '一人警戒，其余人趁空当搜刮。弹药见底就撤，别为多打一波耗掉回程补给。'],
    ],
    maps: [],
  },
};

function levelRouteContent() {
  const route = levelRoutes[ui.levelRoute];
  const links = route.maps.map(id => dataset.maps.find(m => m.id === id)).filter(Boolean).map(m =>
    `<button class="link-btn" data-map="${escapeHtml(m.id)}">${icon('pin', 15)}${escapeHtml(m.nameZh)}${m.cnVerified ? m.unlockRuns ? ' · ' + m.unlockRuns + ' 局解锁' : ' · 初始开放' : ''}</button>`);
  if (ui.levelRoute === 'start') links.push('<button class="link-btn" data-plan-view="list">看出发清单</button>');
  else links.push('<button class="link-btn" data-arc-sort="xp">按经验查 ARC</button>');
  const botId = { solo: 'arc_wasp', team: 'arc_rocketeer' }[ui.levelRoute];
  const bot = dataset.bots.find(b => b.id === botId);
  const example = Number.isSafeInteger(bot?.destroyXp) && Number.isSafeInteger(bot?.lootXp)
    ? `<span class="card-subtitle">图鉴参考 · ${escapeHtml(bot.nameZh)}击毁 ${bot.destroyXp} + 搜刮 ${bot.lootXp} XP</span>` : '';
  return `<ol class="level-steps">${route.steps.map(([title, body], i) =>
    `<li><strong><span>0${i + 1}</span>${title}</strong><p>${body}</p></li>`).join('')}</ol>
    <div class="level-links">
      ${ui.levelRoute === 'team' ? '<span id="level-event">' + levelEvent() + '</span>' : ''}
      ${links.join('')}${example}
    </div>`;
}

function renderLevelGuide() {
  return `<section class="bento-card glass-l1 col-12" id="level-guide" aria-label="快速升级">
    <div class="card-head">
      <h2 class="card-title">${icon('rise', 21)}快速升级</h2>
      <div class="segmented" role="group" aria-label="升级路线">
        ${choices('level-route', Object.entries(levelRoutes).map(([id, route]) => [id, route.label]), ui.levelRoute)}
      </div>
    </div>
    <div id="level-route">${levelRouteContent()}</div>
    <div class="level-foot">
      <details class="level-compare">
        <summary>比较每分钟经验</summary>
        <p class="card-subtitle">用结算页的角色经验除以总用时。把匹配、整备和撤离都算进去，连续跑几局再比较，失败的局也算。</p>
        ${['A', 'B'].map(name => `<div class="level-run">
          <strong>路线 ${name}</strong>
          <label>总经验<input type="number" min="0" inputmode="numeric" aria-label="路线 ${name} 总经验"></label>
          <label>分钟<input type="number" min="0.1" step="any" inputmode="decimal" aria-label="路线 ${name} 总分钟"></label>
          <output aria-label="路线 ${name} 每分钟经验">— XP/分</output>
        </div>`).join('')}
      </details>
      <a class="official-link" href="https://www.taptap.cn/moment/873910212849828612?group_id=953108" target="_blank" rel="noopener noreferrer">同频测试事件说明 ↗</a>
    </div>
  </section>`;
}

function updateLevelRate(row) {
  const [xp, minutes] = row.querySelectorAll('input');
  const rate = xp.valueAsNumber / minutes.valueAsNumber;
  const valid = xp.validity.valid && minutes.validity.valid && Number.isFinite(rate);
  row.querySelector('output').textContent = (valid ? Math.round(rate).toLocaleString('zh-CN') : '—') + ' XP/分';
}

function renderHomeMapLinks() {
  return `<div id="home-maps" class="bento-card glass-l1 col-12">
    <div class="card-head"><h2 class="card-title">按地图找物资</h2><button class="link-btn" data-goto-tab="arc">查 ARC 弱点</button></div>
    <div class="quick-maps-grid">${dataset.maps.map(m => `<button class="quick-map-tile" data-map="${escapeHtml(m.id)}">
      <strong>${escapeHtml(m.nameZh)}</strong><span class="card-subtitle">${escapeHtml(m.keySpots.join(' · '))}</span></button>`).join('')}</div>
  </div>`;
}

function choices(attr, options, active) {
  return options.map(([id, label]) =>
    `<button type="button" class="chip-btn liquid-press ${id === active ? 'is-active' : ''}" aria-pressed="${id === active}" data-${attr}="${id}">${label}</button>`
  ).join('');
}

function renderSources(target) {
  const seeds = target.id === 'assorted_seeds';
  const value = row => ui.yieldSort === 'stack' ? row.base * (row.item.stackSize || 0) : row[ui.yieldSort];
  const rows = [...sourcesFor(target.id)].sort((a, b) => value(b) - value(a) || b.base - a.base);
  return `<section class="source-panel glass-l1">
    <div class="card-head">
      ${seeds ? renderSeedTerm(true) : `<h2 class="card-title">${icon('box', 22)}拆出${escapeHtml(target.nameZh)}</h2>`}
      ${materialLink(target.id, '查看' + target.nameZh, 'link-btn')}
    </div>
    ${seeds ? `<div class="route-tips">
      <button data-map="the_blue_gate">${icon('pin', 16)}蓝门 · 橄榄林</button>
      <button data-map="stella_montis">${icon('pin', 16)}星辰山 · 离巢设施</button>
      <span>繁花盛放时多找果篮，废品仔要的水果先留够。</span></div>` : ''}
    <div class="source-controls">
        <span class="card-subtitle">共 ${rows.length} 种 · 局内和基地按单件计算，满格按整叠回收计算</span>
        <div class="chips-row">${choices('yield-sort', [['field','局内拆解'], ['base','基地回收'], ['stack','满格带回']], ui.yieldSort)}</div>
    </div>
    <div class="yield-table num-tabular" data-sort="${ui.yieldSort}">
      <div class="yield-row yield-head"><span>物资 / 来源</span><span>局内</span><span>基地</span><span>满格</span></div>
      ${rows.map(({item, base, field}) => {
        const d = getEffectiveDecision(item);
        const reserve = d.needed ? `工作台留 ${d.needed} 件` : d.action === 'keep' ? '先看用途' : '';
        return `<button class="yield-row" data-open-item="${escapeHtml(item.id)}">
          <span class="item-left">${renderItemIcon(item)}
            <span class="item-name-group">
              <span class="item-name">${escapeHtml(item.nameZh)}</span>
              <span class="item-sub">${reserve ? `<b>${reserve}</b> · ` : ''}${escapeHtml(seeds && reserve && places(item).length ? places(item)[0].split(' · ')[1] : where(item))}</span>
            </span>
          </span>
          <span>${field || '—'}</span><span>${base || '—'}</span>
          <span>${base && item.stackSize ? base * item.stackSize : '—'}${item.stackSize && base ? `<small>${item.stackSize} 件</small>` : ''}</span>
        </button>`;
      }).join('')}
    </div>
  </section>`;
}

function updateLootListPartial() {
  const matches = filterItems(ui.lootQuery, ui.lootAction, ui.lootRarity, ui.lootSort);
  const visible = matches.slice(0, ui.lootLimit);
  const target = targetFor(ui.lootQuery);
  document.getElementById('loot-sources').innerHTML = target ? renderSources(target) : '';
  document.getElementById('loot-count-meta').textContent = `${target ? '相关物资' : '物资'} · ${matches.length} 件`;
  document.getElementById('loot-grid-container').innerHTML = visible.map(i => renderItemRow(i, ui.lootSort === 'per-kg')).join('') ||
    `<div class="card-subtitle">没有符合条件的物资。<button class="link-btn" data-reset-filters>清除筛选</button></div>`;
  document.getElementById('loot-load-more-wrap').innerHTML = matches.length > visible.length ?
    `<button class="load-more-btn glass-l2" id="load-more-loot">继续看，还有 ${matches.length - visible.length} 件</button>` : '';
  syncClear('loot', ui.lootQuery);
}

function renderLootView() {
  return `<section aria-label="物资速查">
    <div class="view-header"><h1 class="view-title">物资速查</h1>
      ${renderSeedTerm()}
    </div>
    ${searchBox('loot', ui.lootQuery)}
    <div id="loot-sources"></div>
    <div class="loot-filters">
      <div class="chips-row">${choices('loot-action', [['all','全部'],['keep','建议留'],['parts','能拆解'],['sell','可出售']], ui.lootAction)}</div>
      <div class="filter-options">
        <span id="loot-count-meta" class="card-subtitle" aria-live="polite"></span>
        <select aria-label="按稀有度筛选" id="loot-rarity">${[['all','全部稀有度'], ...Object.entries(RARITY_META).map(([key, v]) => [key, v.label])].map(([key, label]) =>
          `<option value="${key}" ${ui.lootRarity === key ? 'selected' : ''}>${label}</option>`).join('')}</select>
        <select aria-label="排序方式" id="loot-sort">${[['price-desc','售价最高'],['per-kg','每公斤价值'],['keep-first','留用优先']].map(([key, label]) =>
          `<option value="${key}" ${ui.lootSort === key ? 'selected' : ''}>${label}</option>`).join('')}</select>
      </div>
    </div>
    <div id="loot-grid-container" class="cards-grid-2"></div>
    <div id="loot-load-more-wrap" class="load-more-wrap"></div>
  </section>${renderFooterBar()}`;
}

function renderMapsView() {
  return `<section aria-label="战术地图">
    <div class="view-header"><h1 class="view-title">去哪里搜</h1>
      <span class="card-subtitle">地点供参考，事件以游戏内为准</span></div>
    ${renderEventPanel()}
    <div class="cards-grid-2">${dataset.maps.map((m, index) => {
      const evt = (dataset.eventTips || dataset.eventSchedules || []).find(e => e.mapId === m.id);
      return `<article class="bento-card glass-l1 map-card" id="map-${escapeHtml(m.id)}">
        <div class="card-head">
          <h2 class="card-title">${icon('pin')}${escapeHtml(m.nameZh)}</h2>
          <span class="card-subtitle">${m.cnVerified ? (m.unlockRuns ? `${m.unlockRuns} 局解锁` : '初始开放') + ' · ' + escapeHtml(m.duration) : escapeHtml(m.nameEn)}</span>
        </div>
        <p>${escapeHtml(m.summary)}</p>
        <div class="map-spots">${m.finds.length ? m.finds.map(f =>
          `<div class="source-tags"><span>${escapeHtml(f.spot)}</span>${f.items.map(id => materialLink(id, null, 'loot-tag')).join('')}</div>`
        ).join('') : escapeHtml(m.keySpots.join(' · '))}</div>
        ${evt ? `<div class="map-event">
          ${eventLabel(evt, 'map-' + index)} · ${escapeHtml(evt.desc)}
        </div>` : ''}
      </article>`;
    }).join('')}</div>
  </section>${renderFooterBar()}`;
}

function counter(item) {
  const id = escapeHtml(item.id);
  const name = escapeHtml(item.nameZh);
  const n = state.counts[item.id] || 0;
  return `<span class="stepper">
    <button class="step-btn" data-step-item="${id}" data-step-delta="-1" aria-label="减少${name}" ${n ? '' : 'disabled'}>−</button>
    <input inputmode="numeric" autocomplete="off" class="num-tabular" data-stock="${id}" aria-label="${name}库存" value="${n}" maxlength="6">
    <button class="step-btn" data-step-item="${id}" data-step-delta="1" aria-label="增加${name}">+</button>
  </span>`;
}

function renderMaterial({ item, qty, missing }, subtitle) {
  const total = plan.materials.get(item.id);
  const shared = total && qty < total.qty && total.owned < total.qty;
  return `<div class="material-row">
    <button class="item-left" data-open-item="${escapeHtml(item.id)}">
      ${renderItemIcon(item)}
      <span class="item-name-group">
        <span class="item-name">${escapeHtml(item.nameZh)}</span>
        <span class="item-sub">${escapeHtml(subtitle)}</span>
      </span>
    </button>
    <span class="material-gap ${missing ? '' : 'ready'}">${missing ? `缺 ${missing}` : shared ? '够本台' : '已齐'}<small>需 ${qty}</small></span>
    ${counter(item)}
  </div>`;
}

function benchMaterial(r) {
  const { item, owned } = plan.materials.get(r.itemId);
  return { item, qty: r.qty, missing: Math.max(0, r.qty - owned) };
}

function renderBench({ws, level, reqs}) {
  const id = escapeHtml(ws.id);
  const name = escapeHtml(ws.nameZh);
  const pinned = state.pinned === ws.id;
  const rows = reqs.map(benchMaterial);
  const ready = rows.filter(r => !r.missing).length;
  const canUpgrade = ready === rows.length && rows.length > 0;
  const levels = Array.from({length: ws.maxLevel + 1}, (_, n) => n).filter(n => n || ws.levels[1]);
  const target = level ? `升到 ${level + 1} 级` : '建造参考';
  return `<article class="bento-card glass-l1 bench ${pinned ? 'pinned' : ''}" data-bench="${id}">
    <div class="card-head">
      <div class="bench-title">
        <span class="bench-symbol">${icon(ws.id, 21)}</span><h2 class="card-title">${name}</h2>
        ${rows.length ? `<button class="pin-btn" data-pin="${id}" aria-label="优先收集${name}材料" title="在首页和清单里优先显示" aria-pressed="${pinned}">${icon('star', 17)}</button>` : ''}
      </div>
      <div class="level-group" role="group" aria-label="${name}当前等级">
        ${levels.map(n => `<button data-ws-id="${id}" data-ws-level="${n}" aria-label="${name}${n === 0 ? '未建造' : n + ' 级'}" aria-pressed="${level === n}">${n || '未建'}</button>`).join('')}
      </div>
    </div>
    ${rows.length ? `<div class="bench-progress">
      <strong>${target}</strong>
      <span class="track"><span style="width:${100 * ready / rows.length}%"></span></span>
      <span class="${canUpgrade ? 'ready' : ''}">${ready} / ${rows.length} 种已齐</span>
    </div>
    <div class="material-list">${rows.map(r => {
      const total = plan.materials.get(r.item.id);
      const combined = total.qty - total.owned;
      const note = combined > 0 && !r.missing ? `还缺 ${combined} 件` : `共需 ${total.qty} 件`;
      return renderMaterial(r, total.uses.length > 1 ? `${total.uses.length} 台${note} · ${where(r.item)}` : where(r.item));
    }).join('')}</div>
    ${canUpgrade ? `<button class="finish-btn" data-upgrade="${id}">${icon('check')}记录${level ? '升级' : '建造'}并扣除材料</button>` : ''}
    ` : `<div class="ready max-level">${icon('check')}已满级</div>`}
  </article>`;
}

function renderPlanList() {
  const rows = ui.onlyMissing ? plan.missing : plan.list;
  return `<div class="bento-card glass-l1 plan-list">
    <div class="card-head">
      <h2 class="card-title">出发清单</h2>
      <button class="chip-btn" aria-pressed="${ui.onlyMissing}" data-only-missing>${ui.onlyMissing ? '✓ ' : ''}只看还缺的</button>
    </div>
    <div class="cards-grid-2">${rows.map(r => {
      const uses = r.uses.map(u => u.ws.nameZh + (r.uses.length > 1 ? ` ×${u.qty}` : '')).join('、');
      return renderMaterial(r, `${r.pinned ? '★ ' : ''}${uses} · ${where(r.item)}`);
    }).join('') || `<p class="ready">${plan.list.length ? '材料都齐了，去工作台记录升级吧。' : '工作台都已满级。'}</p>`}</div>
  </div>`;
}

function renderWorkshopView() {
  const list = ui.planView === 'list';
  const complete = plan.benches.filter(b => !b.reqs.length).length;
  return `<section class="workshop-view">
    <div class="view-header">
      <div><h1 class="view-title">工作台</h1>
        <div class="plan-summary">
          <strong>${plan.missing.length ? `还缺 ${plan.missing.length} 种材料` : '材料已齐'}</strong>
          <span>满级 ${complete} / ${plan.benches.length}</span><span>进度保存在本机</span>
        </div>
      </div>
      <div class="segmented">${choices('plan-view', [['benches','按工作台'],['list','出发清单']], ui.planView)}</div>
    </div>
    ${state.reviewExamples ? `<div class="detail-box example-notice">旧版预填了齿轮、烤面包机、堡垒电池和黄蜂引擎。是否清除这些示例数量？
      <button class="link-btn" data-examples="clear">清除示例</button><button class="link-btn" data-examples="keep">保留</button></div>` : ''}
    <p class="plan-help">${list ? '已合并各工作台下一级所需的材料，共用库存只算一次。' :
      '选择当前等级，填入库存。标星后，首页只显示这台缺少的材料。'}点击物资查看来源。</p>
    ${list ? renderPlanList() : `<div class="cards-grid-2 benches">${plan.benches.map(renderBench).join('')}</div>`}
  </section>${renderFooterBar()}`;
}

function renderArcPhoto(bot) {
  const url = bot.image;
  if (typeof url !== 'string') return '';
  const local = /^\.\/assets\/bots\/(arc_[a-z0-9_]+)\.webp(?:\?v=[a-f0-9]{16})?$/.exec(url);
  if (local?.[1] !== bot.id && !url.startsWith('https://cdn.arctracker.io/bots/')) return '';
  return `<button type="button" class="arc-photo" data-arc-photo="${escapeHtml(bot.id)}"
      aria-label="查看${escapeHtml(bot.nameZh)}大图" aria-haspopup="dialog">
    <img src="${escapeHtml(url)}" loading="lazy" decoding="async" alt="${escapeHtml(bot.nameZh)}外观" referrerpolicy="no-referrer">
    ${icon('expand', 20)}
  </button>`;
}

function renderArcView() {
  // Older offline data only carries destroyXp. Don't treat unknown loot XP as zero.
  const hasXp = dataset.bots.every(b => Number.isSafeInteger(b.destroyXp) && Number.isSafeInteger(b.lootXp));
  const total = b => b.destroyXp + b.lootXp;
  const byXp = hasXp && ui.arcSort === 'xp';
  const bots = byXp ? [...dataset.bots].sort((a, b) => total(b) - total(a)) : dataset.bots;
  return `<section aria-label="ARC 图鉴">
    <div class="view-header">
      <h1 class="view-title">ARC 弱点与掉落</h1>
      ${hasXp ? `<div class="segmented" role="group" aria-label="图鉴排序">
        ${choices('arc-sort', [['threat','按威胁'],['xp','按经验']], ui.arcSort)}
      </div>` : ''}
    </div>
    <p class="plan-help">${byXp ? '按一次击毁和一次搜刮的经验合计排序，不含伤害经验，未计算耗时。' : '点击图片放大，点击掉落物查看用途。'}</p>
    <div class="cards-grid-3">${bots.map(b => {
      const priority = id => Number(!findItem(id)?.allWorkshopReqs.length && !id.startsWith(b.id.replace(/^arc_(the_)?/, ''))) +
        dataset.bots.filter(bot => bot.dropIds.includes(id)).length;
      const ids = [...b.dropIds].sort((a, b) => priority(a) - priority(b));
      return `<article class="bento-card glass-l1 arc-card">
        ${renderArcPhoto(b)}
        <div class="card-head">
          <h2 class="card-title">${escapeHtml(b.nameZh)} <small>${escapeHtml(b.nameEn)}</small></h2>
          <span class="badge-glass badge-${b.threatLevel === 'boss' ? 'keep' : b.threatLevel === 'high' ? 'sell' : 'salvage'}">${escapeHtml(b.threat)}</span>
        </div>
        <strong>弱点　${escapeHtml(b.weakpoint)}</strong><p>${escapeHtml(b.tactic)}</p>
        ${hasXp ? `<div class="arc-xp">
          <span>击毁 ${b.destroyXp.toLocaleString('zh-CN')}</span><span>搜刮 ${b.lootXp.toLocaleString('zh-CN')}</span>
          <b>合计 ${total(b).toLocaleString('zh-CN')} XP</b>
        </div>` : ''}
        <div class="source-tags">${ids.slice(0, 3).map(id => materialLink(id, null, 'loot-tag')).join('')}
          ${ids.length > 3 ? `<button class="link-btn" data-more-drops="${escapeHtml(b.id)}" aria-label="展开其余 ${ids.length - 3} 种掉落物">+${ids.length - 3}</button>` : ''}
        </div>
      </article>`;
    }).join('')}</div>
    <dialog id="arc-viewer" aria-labelledby="arc-caption"></dialog>
    <p class="arc-credits">图鉴资料来自 <a href="https://github.com/RaidTheory/arcraiders-data">RaidTheory</a> 和
      <a href="https://arctracker.io/">ARCTracker</a> · 游戏画面 © Embark Studios AB</p>
  </section>${renderFooterBar()}`;
}

function partsHtml(parts) {
  return Object.entries(parts).map(([id, qty]) => `${materialLink(id)} ×${qty}`).join('、') || '不能拆';
}

function renderUse(item, d) {
  const quests = item.questReqs.map(q => `<div class="use-line"><span>任务「${escapeHtml(q.questName)}」</span><b>×${q.qty}</b></div>`).join('');
  const pending = d.pending.map(r => `<div class="use-line"><span>${escapeHtml(r.workshopName)} · ${r.targetLevel === 1 ? '建造' : '升到 ' + r.targetLevel + ' 级'}</span><b>×${r.qty}</b></div>`).join('');
  const gap = d.missing > 0 ? `还缺 ${d.missing} 件` : '已备齐';
  return `${d.needed ? `<div class="detail-box">
      <div class="card-head"><strong>需留 ${d.needed} 件 · ${gap}</strong>${counter(item)}</div>
      ${pending}
    </div>` : ''}
    ${quests ? `<div class="detail-box"><strong>任务所需</strong>${quests}</div>` : ''}`;
}

function renderOrigin(item) {
  const locations = places(item);
  const bots = drops(item);
  const craft = item.craftBenches.map(id => dataset.workshops.find(w => w.id === id)?.nameZh ||
    (id === 'in_raid' ? '局内' : '基础工作台')).join(' / ');
  const level = item.craftLevel ? ` ${item.craftLevel} 级` : '';
  const recipe = Object.keys(item.recipe).length ? `<div>制作参考${item.craftQuantity > 1 ? ' ×' + item.craftQuantity : ''} · ${escapeHtml(craft)}${level}<br>${partsHtml(item.recipe)}</div>` : '';
  const from = [locations.join('、') || (bots.length ? '' : item.areas.join('、')), bots.length ? '击毁' + bots.join('、') : ''].filter(Boolean);
  const sources = sourceLink(item);
  if (!from.length && !recipe && !sources) return '';
  return `<div class="detail-box origin">
    <strong>获取途径</strong>${from.map(text => `<div>${icon('pin', 15)} ${escapeHtml(text)}</div>`).join('')}
    ${recipe}${sources}
  </div>`;
}

function renderDetailDrawer() {
  const backdrop = document.getElementById('detail-drawer-backdrop');
  const content = document.getElementById('detail-drawer-content');
  const item = findItem(ui.selectedItemId);
  backdrop.classList.toggle('is-open', Boolean(item));
  if (!item) return;
  const d = getEffectiveDecision(item);
  const diff = item.recycleValue - item.price;
  const recycle = Object.keys(item.recyclesInto).length;
  const priceTip = !recycle ? '' : diff === 0 ? '直接卖和回收后出售的收益相同。' :
    `${diff > 0 ? '回收后出售' : '直接出售'}多赚 ${formatPrice(Math.abs(diff))}。`;
  const hint = item.tip && !(item.allWorkshopReqs.length && !d.pending.length) ? item.tip : '';
  const surplus = d.needed && !item.questReqs.length && d.owned > d.needed ? `多出的 ${d.owned - d.needed} 件可以另作他用。` : '';
  const part = usefulPart(item);
  const partTip = d.action !== 'keep' && part ? `若要补齐工作台材料，回收可得${part.nameZh} ×${item.recyclesInto[part.id]}。` : '';
  const description = surplus || hint || partTip || (!d.needed && !item.questReqs.length && d.reason) ||
    (d.needed || item.questReqs.length ? '先留够所需数量，再处理多余的。' : priceTip || item.descZh);
  const usage = ['Modification', 'Augment'].includes(item.rawType) && item.descZh !== description
    ? item.descZh : '';
  content.innerHTML = `
    <div class="sheet-handle" aria-hidden="true"></div>
    <div class="card-head">
      ${ui.trail.length ? '<button class="link-btn" data-back-item>返回</button>' : ''}
      <div class="item-left">${renderItemIcon(item)}
        <div><h2 class="card-title" title="${escapeHtml(item.nameEn)}">${escapeHtml(item.nameZh)}</h2>
          <div class="card-subtitle">${RARITY_META[item.rarity].label} · ${escapeHtml(item.category)}</div></div>
      </div>
      <button class="icon-pill-btn" id="close-detail-btn" aria-label="关闭">${icon('close')}</button>
    </div>
    <div class="detail-advice"><span class="badge-glass badge-${d.action}">${ACTION_META[d.action].label}</span>
      ${escapeHtml(description || '')}</div>
    ${usage ? `<div class="item-usage">${escapeHtml(usage)}</div>` : ''}
    ${renderUse(item, d)}
    ${renderOrigin(item)}
    ${recycle || Object.keys(item.salvagesInto).length ? `<div class="detail-box breakdown">
      <div><span>基地回收</span><span>${partsHtml(item.recyclesInto)}</span></div>
      <div><span>局内拆解</span><span>${partsHtml(item.salvagesInto)}</span></div>
    </div>` : ''}
    <div class="prices">
      <div><span>直接出售</span><b>${formatPrice(item.price)}</b></div>
      <div><span>回收后估价</span><b>${recycle ? formatPrice(item.recycleValue) : '不可回收'}</b></div>
      <div><span>${item.weight ? item.weight + ' kg / 件' : '每格上限'}</span><b>${item.stackSize ? item.stackSize + ' 件 / 格' : '未知'}</b></div>
    </div>`;
}

function renderCmdPalette() {
  const backdrop = document.getElementById('cmd-backdrop');
  backdrop.classList.toggle('is-open', ui.cmdOpen);
  if (!ui.cmdOpen) return;
  const input = document.getElementById('cmd-input');
  document.getElementById('cmd-results').innerHTML = ui.cmdQuery.trim() ? quickResults(ui.cmdQuery, 10) :
    sourceLink(findItem('assorted_seeds')) + dataset.items.filter(i => i.featured).map(i => renderItemRow(i)).join('');
  if (document.activeElement !== input) input.focus();
}
function syncNavActive() {
  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.classList.toggle('is-active', btn.dataset.tab === state.activeTab);
  });
}

const settings = document.getElementById('page-settings');
let settingsTrigger;

function closeSettings(restoreFocus = false) {
  if (!settingsTrigger) return;
  const trigger = settingsTrigger;
  settingsTrigger = null;
  trigger.setAttribute('aria-expanded', 'false');
  settings.inert = true;
  settings.classList.remove('is-open');
  if (restoreFocus) trigger.focus({ preventScroll: true });
}

function toggleSettings(button) {
  if (settingsTrigger) return closeSettings(true);
  hideEventTip();
  for (const input of settings.querySelectorAll('input')) {
    input.checked = state[input.name] === input.value;
  }
  const anchor = button.getBoundingClientRect();
  settings.style.top = anchor.bottom + 12 + 'px';
  settings.style.right = Math.max(10, document.documentElement.clientWidth - anchor.right) + 'px';
  settings.style.maxHeight = Math.max(100, window.innerHeight - anchor.bottom - 24) + 'px';
  settingsTrigger = button;
  button.setAttribute('aria-expanded', 'true');
  settings.inert = false;
  settings.classList.add('is-open');
  settings.querySelector('input:checked').focus({ preventScroll: true });
}

function bindSettings() {
  document.querySelectorAll('[data-page-settings]').forEach(btn => {
    btn.hidden = false;
    btn.addEventListener('click', () => toggleSettings(btn));
  });
  settings.querySelector('[data-close-settings]').addEventListener('click', () => closeSettings(true));
  settings.addEventListener('change', e => {
    const { name, value } = e.target;
    if (name === 'theme') fadePage(() => setDisplayPreference(name, value));
    else setDisplayPreference(name, value);
  });
  settings.querySelector('[data-edit-layout]').addEventListener('click', () => {
    closeSettings(true);
    openLayoutEditor(ui.homeLayout, icon, layout => {
      ui.homeLayout = layout;
      if (state.activeTab === 'home') {
        renderApp();
        window.scrollTo(0, 0);
        reveal(document.getElementById('home-grid'));
      } else {
        showToast('首页布局已更新');
      }
    });
  });
  const dismissOutside = e => {
    if (settingsTrigger && !settings.contains(e.target) && !settingsTrigger.contains(e.target)) closeSettings();
  };
  document.addEventListener('pointerdown', dismissOutside);
  document.addEventListener('focusin', dismissOutside);
  window.addEventListener('resize', () => closeSettings());
  window.addEventListener('scroll', () => closeSettings(), { passive: true });
}

function motionEnabled() {
  return state.perfMode !== 'low' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// Only animate intentional content changes. Typing, countdowns and inventory edits stay immediate.
function reveal(element) {
  if (!element?.animate || !motionEnabled()) return;
  element.animate([
    { opacity: 0.2, transform: 'translateY(5px)' },
    { opacity: 1, transform: 'translateY(0)' },
  ], { duration: 200, easing: 'cubic-bezier(.22, 1, .36, 1)' });
}

function fadePage(update) {
  if (!motionEnabled()) return update();
  if (document.startViewTransition) {
    const transition = document.startViewTransition(update);
    // Rapid tab changes can supersede an unfinished transition.
    transition.ready.catch(() => {});
  } else {
    update();
    reveal(document.querySelector('main'));
  }
}

const calendar = { entries: [], view: 'auto', loading: false, status: '', loadedAt: 0, expiresAt: 0 };
const beijing = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const updateTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23',
});
const eventTime = t => beijing.format(t);
const eventMap = e => dataset.maps.find(m => m.id === e.mapId)?.nameZh || '';
// Keep follows saved under the previous event names.
const followId = e => (dataset.eventTips || dataset.eventSchedules || []).find(t => t.nameZh === e.nameZh)?.id || e.id;

function countdown(until, now) {
  const sec = Math.max(0, Math.ceil((until - now) / 1000));
  return [Math.floor(sec / 3600), Math.floor(sec / 60) % 60, sec % 60]
    .map(n => String(n).padStart(2, '0')).slice(sec < 3600 ? 1 : 0).join(':');
}

function renderEventPanel() {
  return `<section id="cn-events" class="bento-card glass-l1 col-12" aria-label="地图事件">${eventContent()}</section>`;
}

function renderEventIcon(entry) {
  if (!entry.icon) return '';
  return `<img class="event-icon" src="${escapeHtml(entry.icon)}" alt="" width="28" height="28"
    referrerpolicy="no-referrer" loading="lazy" decoding="async">`;
}

function eventLabel(entry, index) {
  const [description, advice] = eventHelp(entry);
  const id = 'event-help-' + index;
  const name = escapeHtml(entry.nameZh);
  const image = renderEventIcon(entry);
  return `<div class="event-label">
    <button type="button" class="event-name" aria-describedby="${id}">${image}${name}</button>
    <div role="tooltip" class="event-tip" id="${id}" hidden>
      <strong>${image}${name}</strong>
      <p>${escapeHtml(description)}</p>
      ${advice ? `<p class="event-advice">${escapeHtml(advice)}</p>` : ''}
    </div>
  </div>`;
}

function eventContent() {
  const now = Date.now();
  const { active, next, upcoming } = calendarWindow(calendar.entries, now);
  const available = active.length || upcoming.length;
  const status = available ? `北京时间 · 排期至 ${eventTime(calendar.expiresAt)}` :
    calendar.status === 'counting' ? '特别行动正在结票，地图事件排期生成中。' :
    calendar.status === 'unavailable' ? '暂时无法获取排期，稍后自动重试。' : '正在读取排期…';
  const view = calendar.view === 'auto' ? (active.length ? 'active' : 'next') : calendar.view;
  const groups = [['active', '进行中 ' + active.length], ['next', '下一轮 ' + next.length], ['all', '后续排期']];
  const head = `<div class="card-head">
    <div><h2 class="card-title">${icon('calendar')}地图事件</h2>
      <div class="card-subtitle" role="status">${status}</div>
    </div>
    <div class="calendar-actions">${officialLink('官方日历')}</div>
    ${available ? `<div class="segmented" role="group" aria-label="活动场次">${choices('event-view', groups, view)}</div>` : ''}
  </div>`;
  if (!available) return head;
  const rows = view === 'active' ? active : view === 'next' ? next : upcoming;
  const list = view === 'all';
  return head + `<div class="${list ? 'calendar-list' : 'event-grid'}">${rows.map((e, i) => {
      const current = now >= e.startTime;
      const id = followId(e);
      const marked = state.alertEvents.includes(id);
      const time = eventTime(e.startTime) + '–' + eventTime(e.endTime).slice(-5);
      const follow = `<button class="link-btn" data-toggle-alert="${escapeHtml(id)}" aria-pressed="${marked}">${marked ? '已关注' : '关注'}</button>`;
      if (list) return `<div><time>${time}</time><span>${escapeHtml(eventMap(e))}</span>${eventLabel(e, i)}${follow}</div>`;
      const until = current ? e.endTime : e.startTime;
      return `<div class="event-tile">
        <div class="event-top">
          <div><span class="card-subtitle">${escapeHtml(eventMap(e))}</span>
            ${eventLabel(e, i)}</div>
          <div class="event-clock"><span class="card-subtitle"><span class="event-hour">${eventTime(until).slice(-5)} </span><span class="event-until">距</span>${current ? '结束' : '开始'}</span>
            <div class="event-timer num-tabular" data-countdown="${until}">${countdown(until, now)}</div></div>
        </div>
        <div class="event-meta-row"><time>${time}</time>${follow}</div>
      </div>`;
    }).join('') || '<span class="card-subtitle">暂无场次</span>'}</div>`;
}

function updateEventPanel() {
  hideEventTip();
  const panel = document.getElementById('cn-events');
  if (panel) panel.innerHTML = eventContent();
  const slot = document.getElementById('level-event');
  if (slot) slot.innerHTML = levelEvent();
}

async function loadCalendar() {
  if (calendar.loading || document.hidden || !document.querySelector('#cn-events, #level-event')) return;
  const now = Date.now();
  if (calendar.loadedAt <= now && now < calendar.expiresAt) return;
  calendar.loading = true;
  calendar.entries = [];
  calendar.status = '';
  updateEventPanel();
  try {
    Object.assign(calendar, await getCalendar());
    calendar.view = 'auto';
  } finally {
    calendar.loading = false;
    updateEventPanel();
  }
}

function startEventTick() {
  let previous = Date.now();
  const tick = () => {
    const now = Date.now();
    const since = Math.max(previous, calendar.loadedAt);
    previous = now;
    if (now < calendar.loadedAt || now >= calendar.expiresAt) {
      if (state.activeTab === 'home' || state.activeTab === 'maps') loadCalendar();
      return;
    }
    if (!calendar.entries.length) return;
    const changed = time => time > since && time <= now;
    if (calendar.entries.some(e => changed(e.startTime) || changed(e.endTime))) {
      const alerts = calendar.entries.filter(e => changed(e.startTime) && e.endTime > now && state.alertEvents.includes(followId(e)));
      if (alerts.length) showToast(alerts.map(e => eventMap(e) + ' · ' + e.nameZh).join('、') + ' 已开始');
      updateEventPanel();
    } else {
      document.querySelectorAll('[data-countdown]').forEach(el => {
        el.textContent = countdown(Number(el.dataset.countdown), now);
      });
    }
  };
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', tick);
}

function renderApp() {
  hideEventTip();
  stockDirty = false;
  syncNavActive();
  plan = getPlan();
  const root = document.getElementById('app-view');
  const views = { home: renderHomeView, loot: renderLootView, workshop: renderWorkshopView, maps: renderMapsView, arc: renderArcView };
  const home = document.getElementById('home-grid');
  home.hidden = state.activeTab !== 'home';
  const showSearch = !ui.homeLayout.hidden.includes('search');
  document.documentElement.toggleAttribute('data-hide-home-search', !showSearch);
  home.querySelectorAll(':scope > :not(#home-hero)').forEach(el => el.remove());
  document.getElementById('home-links').innerHTML = !home.hidden && showSearch ? `
    ${renderSeedTerm()}
    <button data-plan-view="list">${icon('list')}出发清单</button>
    <button data-goto-tab="workshop">${icon('tools')}升工作台</button>` : '';
  if (!home.hidden && showSearch) updateHomeSearchPartial();
  else document.getElementById('home-instant-results').replaceChildren();
  root.innerHTML = views[state.activeTab]();
  loadCalendar();
  if (state.activeTab === 'loot') updateLootListPartial();
  renderDetailDrawer();
  renderCmdPalette();
  document.querySelector('.mobile-header').classList.toggle('has-search', ['home', 'loot'].includes(state.activeTab));
}

function navigate(tab, mapId) {
  closeSettings();
  fadePage(() => {
    state.activeTab = tab;
    ui.selectedItemId = null;
    ui.trail = [];
    ui.cmdOpen = false;
    ui.lootLimit = 36;
    saveState();
    renderApp();
    if (mapId) {
      const card = document.getElementById('map-' + mapId);
      card?.scrollIntoView({ block: 'center' });
      card?.classList.add('highlight');
    } else {
      window.scrollTo(0, 0);
    }
  });
}

function resetFilters() {
  Object.assign(ui, { lootAction: 'all', lootRarity: 'all', lootLimit: 36, lootSort: 'price-desc' });
}

function syncStock(input) {
  const n = Number(input.value);
  if (/^\d{1,6}$/.test(input.value)) setItemCount(input.dataset.stock, n);
  input.value = state.counts[input.dataset.stock] || 0;
}

function bindSeedTips() {
  function show(term) {
    const active = document.querySelector('.seed-term.is-open');
    active?.classList.remove('is-open', 'is-above');
    if (!term) return;
    const tip = term.querySelector('[role="tooltip"]');
    const { top, bottom } = term.getBoundingClientRect();
    const space = tip.offsetHeight + 12;
    const avoidRoutes = term.closest('.source-panel');
    term.classList.toggle('is-above', top > space && (avoidRoutes || innerHeight - bottom < space));
    term.classList.add('is-open');
  }

  // 同一入口内从文字移到问号或提示框时，保持说明可见。
  document.addEventListener('pointerover', e => {
    const term = e.target.closest('.seed-term');
    if (term && e.pointerType === 'mouse' && !term.contains(e.relatedTarget)) show(term);
  });
  document.addEventListener('pointerout', e => {
    const term = e.target.closest('.seed-term.is-open');
    if (term && e.pointerType === 'mouse' && !term.contains(e.relatedTarget)) show(null);
  });
  document.addEventListener('focusin', e => {
    const term = e.target.closest('.seed-term');
    if (term && e.target.matches(':focus-visible')) show(term);
  });
  document.addEventListener('focusout', e => {
    const term = e.target.closest('.seed-term.is-open');
    if (term && !term.contains(e.relatedTarget)) show(null);
  });
  document.addEventListener('click', e => {
    const help = e.target.closest('.seed-help');
    if (help) {
      const term = help.closest('.seed-term');
      show(term.classList.contains('is-open') ? null : term);
    } else if (!e.target.closest('.seed-term')) show(null);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') show(null);
  });
}

// Move only the open tip out of the scrolling list and the glass cards' stacking contexts.
let openEventTip;
function hideEventTip() {
  if (!openEventTip) return;
  const { button, tip } = openEventTip;
  tip.hidden = true;
  button.after(tip);
  openEventTip = null;
}

function showEventTip(button) {
  if (settingsTrigger || button === openEventTip?.button) return;
  hideEventTip();
  const tip = document.getElementById(button.getAttribute('aria-describedby'));
  openEventTip = { button, tip };
  document.body.append(tip);
  tip.hidden = false;
  const tile = button.closest('.event-tile');
  const rect = (tile || button).getBoundingClientRect();
  const dock = document.querySelector('.mobile-dock').getBoundingClientRect();
  const top = document.querySelector('.pc-nav-wrap').getBoundingClientRect().bottom + 10;
  const bottom = (dock.height ? dock.top : window.innerHeight) - 10;
  const above = rect.top - top - 8;
  const below = bottom - rect.bottom - 8;
  // Keep the follow button reachable, and leave neighboring names clear in the list.
  const list = button.closest('.calendar-list');
  const beside = list && rect.right + tip.offsetWidth + 24 < list.getBoundingClientRect().right - 72;
  tip.style.maxHeight = Math.max(80, beside ? bottom - top : Math.max(above, below)) + 'px';
  const x = beside ? rect.right + 10 : rect.left + (rect.width - tip.offsetWidth) / 2;
  const y = beside ? rect.top - 12 : above >= tip.offsetHeight || above > below
    ? rect.top - tip.offsetHeight - 8 : rect.bottom + 8;
  tip.style.top = Math.max(top, Math.min(y, bottom - tip.offsetHeight)) + 'px';
  tip.style.left = Math.max(10, Math.min(x, document.documentElement.clientWidth - tip.offsetWidth - 10)) + 'px';
}

function bindEventTips() {
  const trigger = target => {
    if (target?.closest?.('[data-toggle-alert]')) return;
    return target?.closest?.('.event-name') || target?.closest?.('.event-tile')?.querySelector('.event-name');
  };
  let dismiss;
  document.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || (!openEventTip && !e.target.closest('#cn-events, .map-event'))) return;
    const button = trigger(e.target);
    if (button || e.target.closest('.event-tip')) clearTimeout(dismiss);
    if (button) showEventTip(button);
  });
  document.addEventListener('pointerout', e => {
    if (!openEventTip || e.pointerType !== 'mouse') return;
    const { button, tip } = openEventTip;
    if ((trigger(e.target) === button || tip.contains(e.target)) &&
        trigger(e.relatedTarget) !== button && !tip.contains(e.relatedTarget)) {
      clearTimeout(dismiss);
      dismiss = setTimeout(() => {
        if (openEventTip?.tip === tip) hideEventTip();
      }, 140);
    }
  });
  document.addEventListener('focusin', e => {
    if (e.target.matches('.event-name:focus-visible')) {
      clearTimeout(dismiss);
      // Keyboard navigation can scroll the list before the new row settles.
      requestAnimationFrame(() => {
        if (document.activeElement === e.target) showEventTip(e.target);
      });
    }
  });
  document.addEventListener('focusout', e => {
    if (openEventTip?.button === e.target) hideEventTip();
  });
  document.addEventListener('click', e => {
    if (e.target.closest('.event-tip')) return;
    const button = e.target.closest('.event-name');
    clearTimeout(dismiss);
    if (!button || (openEventTip?.button === button && openEventTip.clicked)) return hideEventTip();
    showEventTip(button);
    openEventTip.clicked = true;
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') hideEventTip();
  });
  document.addEventListener('scroll', e => {
    if (openEventTip && e.target !== openEventTip.tip) hideEventTip();
  }, true);
  window.addEventListener('resize', hideEventTip);
}

function bindEvents() {
  bindSettings();
  bindEventTips();
  bindSeedTips();
  document.addEventListener('load', e => {
    if (e.target instanceof HTMLImageElement && e.target.matches('.item-icon-img')) e.target.classList.add('is-loaded');
  }, true);
  document.addEventListener('error', e => {
    if (!(e.target instanceof HTMLImageElement)) return;
    if (e.target.matches('.item-icon-img, .event-icon')) e.target.remove();
    e.target.closest('.arc-photo')?.remove();
    e.target.closest('#arc-viewer')?.close();
  }, true);

  document.addEventListener('focusin', e => {
    if (e.target.matches('[data-stock]')) e.target.select();
  });

  document.addEventListener('change', e => {
    if (e.target.matches('[data-stock]')) {
      syncStock(e.target);
      stockDirty = true;
    } else if (['loot-sort', 'loot-rarity'].includes(e.target.id)) {
      ui[e.target.id === 'loot-sort' ? 'lootSort' : 'lootRarity'] = e.target.value;
      ui.lootLimit = 36;
      updateLootListPartial();
    }
  });

  // 等点击完成再重绘，避免吞掉加减按钮的点击或打断下一格输入。
  let pressing = false;
  function refreshStock() {
    requestAnimationFrame(() => {
      if (stockDirty && !pressing && !document.activeElement?.matches('input')) renderApp();
    });
  }
  document.addEventListener('pointerdown', () => { pressing = true; });
  for (const event of ['pointerup', 'pointercancel']) {
    document.addEventListener(event, () => {
      pressing = false;
      if (stockDirty) refreshStock();
    });
  }
  document.addEventListener('focusout', e => {
    if (e.target.matches('input') && stockDirty) refreshStock();
  });

  document.addEventListener('click', e => {
    const button = e.target.closest('button');
    const data = button?.dataset || {};
    if (data.tab || data.gotoTab) {
      if (data.tab === 'workshop' || data.gotoTab === 'workshop') ui.planView = 'benches';
      navigate(data.tab || data.gotoTab);
      return;
    }
    if (data.map) {
      navigate('maps', data.map);
      return;
    }
    if (data.findSources) {
      resetFilters();
      ui.yieldSort = 'base';
      ui.lootQuery = data.findSources === 'assorted_seeds' ? '种子' : findItem(data.findSources).nameZh;
      navigate('loot');
      return;
    }
    if (data.yieldSort) {
      ui.yieldSort = data.yieldSort;
      updateLootListPartial();
      return;
    }
    if (data.levelRoute) {
      ui.levelRoute = data.levelRoute;
      for (const option of document.querySelectorAll('[data-level-route]')) {
        option.setAttribute('aria-pressed', String(option === button));
        option.classList.toggle('is-active', option === button);
      }
      const route = document.getElementById('level-route');
      route.innerHTML = levelRouteContent();
      reveal(route);
      if (ui.levelRoute === 'team') loadCalendar();
      return;
    }
    if (data.arcSort) {
      ui.arcSort = data.arcSort;
      if (state.activeTab !== 'arc') {
        navigate('arc');
        return;
      }
      renderApp();
      reveal(document.querySelector('#app-view .cards-grid-3'));
      document.querySelector('[data-arc-sort][aria-pressed="true"]').focus({ preventScroll: true });
      return;
    }
    if (data.arcPhoto) {
      const bot = dataset.bots.find(b => b.id === data.arcPhoto);
      const viewer = document.getElementById('arc-viewer');
      viewer.innerHTML = `<figure>
        <img src="${escapeHtml(bot.image)}" alt="${escapeHtml(bot.nameZh)}外观" referrerpolicy="no-referrer">
        <figcaption id="arc-caption"><strong>${escapeHtml(bot.nameZh)}</strong>弱点　${escapeHtml(bot.weakpoint)}</figcaption>
        <button type="button" data-close-photo aria-label="关闭大图">${icon('close', 22)}</button>
      </figure>`;
      viewer.showModal();
      return;
    }
    if (data.closePhoto !== undefined || e.target.id === 'arc-viewer') {
      document.getElementById('arc-viewer').close();
      return;
    }
    if (data.planView) {
      ui.planView = data.planView;
      navigate('workshop');
      return;
    }
    if (data.onlyMissing !== undefined) {
      ui.onlyMissing = !ui.onlyMissing;
      renderApp();
      return;
    }
    if (data.examples) {
      resolveExamples(data.examples === 'clear');
      renderApp();
      return;
    }
    if (data.moreDrops) {
      const bot = dataset.bots.find(b => b.id === data.moreDrops);
      button.parentElement.innerHTML = bot.dropIds.map(id => materialLink(id, null, 'loot-tag')).join('');
      return;
    }
    if (data.pin) {
      state.pinned = state.pinned === data.pin ? '' : data.pin;
      saveState();
      renderApp();
      showToast(state.pinned ? '首页和清单将优先显示这台的材料' : '已取消优先收集');
      return;
    }
    if (data.upgrade) {
      if (finishUpgrade(data.upgrade)) showToast('已记录等级并扣除本次材料');
      renderApp();
      return;
    }
    if (data.wsId) {
      setWorkshopLevel(data.wsId, Number(data.wsLevel));
      renderApp();
      showToast('已校准等级，库存不变');
      return;
    }
    if (data.stepItem) {
      const id = data.stepItem;
      const count = (state.counts[id] || 0) + Number(data.stepDelta);
      const before = button.closest('[data-bench]')?.dataset.bench;
      const oldTop = button.getBoundingClientRect().top;
      setItemCount(id, Math.max(0, count));
      renderApp();
      if (before) {
        const next = document.querySelector(`[data-bench="${CSS.escape(before)}"] [data-step-item="${CSS.escape(id)}"][data-step-delta="${data.stepDelta}"]`);
        if (next) window.scrollBy(0, next.getBoundingClientRect().top - oldTop);
      }
      return;
    }
    if (data.openCmd !== undefined) {
      ui.cmdOpen = true;
      renderCmdPalette();
      return;
    }
    if (e.target.id === 'cmd-backdrop' || button?.id === 'close-cmd-btn') {
      ui.cmdOpen = false;
      renderCmdPalette();
      return;
    }
    if (e.target.id === 'detail-drawer-backdrop' || button?.id === 'close-detail-btn') {
      ui.selectedItemId = null;
      ui.trail = [];
      renderDetailDrawer();
      return;
    }
    if (data.openItem || data.backItem !== undefined) {
      if (data.openItem && ui.selectedItemId) ui.trail.push(ui.selectedItemId);
      ui.selectedItemId = data.openItem || ui.trail.pop();
      ui.cmdOpen = false;
      renderCmdPalette();
      renderDetailDrawer();
      document.getElementById('detail-drawer-content').scrollTop = 0;
      document.getElementById('close-detail-btn')?.focus({ preventScroll: true });
      return;
    }
    if (button?.id === 'clear-home-search' || button?.id === 'clear-loot-search') {
      const input = button.previousElementSibling;
      input.value = '';
      input.focus();
      handleSearchUpdate(input);
      return;
    }
    if (data.lootAction || data.resetFilters !== undefined) {
      if (data.lootAction) ui.lootAction = data.lootAction;
      else resetFilters();
      ui.lootLimit = 36;
      renderApp();
      reveal(document.getElementById('loot-grid-container'));
      return;
    }
    if (button?.id === 'load-more-loot') {
      ui.lootLimit += 48;
      updateLootListPartial();
      return;
    }
    if (data.eventView) {
      calendar.view = data.eventView;
      updateEventPanel();
      reveal(document.querySelector('#cn-events .event-grid, #cn-events .calendar-list'));
      document.querySelector('[data-event-view][aria-pressed="true"]')?.focus({ preventScroll: true });
    }
    if (data.toggleAlert) {
      const enabled = toggleEventAlert(data.toggleAlert);
      document.querySelectorAll('[data-toggle-alert]').forEach(btn => {
        if (btn.dataset.toggleAlert === data.toggleAlert) {
          btn.setAttribute('aria-pressed', String(enabled));
          btn.textContent = enabled ? '已关注' : '关注';
        }
      });
      showToast(enabled ? '已关注，保持页面打开即可收到开场提醒' : '已取消关注');
    }
  });
  // 完整兼容中文输入法（微信输入法 / 搜狗 / macOS / Windows / 移动端 IME）
  // 绝不重建输入框 DOM，且在拼音组合期间等待 compositionend 再触发结果更新
  const handleSearchUpdate = (target) => {
    const run = target.closest('.level-run');
    if (run) return updateLevelRate(run);
    if (target.id === 'home-search-input') {
      updateHomeSearchPartial();
      return;
    }
    if (target.id === 'loot-search-input') {
      ui.lootQuery = target.value;
      ui.lootLimit = 36;
      updateLootListPartial();
      return;
    }
    if (target.id === 'cmd-input') {
      ui.cmdQuery = target.value;
      renderCmdPalette();
    }
  };

  document.addEventListener('compositionstart', () => {
    isComposing = true;
  });

  document.addEventListener('compositionend', (e) => {
    isComposing = false;
    handleSearchUpdate(e.target);
  });

  document.addEventListener('input', (e) => {
    if (isComposing || e.isComposing) return;
    handleSearchUpdate(e.target);
  });

  document.addEventListener('keydown', (e) => {
    if (isComposing || e.isComposing || document.querySelector('dialog[open]')) return;
    if (e.key === 'Escape' && settingsTrigger) {
      closeSettings(true);
      return;
    }
    if (e.key === 'Enter' && e.target.matches('[data-stock]')) {
      e.target.blur();
      return;
    }
    if (ui.selectedItemId) {
      if (e.key === 'Escape') document.getElementById('close-detail-btn').click();
      return;
    }
    const isInput = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      ui.cmdOpen = !ui.cmdOpen;
      renderCmdPalette();
      return;
    }
    if (e.key === '/' && !isInput && !ui.cmdOpen) {
      e.preventDefault();
      const inlineInput = document.getElementById(`${state.activeTab}-search-input`);
      if (inlineInput?.getClientRects().length) {
        inlineInput.focus();
      } else {
        ui.cmdOpen = true;
        renderCmdPalette();
      }
      return;
    }
    if (e.key === 'Escape') {
      if (ui.cmdOpen) {
        ui.cmdOpen = false;
        renderCmdPalette();
      }
    }
  });
}

applyThemeAndPerf();
document.querySelectorAll('[data-icon]').forEach(el => {
  el.innerHTML = icon(el.dataset.icon);
});
watchSystemTheme();
const homeInput = document.getElementById('home-search-input');
// Keep the native input (including focus and in-progress IME text) while data loads.
if (!ui.homeLayout.hidden.includes('search') && (homeInput.value || document.activeElement === homeInput)) {
  state.activeTab = 'home';
}
if (state.activeTab !== 'home') {
  document.getElementById('home-grid').hidden = true;
  document.getElementById('app-view').innerHTML = '<p role="status">正在加载物资…</p>';
}
loadFullDataset().then(ok => {
  if (!ok) {
    document.getElementById('home-grid').hidden = true;
    document.getElementById('app-view').innerHTML =
      '<p role="alert">物资数据没加载出来，请检查网络后重试。</p><button class="link-btn" id="retry">重新加载</button>';
    document.getElementById('retry').addEventListener('click', () => location.reload());
    return;
  }
  document.getElementById('home-count').textContent = `已收录 ${dataset.items.length} 件`;
  bindEvents();
  renderApp();
  if (state.activeTab === 'home') {
    document.querySelectorAll('#home-grid > :not(#home-hero)').forEach(reveal);
  } else {
    reveal(document.getElementById('app-view'));
  }
  startEventTick();
});
