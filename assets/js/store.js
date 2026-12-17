const STORAGE_KEY = 'arc_raiders_hub_state_v2';
const CACHE_KEY = './data/generated-data.json';
// Reuse the exact URL already requested by the HTML preload, including its content version.
const DATA_URL = globalThis.document?.getElementById('game-data')?.getAttribute('href') || CACHE_KEY;
export const dataset = { loaded: false, items: [], workshops: [], maps: [], bots: [], eventSchedules: [] };

const itemsById = new Map();
const sources = new Map();
export const findItem = id => itemsById.get(id);
export const sourcesFor = id => sources.get(id) || [];

function indexDataset(data) {
  if (!data.items?.length || !data.workshops?.length || !data.items[0].recyclesInto) {
    throw new Error('物资数据不完整');
  }
  Object.assign(dataset, data, { loaded: true });
  itemsById.clear();
  sources.clear();
  for (const item of data.items) {
    itemsById.set(item.id, item);
    const materials = new Set([...Object.keys(item.recyclesInto), ...Object.keys(item.salvagesInto)]);
    for (const id of materials) {
      if (!sources.has(id)) sources.set(id, []);
      sources.get(id).push({ item, base: item.recyclesInto[id] || 0, field: item.salvagesInto[id] || 0 });
    }
  }
  for (const ws of data.workshops) {
    const level = state.workshopLevels[ws.id];
    state.workshopLevels[ws.id] = validLevel(ws, level) ? level : 1;
  }
}

export async function loadFullDataset() {
  try {
    const response = await fetch(DATA_URL);
    if (!response.ok) throw new Error('加载失败');
    const data = await response.json();
    indexDataset(data);
    // 只保存校验过的数据，网络中断时继续使用上次加载的版本。
    if (globalThis.caches) {
      caches.open('arcrun-data').then(cache => cache.put(CACHE_KEY, Response.json(data))).catch(() => {});
    }
    return true;
  } catch {
    try {
      const cached = await caches.match(CACHE_KEY, { cacheName: 'arcrun-data' });
      indexDataset(await cached.json());
      dataset.offline = true;
      return true;
    } catch {
      return false;
    }
  }
}

const oldExamples = { rusted_gear: 1, toaster: 2, lemon: 0, dog_collar: 0, bastion_cell: 2, wasp_driver: 5 };

function loadState() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  } catch { /* 浏览器可能禁用了存储 */ }
  const counts = {};
  for (const [id, qty] of Object.entries(saved?.counts || {})) {
    if (Number.isSafeInteger(qty) && qty >= 0) counts[id] = qty;
  }
  return {
    theme: ['light', 'dark'].includes(saved?.theme) ? saved.theme : 'auto',
    perfMode: saved?.perfMode === 'low' ? 'low' : 'high',
    activeTab: ['loot', 'maps', 'workshop', 'arc'].includes(saved?.activeTab) ? saved.activeTab : 'home',
    workshopLevels: { ...saved?.workshopLevels },
    counts,
    reviewExamples: saved?.reviewExamples ?? Object.entries(oldExamples).every(([id, qty]) => counts[id] === qty),
    pinned: saved?.pinned || '',
    alertEvents: Array.isArray(saved?.alertEvents) ? saved.alertEvents : [],
  };
}

export const state = loadState();

export function resolveExamples(remove) {
  if (remove) {
    for (const [id, qty] of Object.entries(oldExamples)) {
      if (state.counts[id] === qty) delete state.counts[id];
    }
  }
  state.reviewExamples = false;
  saveState();
}

export function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    document.getElementById('save-warning')?.removeAttribute('hidden');
  }
}

const systemDarkQuery =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

export function getResolvedTheme() {
  if (state.theme === 'light') return 'light';
  if (state.theme === 'dark') return 'dark';
  return systemDarkQuery && systemDarkQuery.matches ? 'dark' : 'light';
}

export function applyThemeAndPerf() {
  const html = document.documentElement;
  const resolved = getResolvedTheme();

  if (resolved === 'light') {
    html.setAttribute('data-theme', 'light');
    html.style.colorScheme = 'light';
  } else {
    html.removeAttribute('data-theme');
    html.style.colorScheme = 'dark';
  }

  // 同步 iOS Safari / Android Chrome / Windows Edge 状态栏与地址栏主题色
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) {
    metaTheme.setAttribute('content', resolved === 'light' ? '#eef1f5' : '#090b0e');
  }

  if (state.perfMode === 'low') html.setAttribute('data-perf', 'low');
  else html.removeAttribute('data-perf');
}

export function watchSystemTheme(onChange) {
  if (!systemDarkQuery) return;
  const handler = () => {
    if (state.theme === 'auto') {
      applyThemeAndPerf();
      if (typeof onChange === 'function') onChange();
    }
  };
  // 兼容现代浏览器及旧版 iOS Safari / Android WebView
  if (typeof systemDarkQuery.addEventListener === 'function') {
    systemDarkQuery.addEventListener('change', handler);
  } else if (typeof systemDarkQuery.addListener === 'function') {
    systemDarkQuery.addListener(handler);
  }
}

export function cycleTheme() {
  const order = ['auto', 'light', 'dark'];
  const next = order[(order.indexOf(state.theme) + 1) % order.length];
  state.theme = next;
  applyThemeAndPerf();
  saveState();
  return state.theme;
}

export function togglePerfMode() {
  state.perfMode = state.perfMode === 'high' ? 'low' : 'high';
  applyThemeAndPerf();
  saveState();
  return state.perfMode;
}

export function toggleEventAlert(eventId) {
  const idx = state.alertEvents.indexOf(eventId);
  if (idx >= 0) {
    state.alertEvents.splice(idx, 1);
    saveState();
    return false;
  }
  state.alertEvents.push(eventId);
  saveState();
  return true;
}

function validLevel(ws, level) {
  return Number.isInteger(level) && level >= (ws.levels[1] ? 0 : 1) && level <= ws.maxLevel;
}

// 手动校对当前等级时，材料还在不在仓库由玩家自己决定。
export function setWorkshopLevel(id, level) {
  const ws = dataset.workshops.find(w => w.id === id);
  if (!ws || !validLevel(ws, level)) return;
  state.workshopLevels[id] = level;
  if (level === ws.maxLevel && state.pinned === id) state.pinned = '';
  saveState();
}

export function setItemCount(id, qty) {
  if (!findItem(id) || !Number.isSafeInteger(qty) || qty < 0) return;
  state.counts[id] = qty;
  saveState();
}

export function finishUpgrade(id) {
  const level = state.workshopLevels[id] + 1;
  const ws = dataset.workshops.find(w => w.id === id);
  const reqs = ws?.levels[level]?.reqs;
  if (!reqs?.length || reqs.some(r => (state.counts[r.itemId] || 0) < r.qty)) return false;
  for (const r of reqs) state.counts[r.itemId] -= r.qty;
  setWorkshopLevel(id, level);
  return true;
}

export function getPlan() {
  const materials = new Map();
  const benches = dataset.workshops.map(ws => {
    const level = state.workshopLevels[ws.id];
    return { ws, level, reqs: ws.levels[level + 1]?.reqs || [] };
  });
  for (const { ws, level, reqs } of benches) {
    for (const r of reqs) {
      const id = r.itemId;
      if (!materials.has(id)) {
        materials.set(id, { item: findItem(id), qty: 0, owned: state.counts[id] || 0, uses: [] });
      }
      const row = materials.get(id);
      row.qty += r.qty;
      row.uses.push({ ws, target: level + 1, qty: r.qty });
    }
  }
  const list = [...materials.values()].map(row => ({
    ...row,
    missing: Math.max(0, row.qty - row.owned),
    pinned: row.uses.some(u => u.ws.id === state.pinned),
  })).sort((a, b) => Number(b.pinned) - Number(a.pinned));
  return { benches, materials, list, missing: list.filter(row => row.missing > 0) };
}

export function getEffectiveDecision(item) {
  const pending = item.allWorkshopReqs.filter(r => state.workshopLevels[r.workshopId] < r.targetLevel);
  const needed = pending.reduce((sum, r) => sum + r.qty, 0);
  const quest = item.questReqs[0];
  const owned = state.counts[item.id] || 0;
  let reason;
  if (needed) {
    const who = pending.length > 1 ? '工坊共' : pending[0].workshopName;
    reason = `${who}需 ${needed} 件${quest ? '，任务也要用' : ''}`;
  } else if (quest) {
    reason = `任务「${quest.questName}」要用 ${quest.qty} 件`;
  } else if (item.questItem) {
    reason = '任务物品，交完任务再处理';
  } else if (item.rawType === 'Blueprint') {
    reason = '先确认有没有学过这张蓝图';
  } else if (item.rawType === 'Key') {
    reason = '留着开门或开箱';
  } else if (item.baseAction === 'keep' && !item.allWorkshopReqs.length) {
    reason = item.id === 'assorted_seeds' ? '找塞莱斯特换物资' : item.tip || '制作材料';
  }
  const action = reason ? 'keep' : item.fallbackAction;
  return { action, reason, needed, owned, pending, missing: Math.max(0, needed - owned) };
}
