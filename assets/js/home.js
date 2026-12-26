const homeTiles = {
  search: ['search', '物资速查'],
  events: ['calendar', '地图事件'],
  level: ['rise', '快速升级'],
  plan: ['list', '出发清单'],
  items: ['box', '常用物资'],
  maps: ['map', '按地图找物资'],
};
const homeLayoutKey = 'arcrun_home_layout_v2';

export function normalizeOrder(saved) {
  const keys = Object.keys(homeTiles);
  const known = Array.isArray(saved) ? saved.filter(id => keys.includes(id)) : [];
  return [...new Set([...known, ...keys])];
}

export function normalizeLayout(saved) {
  const order = normalizeOrder(saved?.order);
  const hidden = Array.isArray(saved?.hidden) ? order.filter(id => saved.hidden.includes(id)) : [];
  return { order, hidden };
}

export function readHomeLayout() {
  try {
    const saved = localStorage.getItem(homeLayoutKey);
    if (saved) return normalizeLayout(JSON.parse(saved));
    // Keep existing custom orders until the first save with visibility controls.
    return normalizeLayout({ order: JSON.parse(localStorage.getItem('arcrun_home_order_v1')) });
  } catch {
    return normalizeLayout();
  }
}

export function visibleTiles({ order, hidden }) {
  return order.filter(id => !hidden.includes(id));
}

export function moveTile(order, from, to) {
  const next = [...order];
  if (from >= 0 && from < next.length && to >= 0 && to < next.length) {
    next.splice(to, 0, ...next.splice(from, 1));
  }
  return next;
}

export function openLayoutEditor(current, icon, onSave) {
  let order = current.order;
  const hidden = new Set(current.hidden);
  document.querySelector('#layout-editor:not([open])')?.remove();
  const dialog = document.createElement('dialog');
  dialog.id = 'layout-editor';
  dialog.setAttribute('aria-labelledby', 'layout-title');
  dialog.innerHTML = `<div class="card-head">
      <h2 class="card-title" id="layout-title">调整首页布局</h2>
      <button class="link-btn" data-cancel aria-label="取消调整">${icon('close')}</button>
    </div>
    <p class="card-subtitle">拖动排序，开关控制显示。仅在此浏览器生效。</p>
    <ol class="layout-list"></ol>
    <div class="card-head">
      <button class="text-link" data-reset>恢复默认</button>
      <button class="link-btn" data-save>保存布局</button>
    </div>`;
  document.body.append(dialog);
  const list = dialog.querySelector('ol');
  function draw() {
    list.innerHTML = order.map((id, i) => {
      const [symbol, name] = homeTiles[id];
      const shown = !hidden.has(id);
      return `<li data-tile="${id}">
        <span class="layout-grip">${icon('grip')}${icon(symbol)}${name}</span>
        <button data-step="-1" aria-label="上移${name}" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
        <button data-step="1" aria-label="下移${name}" ${i === order.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
        <button role="switch" aria-label="显示${name}" aria-checked="${shown}" title="${shown ? '隐藏' : '显示'}${name}"></button>
      </li>`;
    }).join('');
  }
  draw();
  dialog.addEventListener('close', async () => {
    const exiting = dialog.getAnimations?.() || [];
    await Promise.allSettled(exiting.map(animation => animation.finished));
    dialog.remove();
  }, { once: true });
  dialog.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-reset]').addEventListener('click', () => {
    order = normalizeOrder();
    hidden.clear();
    draw();
  });
  dialog.querySelector('[data-save]').addEventListener('click', () => {
    const layout = { order, hidden: [...hidden] };
    try {
      localStorage.setItem(homeLayoutKey, JSON.stringify(layout));
    } catch {
      document.getElementById('save-warning').hidden = false;
    }
    dialog.close();
    onSave(layout);
  });
  list.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button || drag) return;
    const id = button.closest('li').dataset.tile;
    if (button.matches('[role="switch"]')) {
      if (hidden.has(id)) hidden.delete(id);
      else hidden.add(id);
      button.setAttribute('aria-checked', String(!hidden.has(id)));
      button.title = (hidden.has(id) ? '显示' : '隐藏') + homeTiles[id][1];
      return;
    }
    const from = order.indexOf(id);
    const to = from + Number(button.dataset.step);
    order = moveTile(order, from, to);
    draw();
    const row = list.children[to];
    const same = row.querySelector(`[data-step="${button.dataset.step}"]`);
    (same.disabled ? row.querySelector(':enabled') : same).focus();
  });

  // Capture on the stable list. Preview the new order without rebuilding the
  // touched row until release, so touch cancellation leaves the order intact.
  let drag;
  list.addEventListener('pointerdown', e => {
    if (drag || !e.isPrimary || e.button !== 0 || !e.target.closest('.layout-grip')) return;
    const row = e.target.closest('li');
    const from = order.indexOf(row.dataset.tile);
    const pitch = list.children[1].offsetTop - list.children[0].offsetTop;
    drag = { id: e.pointerId, y: e.clientY, from, to: from, pitch };
    list.setPointerCapture(e.pointerId);
    row.classList.add('dragging');
  });
  list.addEventListener('pointermove', e => {
    if (drag?.id !== e.pointerId) return;
    const { from, y, pitch } = drag;
    const delta = Math.max(-from * pitch, Math.min((order.length - 1 - from) * pitch, e.clientY - y));
    const to = drag.to = from + Math.round(delta / pitch);
    [...list.children].forEach((row, i) => {
      const shift = i > from && i <= to ? -pitch : i < from && i >= to ? pitch : 0;
      row.style.transform = `translateY(${i === from ? delta : shift}px)`;
    });
  });
  const finish = e => {
    if (drag?.id !== e.pointerId) return;
    if (e.type === 'pointerup') order = moveTile(order, drag.from, drag.to);
    drag = null;
    draw();
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) list.addEventListener(type, finish);
  dialog.showModal();
}
