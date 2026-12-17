import { RARITY_META, ACTION_META } from '../../data/game-data.js';

import {
  dataset,
  loadFullDataset,
  state,
  saveState,
  applyThemeAndPerf,
  watchSystemTheme,
  cycleTheme,
  getResolvedTheme,
  togglePerfMode,
  setWorkshopLevel,
  adjustItemCount,
  toggleEventAlert,
  getEffectiveDecision,
  getActiveShortages,
} from './store.js';

// === 视图内局部筛选与分页状态 ===
const ui = {
  homeQuery: '',
  homeTag: '',
  lootQuery: '',
  lootAction: 'all',
  lootRarity: 'all',
  lootSort: 'price-desc', // 'price-desc' | 'per-kg' | 'keep-first'
  lootLimit: 36,
  cmdOpen: false,
  cmdQuery: '',
  selectedItemId: null,
};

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

function getEventCountdown(evt) {
  const nowSec = Math.floor(Date.now() / 1000);
  const cycleSec = evt.cycleMinutes * 60;
  const elapsed = (nowSec + evt.offsetMinutes * 60) % cycleSec;
  const remaining = cycleSec - elapsed;
  const mm = String(Math.floor(remaining / 60)).padStart(2, '0');
  const ss = String(remaining % 60).padStart(2, '0');
  const pct = Math.max(4, Math.min(100, Math.round((remaining / cycleSec) * 100)));
  return { text: `${mm}:${ss}`, pct };
}

function filterItems(query, actionFilter = 'all', rarityFilter = 'all', sortMode = 'price-desc') {
  const q = query.trim().toLowerCase();
  let list = dataset.items.filter((item) => {
    const decision = getEffectiveDecision(item);
    if (actionFilter !== 'all' && decision.action !== actionFilter) return false;
    if (rarityFilter !== 'all' && item.rarity !== rarityFilter) return false;
    if (!q) return true;
    const hay = `${item.nameZh} ${item.nameEn} ${item.pinyin || ''} ${item.category} ${item.tip || ''}`.toLowerCase();
    return hay.includes(q);
  });

  if (sortMode === 'price-desc') {
    list = [...list].sort((a, b) => (b.price || 0) - (a.price || 0));
  } else if (sortMode === 'per-kg') {
    list = [...list].sort((a, b) => (b.valuePerKg || 0) - (a.valuePerKg || 0));
  } else if (sortMode === 'keep-first') {
    const order = { keep: 0, salvage: 1, sell: 2 };
    list = [...list].sort((a, b) => {
      const da = order[getEffectiveDecision(a).action];
      const db = order[getEffectiveDecision(b).action];
      return da !== db ? da - db : (b.price || 0) - (a.price || 0);
    });
  }
  return list;
}

document.addEventListener('error', (event) => {
  const icon = event.target;
  if (icon instanceof HTMLImageElement && icon.classList.contains('item-icon-img')) {
    icon.replaceWith(document.createTextNode(icon.dataset.fallback || '?'));
  }
}, true);

function renderItemIcon(item, sizeStyle = '') {
  const fallbackChar = escapeHtml((item.nameZh || '?').slice(0, 1));
  if (typeof item.image === 'string' && /^https:\/\/cdn\.arctracker\.io\//.test(item.image)) {
    return `
      <div class="item-icon-slot" style="${sizeStyle}" aria-hidden="true">
        <img
          class="item-icon-img"
          src="${escapeHtml(item.image)}"
          alt=""
          referrerpolicy="no-referrer"
          loading="lazy"
          decoding="async"
          data-fallback="${fallbackChar}"
        />
      </div>
    `;
  }
  return `<div class="item-icon-slot" style="${sizeStyle}" aria-hidden="true">${fallbackChar}</div>`;
}

function renderItemRow(item) {
  const decision = getEffectiveDecision(item);
  const actMeta = ACTION_META[decision.action] || ACTION_META.sell;
  const badgeClass = `badge-${decision.action}`;
  const subText = decision.reason ? decision.reason : item.category;
  const priceLabel =
    ui.lootSort === 'per-kg' && item.valuePerKg > 0
      ? `${item.valuePerKg.toLocaleString('zh-CN')} 币/kg`
      : formatPrice(item.price);

  return `
    <button type="button" class="item-row liquid-press rarity-${item.rarity}" data-open-item="${escapeHtml(item.id)}">
      <div class="item-left">
        ${renderItemIcon(item)}
        <div class="item-name-group">
          <div class="item-name">${escapeHtml(item.nameZh)}</div>
          <div class="item-sub">${escapeHtml(subText)}</div>
        </div>
      </div>
      <div class="item-right">
        <span class="badge-glass ${badgeClass}">${decision.satisfied ? '已满 · ' : ''}${actMeta.short}</span>
        <span class="item-price num-tabular">${priceLabel}</span>
      </div>
    </button>
  `;
}

function renderInfoTip(text, alignClass = '') {
  return `
    <span class="info-tip">
      <button type="button" class="info-tip-btn" aria-label="查看说明">?</button>
      <span class="info-tip-pop ${alignClass}" role="tooltip">${escapeHtml(text)}</span>
    </span>
  `;
}

function renderFooterBar() {
  const stats = dataset.meta.stats || {};
  return `
    <footer class="footer-status glass-l1" aria-label="数据源状态">
      <div>
        <strong style="color:var(--text-primary);letter-spacing:0.02em;">ARCRUN.NET</strong> ·
        <strong style="color:var(--text-primary);">${stats.items || dataset.items.length}</strong> 物资 ·
        <strong style="color:var(--text-primary);">${stats.workshops || dataset.workshops.length}</strong> 工坊 ·
        <strong style="color:var(--text-primary);">${stats.maps || dataset.maps.length}</strong> 地图 ·
        <strong style="color:var(--text-primary);">${stats.bots || dataset.bots.length}</strong> ARC
      </div>
      <div style="display:inline-flex;align-items:center;gap:6px;">
        <span>数据同步：${escapeHtml(dataset.meta.generatedAt || '')}</span>
        ${renderInfoTip('基于国际服开源底表（RaidTheory/arcraiders-data）自动同步，并优先叠加国服覆盖层（cn-overrides.json）。', 'align-right align-top')}
      </div>
    </footer>
  `;
}

function renderHomeInstantResultsHtml() {
  if (!ui.homeQuery.trim()) return '';
  const instantList = filterItems(ui.homeQuery, 'all', 'all', 'keep-first').slice(0, 6);
  return `
    <div class="instant-results">
      ${
        instantList.length
          ? instantList.map(renderItemRow).join('')
          : `<div class="detail-box" style="color:var(--text-tertiary);font-size:13.5px;">未匹配到「${escapeHtml(ui.homeQuery)}」</div>`
      }
    </div>
  `;
}

function updateHomeSearchPartial() {
  const resultsWrap = document.getElementById('home-instant-results');
  if (resultsWrap) {
    resultsWrap.innerHTML = renderHomeInstantResultsHtml();
  }
  const clearBtn = document.getElementById('clear-home-search');
  const kbdHint = document.getElementById('home-search-kbd');
  const hasVal = Boolean(ui.homeQuery);
  if (clearBtn) clearBtn.style.display = hasVal ? 'inline-flex' : 'none';
  if (kbdHint) kbdHint.style.display = hasVal ? 'none' : 'inline-flex';
}

function updateLootListPartial() {
  const allMatched = filterItems(ui.lootQuery, ui.lootAction, ui.lootRarity, ui.lootSort);
  const visibleList = allMatched.slice(0, ui.lootLimit);
  const hasMore = allMatched.length > visibleList.length;

  const metaEl = document.getElementById('loot-count-meta');
  if (metaEl) {
    metaEl.innerHTML = `共匹配 <strong>${allMatched.length}</strong> 项（当前展示 ${visibleList.length} 项）· 自动结合工坊进度与拆解收益计算决策`;
  }
  const gridEl = document.getElementById('loot-grid-container');
  if (gridEl) {
    gridEl.innerHTML = visibleList.length
      ? visibleList.map(renderItemRow).join('')
      : `<div class="bento-card glass-l1" style="grid-column:1/-1;color:var(--text-tertiary);">当前筛选条件下暂无物品，可尝试切换筛选标签。</div>`;
  }
  const moreEl = document.getElementById('loot-load-more-wrap');
  if (moreEl) {
    moreEl.innerHTML = hasMore
      ? `<button type="button" class="load-more-btn glass-l2 specular-border liquid-press" id="load-more-loot">加载更多物资（剩余 ${allMatched.length - visibleList.length} 项）</button>`
      : '';
  }
  const clearBtn = document.getElementById('clear-loot-search');
  const kbdHint = document.getElementById('loot-search-kbd');
  const hasVal = Boolean(ui.lootQuery);
  if (clearBtn) clearBtn.style.display = hasVal ? 'inline-flex' : 'none';
  if (kbdHint) kbdHint.style.display = hasVal ? 'none' : 'inline-flex';
}

// === 视图 1：首页 Bento Grid（极简文字 + 悬停展开说明） ===
function renderHomeView() {
  let featuredItems = dataset.items.filter((i) => {
    if (ui.homeTag === 'keep') return getEffectiveDecision(i).action === 'keep';
    if (ui.homeTag === 'fruit') return i.rawType === 'Nature' || i.category === '自然采集' || i.category === 'Scrappy 水果';
    if (ui.homeTag === 'sell') return getEffectiveDecision(i).action === 'sell';
    if (ui.homeTag === 'salvage') return getEffectiveDecision(i).action === 'salvage';
    return i.featured;
  });
  if (featuredItems.length === 0) {
    featuredItems = dataset.items.slice(0, 4);
  }
  featuredItems = featuredItems.slice(0, 4);

  const shortages = getActiveShortages(3);

  return `
    <section class="bento-grid" aria-label="实时看板">
      <!-- Row 0: 全局极速查物 Command Bar（内容层统一使用沉稳 L1，L3 专供导航/浮层） -->
      <div class="bento-card glass-l1 col-12 hero-search-card">
        <div class="card-head">
          <div class="card-title-wrap">
            <h1 class="card-title" style="font-size:19px;">物资速查 · 留 / 卖 / 拆</h1>
            ${renderInfoTip(`已收录 ${dataset.items.length} 项全量物资，支持中文或英文模糊检索；按 / 键可随时聚焦搜索框。`)}
          </div>
          <span class="card-subtitle num-tabular">${dataset.items.length} 项</span>
        </div>

        <div class="search-input-shell">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--text-tertiary);flex-shrink:0;">
            <circle cx="11" cy="11" r="7"></circle>
            <path d="m20 20-3.5-3.5"></path>
          </svg>
          <input
            id="home-search-input"
            class="search-input"
            type="search"
            placeholder="搜物品名（烤面包机 / 生锈齿轮 / guitar）..."
            value="${escapeHtml(ui.homeQuery)}"
            autocomplete="off"
          />
          <button type="button" class="link-btn" id="clear-home-search" style="display:${ui.homeQuery ? 'inline-flex' : 'none'};">清空</button>
          <span class="kbd-hint" id="home-search-kbd" style="display:${ui.homeQuery ? 'none' : 'inline-flex'};">/</span>
        </div>

        <div class="chips-row" role="group" aria-label="热门快捷标签">
          <button type="button" class="chip-btn liquid-press ${ui.homeTag === '' ? 'is-active' : ''}" data-home-tag="">避坑精选</button>
          <button type="button" class="chip-btn liquid-press ${ui.homeTag === 'keep' ? 'is-active' : ''}" data-home-tag="keep">升级必留</button>
          <button type="button" class="chip-btn liquid-press ${ui.homeTag === 'fruit' ? 'is-active' : ''}" data-home-tag="fruit">Scrappy 水果</button>
          <button type="button" class="chip-btn liquid-press ${ui.homeTag === 'sell' ? 'is-active' : ''}" data-home-tag="sell">高价直卖</button>
          <button type="button" class="chip-btn liquid-press ${ui.homeTag === 'salvage' ? 'is-active' : ''}" data-home-tag="salvage">基地拆更赚</button>
        </div>

        <div id="home-instant-results">${renderHomeInstantResultsHtml()}</div>
      </div>

      <!-- Row 1 (12 cols): 实时地图事件 4 列横向舒展排布 -->
      <div class="bento-card glass-l1 col-12">
        <div class="card-head">
          <div class="card-title-wrap">
            <h2 class="card-title">实时地图事件</h2>
            ${renderInfoTip('按小时全服轮换，自动倒计时；国服上线后支持按国服服务器时间单独校准。')}
          </div>
          <button type="button" class="link-btn liquid-press" data-goto-tab="maps">全部地图</button>
        </div>
        <div class="event-grid">
          ${dataset.eventSchedules
            .map((evt) => {
              const cd = getEventCountdown(evt);
              const alerted = state.alertEvents.includes(evt.id);
              return `
                <div class="event-tile">
                  <div class="event-top">
                    <div>
                      <span class="event-map-badge">${escapeHtml(evt.mapName)}</span>
                      <div class="event-name">${escapeHtml(evt.nameZh)}</div>
                    </div>
                    <div style="text-align:right;">
                      <div class="event-timer num-tabular" data-evt-timer="${evt.id}">${cd.text}</div>
                      <button type="button" class="link-btn liquid-press" style="margin-top:6px;font-size:11.5px;padding:3px 9px;" data-toggle-alert="${evt.id}">
                        ${alerted ? '🔔 已订阅' : '🔕 提醒'}
                      </button>
                    </div>
                  </div>
                  <div class="event-progress-track">
                    <div class="event-progress-fill" data-evt-bar="${evt.id}" style="width:${cd.pct}%"></div>
                  </div>
                  <div class="event-meta-row">
                    <span style="color:var(--accent-secondary);font-weight:500;">${escapeHtml(evt.tag)}</span>
                    <span>下轮：${escapeHtml(evt.nextEvent)}</span>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>

      <!-- Row 2 Left (6 cols) + Right (6 cols): 同构双列表并排（避坑精选 + 我的工坊缺口） -->
      <div class="bento-card glass-l1 col-6">
        <div class="card-head">
          <div class="card-title-wrap">
            <h2 class="card-title">避坑精选</h2>
            ${renderInfoTip('最容易被误卖的工坊刚需与高价饰品，点击任意条目查看直卖价与基地拆解收益对比。')}
          </div>
          <button type="button" class="link-btn liquid-press" data-goto-tab="loot">全部 ${dataset.items.length} 项</button>
        </div>
        <div class="item-list">
          ${featuredItems.map(renderItemRow).join('')}
        </div>
      </div>

      <div class="bento-card glass-l1 col-6">
        <div class="card-head">
          <div class="card-title-wrap">
            <h2 class="card-title">我的工坊缺口</h2>
            ${renderInfoTip('记录工坊等级与材料持有量后，系统会自动将已满足升级的材料从「必留」降级为「可卖 / 可拆」。')}
          </div>
          <button type="button" class="link-btn liquid-press" data-goto-tab="workshop">管理工坊</button>
        </div>
        <div class="item-list">
          ${
            shortages.length
              ? shortages
                  .map(
                    (s) => `
                  <div class="tracker-row">
                    <button type="button" style="text-align:left;min-width:0;flex:1;" data-open-item="${escapeHtml(s.itemId)}">
                      <div style="font-size:14.5px;font-weight:600;${s.done ? 'text-decoration:line-through;opacity:0.6;' : ''}">
                        ${escapeHtml(s.itemName)}
                      </div>
                      <div style="font-size:12px;color:var(--text-tertiary);margin-top:4px;">
                        ${escapeHtml(s.workshopName)} · ${escapeHtml(s.levelLabel)}
                      </div>
                    </button>
                    <div class="stepper">
                      <button type="button" class="step-btn liquid-press" data-step-item="${escapeHtml(s.itemId)}" data-step-delta="-1" data-step-max="${s.qty}" aria-label="减少数量">−</button>
                      <span class="num-tabular" style="min-width:46px;text-align:center;font-size:13.5px;font-weight:650;color:${s.done ? 'var(--rarity-uncommon)' : 'var(--text-primary)'};">
                        ${s.owned}/${s.qty}
                      </span>
                      <button type="button" class="step-btn liquid-press" data-step-item="${escapeHtml(s.itemId)}" data-step-delta="1" data-step-max="${s.qty}" aria-label="增加数量">+</button>
                    </div>
                  </div>
                `,
                  )
                  .join('')
              : `<div class="detail-box" style="font-size:13.5px;color:var(--rarity-uncommon);">🎉 所有工坊已满级</div>`
          }
        </div>
        <div class="golden-rule-banner" style="margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;">
          <span>💡 基地拆解收益 &gt; 局内拆解</span>
          ${renderInfoTip('切勿在局内（Field Salvage）拆解高价值废品，带回斯佩兰扎基地拆解（Base Recycle）产出更全、收益更高。', 'align-right align-top')}
        </div>
      </div>

      <!-- Row 3 (12 cols): 6 张战术地图 3×2 舒展等宽矩阵 -->
      <div class="bento-card glass-l1 col-12">
        <div class="card-head">
          <div class="card-title-wrap">
            <h2 class="card-title">战术地图</h2>
            ${renderInfoTip('点击进入完整地图页，查看解锁局数、40 分钟延长事件与核心资源点。')}
          </div>
          <button type="button" class="link-btn liquid-press" data-goto-tab="maps">完整地图</button>
        </div>
        <div class="quick-maps-grid">
          ${dataset.maps
            .slice(0, 6)
            .map((m) => {
              const activeEvt = dataset.eventSchedules.find((e) => e.mapId === m.id);
              return `
                <button type="button" class="quick-map-tile liquid-press" data-goto-tab="maps">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <span style="font-size:15px;font-weight:650;">${escapeHtml(m.nameZh)}</span>
                    <span style="width:9px;height:9px;border-radius:9999px;background:${m.accent || '#4CC3D9'};box-shadow:0 0 8px ${m.accent || '#4CC3D9'};"></span>
                  </div>
                  <div style="font-size:12px;color:var(--text-tertiary);">
                    ${m.unlockRuns === 0 ? '初始开放' : `${m.unlockRuns} 局解锁`} · ${escapeHtml(m.duration || '30 分钟')}
                  </div>
                  <div style="font-size:12.5px;color:${activeEvt ? 'var(--accent-primary)' : 'var(--text-secondary)'};margin-top:2px;">
                    ${activeEvt ? `🔥 ${escapeHtml(activeEvt.nameZh)}` : escapeHtml(m.difficulty || '标准区域')}
                  </div>
                </button>
              `;
            })
            .join('')}
        </div>
      </div>

      <!-- Row 3 (12 cols): ARC 弱点三色速查（悬停看详细部位与武器建议） -->
      <div class="bento-card glass-l1 col-12">
        <div class="card-head">
          <div class="card-title-wrap">
            <h2 class="card-title">ARC 护甲三色法则</h2>
            ${renderInfoTip('悬停或点击下方任意色块查看详细打击建议与常见弱点部位。')}
          </div>
          <button type="button" class="link-btn liquid-press" data-goto-tab="arc">${dataset.bots.length} 种 ARC 图鉴</button>
        </div>
        <div class="armor-rule-grid">
          <div class="armor-pill" tabindex="0">
            <div class="armor-pill-left">
              <span class="swatch" style="background:#facc15;"></span>
              <strong>亮黄 · 直接弱点</strong>
            </div>
            <span style="font-size:12px;color:var(--text-tertiary);">优先集火</span>
            <span class="info-tip-pop align-top" role="tooltip">暴露的亮黄色部件与红核为直接弱点，例如堡垒背部燃料罐、关节与女王核心，造成高额暴击伤害。</span>
          </div>
          <div class="armor-pill" tabindex="0">
            <div class="armor-pill-left">
              <span class="swatch" style="background:#e2e8f0;"></span>
              <strong>哑光白 · 轻甲可打</strong>
            </div>
            <span style="font-size:12px;color:var(--text-tertiary);">常规枪械</span>
            <span class="info-tip-pop align-top" role="tooltip">轻型外甲，常规突击步枪与冲锋枪均可有效输出（如黄蜂推进旋翼、告密者本体）。</span>
          </div>
          <div class="armor-pill" tabindex="0">
            <div class="armor-pill-left">
              <span class="swatch" style="background:#475569;"></span>
              <strong>亮深灰 · 重甲弹跳</strong>
            </div>
            <span style="font-size:12px;color:var(--text-tertiary);">穿甲 / 爆破</span>
            <span class="info-tip-pop align-top" role="tooltip">重型装甲会令普通子弹发生弹跳与大幅减伤，需切换穿甲弹、重武器或手雷先破甲。</span>
          </div>
        </div>
      </div>
    </section>
    ${renderFooterBar()}
  `;
}

// === 视图 2：全量物资速查（Loot Index） ===
function renderLootView() {
  const allMatched = filterItems(ui.lootQuery, ui.lootAction, ui.lootRarity, ui.lootSort);
  const visibleList = allMatched.slice(0, ui.lootLimit);
  const hasMore = allMatched.length > visibleList.length;

  return `
    <section aria-label="物资速查库">
      <div class="view-header">
        <div>
          <h1 class="view-title">全量物资「留 / 卖 / 拆」速查库</h1>
          <div id="loot-count-meta" class="card-subtitle" style="margin-top:6px;">
            共匹配 <strong>${allMatched.length}</strong> 项（当前展示 ${visibleList.length} 项）· 自动结合工坊进度与拆解收益计算决策
          </div>
        </div>
      </div>

      <div class="bento-card glass-l1" style="margin-bottom:20px;">
        <div class="search-input-shell">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--text-tertiary);">
            <circle cx="11" cy="11" r="7"></circle>
            <path d="m20 20-3.5-3.5"></path>
          </svg>
          <input id="loot-search-input" class="search-input" type="search" placeholder="在 ${dataset.items.length} 项全量物资中搜索中英文名、分类或用途..." value="${escapeHtml(ui.lootQuery)}" />
          <button type="button" class="link-btn" id="clear-loot-search" style="display:${ui.lootQuery ? 'inline-flex' : 'none'};">清空</button>
          <span class="kbd-hint" id="loot-search-kbd" style="display:${ui.lootQuery ? 'none' : 'inline-flex'};">/</span>
        </div>

        <div class="chips-row">
          <button type="button" class="chip-btn liquid-press ${ui.lootAction === 'all' ? 'is-active' : ''}" data-loot-action="all">全部决策</button>
          <button type="button" class="chip-btn liquid-press ${ui.lootAction === 'keep' ? 'is-active' : ''}" data-loot-action="keep">🔴 升级/任务必留</button>
          <button type="button" class="chip-btn liquid-press ${ui.lootAction === 'salvage' ? 'is-active' : ''}" data-loot-action="salvage">🩵 回基地拆更赚</button>
          <button type="button" class="chip-btn liquid-press ${ui.lootAction === 'sell' ? 'is-active' : ''}" data-loot-action="sell">🟡 直接卖钱</button>
          <span style="width:1px;height:18px;background:var(--border-subtle);margin:0 4px;"></span>
          <button type="button" class="chip-btn liquid-press ${ui.lootSort === 'price-desc' ? 'is-active' : ''}" data-loot-sort="price-desc">按售价排序</button>
          <button type="button" class="chip-btn liquid-press ${ui.lootSort === 'per-kg' ? 'is-active' : ''}" data-loot-sort="per-kg">按单公斤价值 (币/kg)</button>
          <button type="button" class="chip-btn liquid-press ${ui.lootSort === 'keep-first' ? 'is-active' : ''}" data-loot-sort="keep-first">必留优先</button>
        </div>

        <div class="chips-row">
          ${['all', 'legendary', 'epic', 'rare', 'uncommon', 'common']
            .map(
              (r) => `
              <button type="button" class="chip-btn liquid-press ${ui.lootRarity === r ? 'is-active' : ''}" data-loot-rarity="${r}">
                ${r === 'all' ? '全部稀有度' : RARITY_META[r].label}
              </button>
            `,
            )
            .join('')}
        </div>
      </div>

      <div id="loot-grid-container" class="cards-grid-2">
        ${
          visibleList.length
            ? visibleList.map(renderItemRow).join('')
            : `<div class="bento-card glass-l1" style="grid-column:1/-1;color:var(--text-tertiary);">当前筛选条件下暂无物品，可尝试切换筛选标签。</div>`
        }
      </div>

      <div id="loot-load-more-wrap" class="load-more-wrap">
        ${
          hasMore
            ? `<button type="button" class="load-more-btn glass-l2 specular-border liquid-press" id="load-more-loot">
                加载更多物资（剩余 ${allMatched.length - visibleList.length} 项）
              </button>`
            : ''
        }
      </div>
    </section>
    ${renderFooterBar()}
  `;
}

// === 视图 3：战术地图（Tactical Maps） ===
function renderMapsView() {
  return `
    <section aria-label="战术地图">
      <div class="view-header">
        <div>
          <h1 class="view-title">地表战术地图与关键点位</h1>
          <div class="card-subtitle" style="margin-top:6px;">真实解锁局数、常规/延长时长、活跃事件与高价值物资区域指引</div>
        </div>
      </div>

      <div class="cards-grid-2">
        ${dataset.maps
          .map((m) => {
            const activeEvt = dataset.eventSchedules.find((e) => e.mapId === m.id);
            const cd = activeEvt ? getEventCountdown(activeEvt) : null;
            return `
              <article class="bento-card glass-l1">
                <div class="card-head">
                  <div class="card-title-wrap">
                    <div style="display:flex;align-items:center;gap:8px;">
                      <span style="width:10px;height:10px;border-radius:9999px;background:${m.accent || '#4CC3D9'};box-shadow:0 0 10px ${m.accent || '#4CC3D9'};"></span>
                      <h2 class="card-title">${escapeHtml(m.nameZh)}</h2>
                    </div>
                    <span class="card-subtitle">${escapeHtml(m.nameEn)}</span>
                  </div>
                  <span class="badge-glass" style="background:var(--glass-control-bg);border-color:var(--border-subtle);color:var(--text-secondary);">
                    ${escapeHtml(m.difficulty || '标准')}
                  </span>
                </div>

                <div style="display:flex;gap:16px;font-size:13px;color:var(--text-secondary);">
                  <span>解锁：<strong>${m.unlockRuns === 0 ? '初始开放' : `完成 ${m.unlockRuns} 局`}</strong></span>
                  <span>时长：<strong>${escapeHtml(m.duration || '30 分钟')}</strong></span>
                </div>

                ${
                  activeEvt
                    ? `<div class="detail-box" style="border-color:var(--accent-primary-border);background:var(--accent-primary-bg);">
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                          <strong style="color:var(--accent-primary);font-size:13.5px;">🔥 活跃事件：${escapeHtml(activeEvt.nameZh)}</strong>
                          <span class="num-tabular" style="font-weight:700;color:var(--accent-primary);" data-evt-timer="${activeEvt.id}">${cd.text}</span>
                        </div>
                        <div style="font-size:12.5px;color:var(--text-secondary);margin-top:6px;line-height:1.5;">${escapeHtml(activeEvt.desc)}</div>
                      </div>`
                    : ''
                }

                <p style="margin:0;font-size:13.5px;line-height:1.6;color:var(--text-secondary);">${escapeHtml(m.summary)}</p>

                <div class="detail-box">
                  <div class="detail-label">高价值搜刮 / 撤离核心点位</div>
                  <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;">
                    ${(m.keySpots || []).map((spot) => `<span class="chip-btn" style="height:28px;font-size:12px;cursor:default;">📍 ${escapeHtml(spot)}</span>`).join('')}
                  </div>
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    </section>
    ${renderFooterBar()}
  `;
}

// === 视图 4：基地工坊（Speranza Workshop） ===
function renderWorkshopView() {
  return `
    <section aria-label="斯佩兰扎基地工坊">
      <div class="view-header">
        <div>
          <h1 class="view-title">斯佩兰扎基地工坊 & Scrappy 追踪（共 ${dataset.workshops.length} 座）</h1>
          <div class="card-subtitle" style="margin-top:6px;">更新当前等级后，系统会自动更新全量 581 项物资中的「必留」推荐结论</div>
        </div>
      </div>

      <div class="cards-grid-2">
        ${dataset.workshops
          .map((ws) => {
            const curLv = state.workshopLevels[ws.id] || 1;
            const nextLv = curLv + 1;
            const nextPlan = ws.levels[String(nextLv)] || ws.levels[nextLv];
            return `
              <article class="bento-card glass-l1">
                <div class="card-head">
                  <div class="card-title-wrap">
                    <h2 class="card-title">${escapeHtml(ws.nameZh)}</h2>
                    <div class="card-subtitle">${escapeHtml(ws.nameEn)}</div>
                  </div>
                  <div class="stepper">
                    <button type="button" class="step-btn liquid-press" data-ws-id="${escapeHtml(ws.id)}" data-ws-level="${curLv - 1}" ${curLv <= 1 ? 'disabled style="opacity:0.4;"' : ''}>−</button>
                    <span class="num-tabular" style="min-width:58px;text-align:center;font-weight:700;color:var(--accent-primary);">Lv.${curLv}/${ws.maxLevel}</span>
                    <button type="button" class="step-btn liquid-press" data-ws-id="${escapeHtml(ws.id)}" data-ws-level="${curLv + 1}" ${curLv >= ws.maxLevel ? 'disabled style="opacity:0.4;"' : ''}>+</button>
                  </div>
                </div>

                ${
                  nextPlan
                    ? `<div class="detail-box">
                        <div class="detail-label">下一级升级所需材料（${escapeHtml(nextPlan.title)}）</div>
                        <div class="item-list" style="margin-top:10px;">
                          ${nextPlan.reqs
                            .map((r) => {
                              const owned = state.counts[r.itemId] || 0;
                              return `
                                <div style="display:flex;align-items:center;justify-content:space-between;font-size:13.5px;">
                                  <button type="button" style="text-align:left;color:var(--accent-secondary);font-weight:500;" data-open-item="${escapeHtml(r.itemId)}">${escapeHtml(r.name)} ↗</button>
                                  <div class="stepper">
                                    <button type="button" class="step-btn liquid-press" data-step-item="${escapeHtml(r.itemId)}" data-step-delta="-1" data-step-max="${r.qty}">−</button>
                                    <span class="num-tabular" style="min-width:44px;text-align:center;font-size:13px;">${owned}/${r.qty}</span>
                                    <button type="button" class="step-btn liquid-press" data-step-item="${escapeHtml(r.itemId)}" data-step-delta="1" data-step-max="${r.qty}">+</button>
                                  </div>
                                </div>
                              `;
                            })
                            .join('')}
                        </div>
                      </div>`
                    : `<div class="golden-rule-banner">✅ 该工坊已升至满级！其专属材料已在「物资速查」中自动降级。</div>`
                }
              </article>
            `;
          })
          .join('')}
      </div>
    </section>
    ${renderFooterBar()}
  `;
}

// === 视图 5：ARC 机械军团图鉴 ===
function renderArcView() {
  return `
    <section aria-label="ARC 机械敌人图鉴">
      <div class="view-header">
        <div>
          <h1 class="view-title">ARC 机械军团弱点与打法图鉴（共 ${dataset.bots.length} 种）</h1>
          <div class="card-subtitle" style="margin-top:6px;">掌握「亮黄弱点 / 哑光白轻甲 / 亮深灰重甲」三色法则，避免无效弹跳减伤</div>
        </div>
      </div>

      <div class="cards-grid-3">
        ${dataset.bots
          .map((e) => {
            const badgeClass =
              e.threatLevel === 'boss'
                ? 'badge-keep'
                : e.threatLevel === 'high'
                  ? 'badge-sell'
                  : 'badge-salvage';
            return `
              <article class="bento-card glass-l1">
                <div class="card-head">
                  <div class="card-title-wrap">
                    <h2 class="card-title">${escapeHtml(e.nameZh)}</h2>
                    <div class="card-subtitle">${escapeHtml(e.nameEn)}${e.destroyXp ? ` · 击毁 +${e.destroyXp} XP` : ''}</div>
                  </div>
                  <span class="badge-glass ${badgeClass}">${escapeHtml(e.threat)}</span>
                </div>

                <div class="detail-box">
                  <div class="detail-label">核心弱点部位</div>
                  <div style="font-size:13px;font-weight:600;color:var(--accent-primary);line-height:1.45;">${escapeHtml(e.weakpoint)}</div>
                </div>

                <p style="margin:0;font-size:13px;line-height:1.6;color:var(--text-secondary);">${escapeHtml(e.tactic)}</p>

                <div style="font-size:12.5px;color:var(--text-tertiary);line-height:1.5;">
                  关键掉落：${(e.drops || []).map((d) => `<span style="color:var(--text-primary);">${escapeHtml(d)}</span>`).join('、') || '基础元件'}
                </div>
              </article>
            `;
          })
          .join('')}
      </div>
    </section>
    ${renderFooterBar()}
  `;
}

// === 物品详情抽屉（PC 右侧滑出 / 移动端 Bottom Sheet，带卖 vs 拆直观对比） ===
function renderDetailDrawer() {
  const backdrop = document.getElementById('detail-drawer-backdrop');
  const content = document.getElementById('detail-drawer-content');
  if (!ui.selectedItemId) {
    backdrop.classList.remove('is-open');
    return;
  }
  const item = dataset.items.find((i) => i.id === ui.selectedItemId);
  if (!item) {
    backdrop.classList.remove('is-open');
    return;
  }
  const decision = getEffectiveDecision(item);
  const actMeta = ACTION_META[decision.action] || ACTION_META.sell;
  const rarityMeta = RARITY_META[item.rarity] || RARITY_META.common;
  const recycleDiff = (item.recycleValue || 0) - (item.price || 0);

  content.innerHTML = `
    <div class="sheet-handle" aria-hidden="true"></div>
    <div class="card-head">
      <div class="item-left rarity-${item.rarity}">
        ${renderItemIcon(item, 'width:52px;height:52px;font-size:18px;')}
        <div>
          <h2 class="card-title" style="font-size:18px;">${escapeHtml(item.nameZh)}</h2>
          <div class="card-subtitle">${escapeHtml(item.nameEn)} · ${rarityMeta.label} · ${escapeHtml(item.category)}</div>
        </div>
      </div>
      <button type="button" class="icon-pill-btn liquid-press" id="close-detail-btn" aria-label="关闭">✕</button>
    </div>

    <div style="display:flex;gap:8px;flex-wrap:wrap;">
      <span class="badge-glass badge-${decision.action}" style="font-size:13px;padding:5px 12px;">
        ${decision.satisfied ? '已满足升级 · ' : ''}${actMeta.label}
      </span>
      <span class="badge-glass" style="background:var(--glass-control-bg);border-color:var(--border-subtle);color:var(--text-secondary);">
        ${item.cnVerified ? '✓ 国服覆盖层已核对' : '国际服底表 · 待国服核对'}
      </span>
    </div>

    <!-- 直卖价 vs 基地拆解估值直观对比 -->
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
      <div class="detail-box">
        <div class="detail-label">商人直接售价</div>
        <div class="num-tabular" style="font-size:18px;font-weight:700;color:var(--accent-primary);">${formatPrice(item.price)}</div>
        <div style="font-size:11.5px;color:var(--text-tertiary);margin-top:4px;">
          ${item.weight ? `重量 ${item.weight} kg · ${item.valuePerKg.toLocaleString('zh-CN')} 币/kg` : '重量数据待补'}
        </div>
      </div>
      <div class="detail-box">
        <div class="detail-label">回基地拆解估值</div>
        <div class="num-tabular" style="font-size:18px;font-weight:700;color:${recycleDiff > 0 ? 'var(--status-salvage)' : 'var(--text-secondary)'};">
          ${item.recycleValue ? formatPrice(item.recycleValue) : '不可拆解'}
        </div>
        <div style="font-size:11.5px;color:var(--text-tertiary);margin-top:4px;">
          ${
            item.recycleValue && item.price
              ? recycleDiff > 0
                ? `拆解比直卖多赚 +${recycleDiff.toLocaleString('zh-CN')} 币`
                : `拆解比直卖少 ${Math.abs(recycleDiff).toLocaleString('zh-CN')} 币`
              : '以实际需要材料为准'
          }
        </div>
      </div>
    </div>

    ${
      decision.reason
        ? `<div class="detail-box">
            <div class="detail-label">工坊 / 任务联动状态</div>
            <div style="font-size:13.5px;font-weight:600;color:${decision.satisfied ? 'var(--rarity-uncommon)' : 'var(--status-keep)'};">
              ${escapeHtml(decision.reason)}
            </div>
          </div>`
        : ''
    }

    <div class="detail-box">
      <div class="detail-label">回斯佩兰扎基地拆解产物（Base Recycle）</div>
      <div style="font-size:13.5px;font-weight:500;line-height:1.5;">${escapeHtml(item.recycleOutput || '不可拆解')}</div>
      ${
        item.salvageOutput && item.salvageOutput !== '局内不可拆'
          ? `<div style="font-size:12px;color:var(--text-tertiary);margin-top:6px;">局内紧急拆解（Field Salvage）：${escapeHtml(item.salvageOutput)}</div>`
          : ''
      }
    </div>

    <div class="detail-box">
      <div class="detail-label">实战避坑建议</div>
      <div style="font-size:13.5px;line-height:1.6;color:var(--text-secondary);">${escapeHtml(item.tip || item.descZh || '暂无额外说明')}</div>
    </div>
  `;

  backdrop.classList.add('is-open');
}

// === 全局 Command Palette（非首页/物资页的 ⌘K / / 弹窗） ===
function renderCmdPalette() {
  const backdrop = document.getElementById('cmd-backdrop');
  const listEl = document.getElementById('cmd-results');
  const input = document.getElementById('cmd-input');
  if (!ui.cmdOpen) {
    backdrop.classList.remove('is-open');
    return;
  }
  backdrop.classList.add('is-open');
  const results = filterItems(ui.cmdQuery, 'all', 'all', 'keep-first').slice(0, 10);
  listEl.innerHTML = results.length
    ? results.map(renderItemRow).join('')
    : `<div class="detail-box" style="color:var(--text-tertiary);font-size:13px;">未找到匹配物品，试试搜“烤面包机”“生锈齿轮”“堡垒电池”。</div>`;
  if (document.activeElement !== input) {
    setTimeout(() => input.focus(), 10);
  }
}

// === 导航高亮与主渲染 ===
function syncNavActive() {
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === state.activeTab);
  });
  const hasInlineSearch = state.activeTab === 'home' || state.activeTab === 'loot';
  const pcSearchBtn = document.getElementById('pc-nav-search-btn');
  if (pcSearchBtn) {
    pcSearchBtn.style.display = hasInlineSearch ? 'none' : 'inline-flex';
  }
  const themeTextMap = {
    auto: { pc: '◐ 自动', mobile: '◐' },
    light: { pc: '☀️ 浅色', mobile: '☀️' },
    dark: { pc: '🌙 深色', mobile: '🌙' },
  };
  const modeInfo = themeTextMap[state.theme] || themeTextMap.auto;
  document.querySelectorAll('[data-toggle-theme]').forEach((btn) => {
    const isMobileIconOnly = btn.closest('.mobile-header') !== null;
    btn.textContent = isMobileIconOnly ? modeInfo.mobile : modeInfo.pc;
  });
  document.querySelectorAll('[data-toggle-perf]').forEach((btn) => {
    btn.textContent = state.perfMode === 'high' ? '✨ 质感' : '⚡ 省电';
  });
}

function renderApp() {
  applyThemeAndPerf();
  syncNavActive();
  const root = document.getElementById('app-view');
  if (!root) return;

  if (state.activeTab === 'home') root.innerHTML = renderHomeView();
  else if (state.activeTab === 'loot') root.innerHTML = renderLootView();
  else if (state.activeTab === 'maps') root.innerHTML = renderMapsView();
  else if (state.activeTab === 'workshop') root.innerHTML = renderWorkshopView();
  else if (state.activeTab === 'arc') root.innerHTML = renderArcView();

  renderDetailDrawer();
  renderCmdPalette();
}

function startEventTick() {
  setInterval(() => {
    for (const evt of dataset.eventSchedules) {
      const cd = getEventCountdown(evt);
      document.querySelectorAll(`[data-evt-timer="${evt.id}"]`).forEach((el) => {
        el.textContent = cd.text;
      });
      document.querySelectorAll(`[data-evt-bar="${evt.id}"]`).forEach((el) => {
        el.style.width = `${cd.pct}%`;
      });
    }
  }, 1000);
}

function bindEvents() {
  document.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('[data-tab], [data-goto-tab]');
    if (tabBtn) {
      const targetTab = tabBtn.dataset.tab || tabBtn.dataset.gotoTab;
      state.activeTab = targetTab;
      ui.lootLimit = 36;
      saveState();
      renderApp();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (e.target.closest('[data-toggle-theme]')) {
      const next = cycleTheme();
      syncNavActive();
      const resolvedLabel = getResolvedTheme() === 'light' ? '浅色' : '深色';
      const msgMap = {
        auto: `主题已设为：跟随系统（当前为${resolvedLabel}）`,
        light: '主题已切换为：浅色模式',
        dark: '主题已切换为：深色模式',
      };
      showToast(msgMap[next]);
      return;
    }

    if (e.target.closest('[data-toggle-perf]')) {
      const next = togglePerfMode();
      syncNavActive();
      showToast(next === 'low' ? '已开启省电流畅模式（关闭玻璃模糊）' : '已恢复高质感玻璃光影特效');
      return;
    }

    if (e.target.closest('[data-open-cmd]')) {
      ui.cmdOpen = true;
      renderCmdPalette();
      return;
    }

    if (e.target.id === 'cmd-backdrop' || e.target.closest('#close-cmd-btn')) {
      ui.cmdOpen = false;
      renderCmdPalette();
      return;
    }

    if (e.target.id === 'detail-drawer-backdrop' || e.target.closest('#close-detail-btn')) {
      ui.selectedItemId = null;
      renderDetailDrawer();
      return;
    }

    const openItemBtn = e.target.closest('[data-open-item]');
    if (openItemBtn) {
      ui.selectedItemId = openItemBtn.dataset.openItem;
      ui.cmdOpen = false;
      renderCmdPalette();
      renderDetailDrawer();
      return;
    }

    const homeTagBtn = e.target.closest('[data-home-tag]');
    if (homeTagBtn) {
      ui.homeTag = homeTagBtn.dataset.homeTag;
      renderApp();
      return;
    }

    if (e.target.id === 'clear-home-search') {
      ui.homeQuery = '';
      const input = document.getElementById('home-search-input');
      if (input) {
        input.value = '';
        input.focus();
      }
      updateHomeSearchPartial();
      return;
    }

    if (e.target.id === 'clear-loot-search') {
      ui.lootQuery = '';
      ui.lootLimit = 36;
      const input = document.getElementById('loot-search-input');
      if (input) {
        input.value = '';
        input.focus();
      }
      updateLootListPartial();
      return;
    }

    const lootActionBtn = e.target.closest('[data-loot-action]');
    if (lootActionBtn) {
      ui.lootAction = lootActionBtn.dataset.lootAction;
      ui.lootLimit = 36;
      renderApp();
      return;
    }

    const lootSortBtn = e.target.closest('[data-loot-sort]');
    if (lootSortBtn) {
      ui.lootSort = lootSortBtn.dataset.lootSort;
      ui.lootLimit = 36;
      renderApp();
      return;
    }

    const lootRarityBtn = e.target.closest('[data-loot-rarity]');
    if (lootRarityBtn) {
      ui.lootRarity = lootRarityBtn.dataset.lootRarity;
      ui.lootLimit = 36;
      renderApp();
      return;
    }

    if (e.target.id === 'load-more-loot') {
      ui.lootLimit += 48;
      renderApp();
      return;
    }

    const stepBtn = e.target.closest('[data-step-item]');
    if (stepBtn) {
      const itemId = stepBtn.dataset.stepItem;
      const delta = Number(stepBtn.dataset.stepDelta);
      const maxQty = Number(stepBtn.dataset.stepMax || 99);
      adjustItemCount(itemId, delta, maxQty);
      renderApp();
      return;
    }

    const wsBtn = e.target.closest('[data-ws-id]');
    if (wsBtn && !wsBtn.disabled) {
      const wsId = wsBtn.dataset.wsId;
      const lv = Number(wsBtn.dataset.wsLevel);
      setWorkshopLevel(wsId, lv);
      renderApp();
      showToast('工坊等级已更新，全量物资「留/卖/拆」结论已自动联动');
      return;
    }

    const alertBtn = e.target.closest('[data-toggle-alert]');
    if (alertBtn) {
      const enabled = toggleEventAlert(alertBtn.dataset.toggleAlert);
      renderApp();
      showToast(enabled ? '已订阅该地图事件提醒' : '已取消事件提醒');
    }
  });

  // 完整兼容中文输入法（微信输入法 / 搜狗 / macOS / Windows / 移动端 IME）
  // 绝不重建输入框 DOM，且在拼音组合期间等待 compositionend 再触发结果更新
  const handleSearchUpdate = (target) => {
    if (target.id === 'home-search-input') {
      ui.homeQuery = target.value;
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
    const isInput = ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName);
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      ui.cmdOpen = !ui.cmdOpen;
      renderCmdPalette();
      return;
    }
    if (e.key === '/' && !isInput && !ui.cmdOpen) {
      e.preventDefault();
      const inlineInput =
        document.getElementById('home-search-input') ||
        document.getElementById('loot-search-input');
      if (inlineInput) {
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
      } else if (ui.selectedItemId) {
        ui.selectedItemId = null;
        renderDetailDrawer();
      }
    }
  });
}

// === 启动：先秒出首屏，再异步无缝载入 581 项全量数据 ===
bindEvents();
watchSystemTheme(() => syncNavActive());
renderApp();
startEventTick();

loadFullDataset().then((ok) => {
  if (ok) {
    renderApp();
  }
});
