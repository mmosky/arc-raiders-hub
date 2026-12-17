import { mkdirSync, lstatSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readData, validate } from './validate-data.mjs';

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const out = join(root, 'dist');
const files = [
  'index.html', 'robots.txt', 'sitemap.xml', 'assets/favicon.svg',
  'assets/css/app.css', 'assets/css/liquid-glass.css',
  'assets/js/app.js', 'assets/js/store.js',
  'data/game-data.js', 'data/generated-data.json',
];

const outputs = new Map();
for (const name of files) {
  const path = resolve(root, name);
  if (realpathSync(path) !== path || !lstatSync(path).isFile()) throw new Error('Unexpected source: ' + name);
  if (name === 'data/generated-data.json') validate(readData(path));
  outputs.set(name, readFileSync(path));
}

// Preserve the early theme initialization without allowing inline JavaScript.
const html = outputs.get('index.html').toString();
const startup = /<script>([\s\S]*?)<\/script>/g;
const scripts = [...html.matchAll(startup)];
if (scripts.length !== 1) throw new Error('Expected one theme initializer');
outputs.set('assets/js/theme-init.js', scripts[0][1].trim() + '\n');
outputs.set('index.html', html.replace(startup, '<script src="./assets/js/theme-init.js"></script>'));

// Version dependencies from the leaves up so each data change also
// invalidates the browser and CDN cache keys of the importing modules.
function versionReferences(name, references) {
  let body = outputs.get(name).toString();
  for (const [reference, target] of Object.entries(references)) {
    if (!body.includes(reference)) throw new Error('Missing reference in ' + name);
    const digest = createHash('sha256').update(outputs.get(target)).digest('hex').slice(0, 16);
    body = body.replaceAll(reference, reference + '?v=' + digest);
  }
  outputs.set(name, body);
}
versionReferences('assets/js/store.js', {
  './data/generated-data.json': 'data/generated-data.json',
});
versionReferences('assets/js/app.js', {
  './store.js': 'assets/js/store.js',
  '../../data/game-data.js': 'data/game-data.js',
});
versionReferences('index.html', {
  './assets/js/app.js': 'assets/js/app.js',
  './assets/js/theme-init.js': 'assets/js/theme-init.js',
  './assets/css/liquid-glass.css': 'assets/css/liquid-glass.css',
  './assets/css/app.css': 'assets/css/app.css',
});

for (const [name, body] of outputs) {
  if (/\.(html|js)$/.test(name) && /\son[a-z]+\s*=\s*["']/.test(body.toString())) {
    throw new Error('Use addEventListener instead of inline handlers in ' + name);
  }
}

// Rebuild only known files. Refuse foreign entries, links and hardlinks in dist.
function checkOutput(dir, prefix = '') {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const name = prefix + entry.name;
    const path = join(dir, entry.name);
    if (entry.isDirectory() && [...outputs.keys()].some(k => k.startsWith(name + '/'))) {
      checkOutput(path, name + '/');
    } else if (!entry.isFile() || !outputs.has(name) || lstatSync(path).nlink !== 1) {
      throw new Error('Unexpected file in dist. Rebuild in an empty directory.');
    }
  }
}

mkdirSync(out, { recursive: true });
if (realpathSync(out) !== out) throw new Error('Unexpected output directory');
checkOutput(out);
for (const [name, body] of outputs) {
  const dest = join(out, name);
  mkdirSync(resolve(dest, '..'), { recursive: true });
  writeFileSync(dest, body);
}
console.log('Built ' + outputs.size + ' public files.');
