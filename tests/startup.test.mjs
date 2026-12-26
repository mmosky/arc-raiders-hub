import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { validate } from '../scripts/validate-data.mjs';

test('build preloads data independently of the application and embeds styles in order', t => {
  const root = mkdtempSync(join(tmpdir(), 'site-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const catalog = JSON.parse(readFileSync(new URL('../data/generated-data.json', import.meta.url)));
  validate(catalog);
  const portraits = catalog.bots.filter(b => b.image?.startsWith('./assets/bots/'));
  for (const path of [
    'scripts/build-site.mjs', 'scripts/validate-data.mjs', 'edgeone.json', 'index.html', 'robots.txt', 'sitemap.xml',
    'assets/favicon.svg', 'assets/css/liquid-glass.css', 'assets/css/app.css', 'assets/js/app.js',
    'assets/js/store.js', 'assets/js/events.js', 'assets/js/home.js', 'data/game-data.js', 'data/generated-data.json',
    'assets/bots/LICENSE.txt', ...portraits.map(b => 'assets/bots/' + b.id + '.webp'),
  ]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(new URL('../' + path, import.meta.url), join(root, path));
  }
  const read = name => readFileSync(join(root, name), 'utf8');
  const build = () => {
    execFileSync(process.execPath, ['scripts/build-site.mjs'], { cwd: root, stdio: 'pipe' });
    return read('dist/index.html');
  };
  const address = path => './' + path + '?v=' +
    createHash('sha256').update(readFileSync(join(root, 'dist', path))).digest('hex').slice(0, 16);
  const html = build();
  const built = JSON.parse(read('dist/data/generated-data.json'));
  validate(built, catalog);
  assert.ok(portraits.length);
  for (const bot of portraits) {
    const path = 'assets/bots/' + bot.id + '.webp';
    assert.equal(built.bots.find(b => b.id === bot.id).image, address(path));
    assert.equal(readFileSync(join(root, 'dist', path)).toString('ascii', 8, 12), 'WEBP');
  }
  assert.doesNotMatch(html, /assets\/bots\//);
  const head = html.split('</head>')[0];
  const data = address('data/generated-data.json');
  const app = address('assets/js/app.js');
  assert.ok(head.includes('rel="preload" as="fetch" href="' + data + '" crossorigin'));
  assert.ok(head.includes('type="module" src="' + app + '"'));
  assert.doesNotMatch(head, /theme-init\.js|rel="stylesheet"/);
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(inline.length, 1);
  const hash = createHash('sha256').update(inline[0][1]).digest('base64');
  assert.ok(read('edgeone.json').includes("script-src 'self' 'sha256-" + hash + "'; script-src-attr 'none'"));
  assert.ok(html.includes('id="home-search-input"'));
  assert.deepEqual([...head.matchAll(/<style>\n([\s\S]*?)<\/style>/g)].map(m => m[1]),
    [read('assets/css/liquid-glass.css'), read('assets/css/app.css')]);
  const module = read('dist/assets/js/app.js');
  assert.doesNotMatch(module, /^\s*import\b/m);
  assert.doesNotMatch(html + module, /国服|国际服|已按官方百科核对/);
  assert.match(module, /官方百科/);
  execFileSync(process.execPath, ['--input-type=module', '--check'], { input: module });

  const file = 'data/generated-data.json';
  const changed = JSON.parse(read(file));
  changed.meta.generatedAt += ' (test)';
  writeFileSync(join(root, file), JSON.stringify(changed));
  const updated = build();
  assert.ok(updated.includes(app));
  assert.ok(updated.includes(address(file)) && !updated.includes(data));

  writeFileSync(join(root, 'index.html'), read('index.html').replace('<script>', '<script>\n'));
  assert.throws(build, /theme initializer and its CSP hash/);
});

test('fetch consumes the preload and falls back to saved data after a failed update', async t => {
  const data = readFileSync(new URL('../data/generated-data.json', import.meta.url), 'utf8');
  const url = './data/generated-data.json?v=1234';
  const saved = new Map();
  const cache = { put: (key, response) => saved.set(key, response) };
  const mocks = {
    document: { getElementById: id => id === 'game-data' ? { getAttribute: () => url } : null },
    caches: { open: async () => cache, match: async key => saved.get(key) },
  };
  for (const [key, value] of Object.entries(mocks)) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => old ? Object.defineProperty(globalThis, key, old) : delete globalThis[key]);
  }
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(data));
  const store = await import('../assets/js/store.js?preload');
  assert.equal(await store.loadFullDataset(), true);
  assert.deepEqual(fetch.mock.calls[0].arguments, [url]);
  assert.ok(saved.has('./data/generated-data.json'));
  fetch.mock.mockImplementation(async () => { throw new Error('Offline'); });
  const next = await import('../assets/js/store.js?fallback');
  assert.equal(await next.loadFullDataset(), true);
  assert.equal(next.dataset.offline, true);
  assert.ok(next.findItem('assorted_seeds'));
});
