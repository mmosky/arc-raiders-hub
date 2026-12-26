import assert from 'node:assert/strict';
import { test } from 'node:test';

test('theme and performance changes preserve inventory and follow system changes only in auto mode', async t => {
  const key = 'arc_raiders_hub_state_v2';
  const storage = new Map([[key, JSON.stringify({ counts: { toaster: 2 }, theme: 'dark', perfMode: 'low' })]]);
  const attributes = new Map();
  const html = {
    style: {},
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: name => attributes.delete(name),
  };
  const media = { matches: true, addEventListener: (_, fn) => { media.change = fn; } };
  const mocks = {
    localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
    document: { documentElement: html, getElementById: () => null },
    window: { matchMedia: () => media },
  };
  for (const [name, value] of Object.entries(mocks)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, name, old);
      else delete globalThis[name];
    });
  }

  const store = await import('../assets/js/store.js?appearance');
  store.applyThemeAndPerf();
  store.watchSystemTheme();
  assert.equal(html.style.colorScheme, 'dark');
  assert.equal(attributes.get('data-perf'), 'low');
  store.setDisplayPreference('theme', 'light');
  media.change();
  assert.equal(attributes.get('data-theme'), 'light');
  store.setDisplayPreference('theme', 'auto');
  assert.equal(html.style.colorScheme, 'dark');
  media.matches = false;
  media.change();
  assert.equal(html.style.colorScheme, 'light');
  store.setDisplayPreference('perfMode', 'high');
  assert.ok(!attributes.has('data-perf'));
  store.setDisplayPreference('theme', 'high');
  store.setDisplayPreference('perfMode', 'dark');
  store.setDisplayPreference('counts', 'low');
  const reloaded = await import('../assets/js/store.js?appearance-reload');
  assert.equal(reloaded.state.theme, 'auto');
  assert.equal(reloaded.state.perfMode, 'high');
  assert.deepEqual(reloaded.state.counts, { toaster: 2 });
});
