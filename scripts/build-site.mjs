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
  'assets/js/app.js', 'assets/js/store.js', 'assets/js/events.js', 'assets/js/home.js',
  'data/game-data.js', 'assets/bots/LICENSE.txt',
];

function sourcePath(name) {
  const path = resolve(root, name);
  if (realpathSync(path) !== path || !lstatSync(path).isFile()) throw new Error('Unexpected source: ' + name);
  return path;
}
const readSource = name => readFileSync(sourcePath(name));
const version = body => createHash('sha256').update(body).digest('hex').slice(0, 16);
const outputs = new Map(files.map(name => [name, readSource(name)]));

// Only copy portraits named for a validated ARC, with independent cache versions.
const data = readData(sourcePath('data/generated-data.json'));
validate(data);
for (const bot of data.bots) {
  if (!bot.image?.startsWith('./')) continue;
  const name = 'assets/bots/' + bot.id + '.webp';
  const image = readSource(name);
  outputs.set(name, image);
  bot.image = './' + name + '?v=' + version(image);
}
outputs.set('data/generated-data.json', JSON.stringify(data));

// The theme must run before first paint. Pin only this exact script in the CSP.
let html = outputs.get('index.html').toString().replace(/\r\n?/g, '\n');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (scripts.length !== 1) throw new Error('Expected one theme initializer');
const hash = createHash('sha256').update(scripts[0][1]).digest('base64');
const policy = JSON.parse(readSource('edgeone.json')).headers.find(rule => rule.source === '/*')
  ?.headers.find(h => h.key === 'Content-Security-Policy')?.value;
if (!policy?.split(';').some(rule => rule.trim() === "script-src 'self' 'sha256-" + hash + "'")) {
  throw new Error('Review the theme initializer and its CSP hash before building');
}

// Ship the two small stylesheets in the first response, in cascade order.
for (const name of ['assets/css/liquid-glass.css', 'assets/css/app.css']) {
  const link = '<link rel="stylesheet" href="./' + name + '" />';
  const css = outputs.get(name).toString();
  if (!html.includes(link) || /<\/style|@import|url\(/i.test(css)) throw new Error('Check embedded styles: ' + name);
  html = html.replace(link, () => '<style>\n' + css + '</style>');
  outputs.delete(name);
}
// Only local, dependency-free modules with named exports are inlined.
// Keep module scope and fail the build if the import structure changes.
const dependencies = new Map([
  ['../../data/game-data.js', 'data/game-data.js'],
  ['./store.js', 'assets/js/store.js'],
  ['./events.js', 'assets/js/events.js'],
  ['./home.js', 'assets/js/home.js'],
]);
const app = outputs.get('assets/js/app.js').toString().replace(
  /^import \{([\w,\s]+)\} from '([^']+)';$/gm, (_, names, specifier) => {
    const name = dependencies.get(specifier);
    if (!name) throw new Error('Unexpected import: ' + specifier);
    dependencies.delete(specifier);
    const source = outputs.get(name).toString();
    const exported = new Set([...source.matchAll(/^export (?:async )?(?:function|const) (\w+)/gm)].map(m => m[1]));
    for (const binding of names.split(',').map(s => s.trim()).filter(Boolean)) {
      if (!exported.has(binding)) throw new Error('Check named import from ' + specifier);
    }
    outputs.delete(name);
    return source;
  });
if (dependencies.size || /^\s*import\b/m.test(app)) throw new Error('Check app imports');
outputs.set('assets/js/app.js', app);

// Data and code can now be updated and cached independently.
for (const name of ['data/generated-data.json', 'assets/js/app.js', 'assets/favicon.svg']) {
  const reference = './' + name;
  if (!html.includes(reference)) throw new Error('Missing reference to ' + name);
  html = html.replaceAll(reference, reference + '?v=' + version(outputs.get(name)));
}
outputs.set('index.html', html);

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
