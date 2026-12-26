import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moveTile, normalizeLayout, normalizeOrder, readHomeLayout, visibleTiles } from '../assets/js/home.js';

const defaults = ['search', 'events', 'level', 'plan', 'items', 'maps'];

test('calendar and leveling follow search by default, missing tiles reappear once', () => {
  assert.deepEqual(normalizeOrder(), defaults);
  assert.deepEqual(normalizeOrder('maps'), defaults);
  assert.deepEqual(normalizeOrder(['maps', 'removed', 'events', 'maps', null, '__proto__']),
    ['maps', 'events', 'search', 'level', 'plan', 'items']);
});

test('moving a tile preserves its neighbors and leaves the original order available for cancel', () => {
  const original = normalizeOrder();
  const next = moveTile(original, 5, 0);
  assert.deepEqual(next, ['maps', ...defaults.slice(0, -1)]);
  assert.deepEqual(moveTile(next, 0, 5), defaults);
  assert.deepEqual(moveTile(next, 0, -1), next);
  assert.deepEqual(moveTile(next, 5, 6), next);
  assert.deepEqual(original, defaults);
});

test('visibility filters known tiles without losing the original positions or hiding new tiles', () => {
  const layout = normalizeLayout({
    order: ['maps', 'items', 'search'],
    hidden: ['search', 'search', 'unknown', 'items', '__proto__', 2],
  });
  assert.deepEqual(visibleTiles(layout), ['maps', 'events', 'level', 'plan']);
  assert.deepEqual(layout.hidden, ['items', 'search']);
  assert.deepEqual(visibleTiles({ ...layout, hidden: [] }), ['maps', 'items', 'search', 'events', 'level', 'plan']);
  assert.deepEqual(visibleTiles(normalizeLayout({ hidden: defaults })), []);
  assert.deepEqual(visibleTiles(normalizeLayout({ hidden: 'search' })), defaults);
});

test('read legacy orders, prefer saved visibility, and tolerate unavailable storage', t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const order = [...defaults].reverse();
  const storage = new Map([['arcrun_home_order_v1', JSON.stringify(order)]]);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => storage.get(key) ?? null,
  } });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  assert.deepEqual(readHomeLayout(), { order, hidden: [] });
  storage.set('arcrun_home_layout_v2', JSON.stringify({ order: defaults, hidden: ['events'] }));
  assert.deepEqual(visibleTiles(readHomeLayout()), defaults.filter(id => id !== 'events'));
  storage.set('arcrun_home_layout_v2', '{');
  assert.deepEqual(visibleTiles(readHomeLayout()), defaults);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw Error('unavailable'); } });
  assert.deepEqual(readHomeLayout(), { order: defaults, hidden: [] });
});
