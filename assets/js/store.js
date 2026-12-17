// 本地状态与全量数据加载（支持国际服底表 + 国服覆盖层 + 工坊进度实时联动）

import {
  MAPS as FALLBACK_MAPS,
  EVENT_SCHEDULES as FALLBACK_EVENTS,
  WORKSHOPS as FALLBACK_WORKSHOPS,
  ITEMS as FALLBACK_ITEMS,
  ARC_ENEMIES as FALLBACK_BOTS,
} from '../../data/game-data.js';

const STORAGE_KEY = 'arc_raiders_hub_state_v2';

// 运行时活跃数据集（默认先用精选兜底，fetch 完成后无缝切换为全量 581+ 条数据）
export const dataset = {
  loaded: false,
  meta: {
    generatedAt: '内置示例',
    upstreamRepo: 'local-fallback',
    stats: {
      items: FALLBACK_ITEMS.length,
      workshops: FALLBACK_WORKSHOPS.length,
      maps: FALLBACK_MAPS.length,
      bots: FALLBACK_BOTS.length,
      cnVerifiedItems: FALLBACK_ITEMS.length,
    },
  },
  items: FALLBACK_ITEMS,
  workshops: FALLBACK_WORKSHOPS,
  maps: FALLBACK_MAPS,
  bots: FALLBACK_BOTS,
  eventSchedules: FALLBACK_EVENTS,
};

export async function loadFullDataset() {
  try {
    const resp = await fetch('./data/generated-data.json', { cache: 'no-cache' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    if (Array.isArray(data.items) && data.items.length > 0) {
      dataset.loaded = true;
      dataset.meta = data.meta || dataset.meta;
      dataset.items = data.items;
      dataset.workshops = data.workshops || FALLBACK_WORKSHOPS;
      dataset.maps = data.maps || FALLBACK_MAPS;
      dataset.bots = data.bots || FALLBACK_BOTS;
      dataset.eventSchedules = data.eventSchedules || FALLBACK_EVENTS;
      // 确保所有工坊都有默认等级
      for (const ws of dataset.workshops) {
        if (!state.workshopLevels[ws.id]) {
          state.workshopLevels[ws.id] = 1;
        }
      }
      return true;
    }
  } catch (err) {
    console.warn('未能加载全量数据 generated-data.json，已使用内置兜底数据:', err);
  }
  return false;
}

const DEFAULT_STATE = {
  theme: 'auto',       // 'auto'（跟随系统） | 'light' | 'dark'
  perfMode: 'high',    // 'high'（质感特效） | 'low'（省电流畅）
  activeTab: 'home',
  workshopLevels: {
    weapon_bench: 1,
    equipment_bench: 1,
    med_station: 1,
    refiner: 1,
    scrappy: 1,
    explosives_bench: 1,
    utility_bench: 1,
  },
  counts: {
    rusted_gear: 1,
    toaster: 2,
    lemon: 0,
    dog_collar: 0,
    bastion_cell: 2,
    wasp_driver: 5,
  },
  alertEvents: [],
};

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_STATE),
      ...parsed,
      workshopLevels: { ...DEFAULT_STATE.workshopLevels, ...(parsed.workshopLevels || {}) },
      counts: { ...DEFAULT_STATE.counts, ...(parsed.counts || {}) },
      alertEvents: Array.isArray(parsed.alertEvents) ? parsed.alertEvents : [],
    };
  } catch {
    return structuredClone(DEFAULT_STATE);
  }
}

export const state = loadState();

export function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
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

export function setWorkshopLevel(workshopId, level) {
  const ws = dataset.workshops.find((w) => w.id === workshopId);
  if (!ws) return;
  const clamped = Math.max(1, Math.min(ws.maxLevel, level));
  state.workshopLevels[workshopId] = clamped;
  saveState();
}

export function adjustItemCount(itemId, delta, maxQty = 99) {
  const cur = state.counts[itemId] || 0;
  state.counts[itemId] = Math.max(0, Math.min(maxQty, cur + delta));
  saveState();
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

/**
 * 核心联动逻辑：
 * 检查物品关联的全部工坊升级需求与任务需求，根据当前工坊等级动态决定留/卖/拆
 */
export function getEffectiveDecision(item) {
  const reqs = Array.isArray(item.allWorkshopReqs) && item.allWorkshopReqs.length
    ? item.allWorkshopReqs
    : item.workshopReq
      ? [item.workshopReq]
      : [];

  if (reqs.length > 0) {
    const pending = reqs.filter((r) => (state.workshopLevels[r.workshopId] || 1) < r.targetLevel);
    if (pending.length > 0) {
      const first = pending[0];
      return {
        action: 'keep',
        satisfied: false,
        reason: `${first.workshopName} Lv.${first.targetLevel} 需 ×${first.qty}`,
      };
    }
    return {
      action: item.fallbackAction || 'sell',
      satisfied: true,
      reason: `工坊需求已达成 · 自动降级`,
    };
  }

  if (Array.isArray(item.questReqs) && item.questReqs.length > 0) {
    return {
      action: 'keep',
      satisfied: false,
      reason: `任务「${item.questReqs[0].questName}」需 ×${item.questReqs[0].qty}`,
    };
  }

  if (item.baseAction === 'keep') {
    return {
      action: 'keep',
      satisfied: false,
      reason: item.category === '蓝图' || item.category === '钥匙 / 门禁' ? `${item.category} · 建议保留` : '高阶核心材料',
    };
  }

  return {
    action: item.baseAction || 'sell',
    satisfied: false,
    reason: null,
  };
}

/**
 * 汇总首页「我的斯佩兰扎缺口」优先展示条目
 */
export function getActiveShortages(limit = 3) {
  const shortages = [];
  const itemMap = new Map(dataset.items.map((i) => [i.id, i]));
  for (const ws of dataset.workshops) {
    const curLv = state.workshopLevels[ws.id] || 1;
    const nextLv = curLv + 1;
    const plan = ws.levels[String(nextLv)] || ws.levels[nextLv];
    if (!plan) continue;
    for (const req of plan.reqs) {
      if (!req.itemId) continue;
      const item = itemMap.get(req.itemId);
      // 优先展示稀有/特色非基础材料，避免首页全是金属零件/塑料零件
      if (item && item.rawType === 'Basic Material') continue;
      const owned = state.counts[req.itemId] || 0;
      shortages.push({
        workshopId: ws.id,
        workshopName: ws.nameZh,
        levelLabel: `Lv.${curLv}→${nextLv}`,
        itemId: req.itemId,
        itemName: item ? item.nameZh : req.name,
        rarity: item ? item.rarity : 'rare',
        owned,
        qty: req.qty,
        done: owned >= req.qty,
      });
      break; // 每个工坊先推 1 个核心稀缺缺口，保持首页清爽
    }
  }
  return shortages.slice(0, limit);
}
