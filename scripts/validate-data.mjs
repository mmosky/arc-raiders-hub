import { lstatSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';

function check(ok, message) {
  if (!ok) throw new Error('Invalid game data: ' + message);
}

export function readData(path) {
  const file = lstatSync(path);
  check(file.isFile() && file.size <= 4 * 1024 * 1024, 'file type or size');
  return JSON.parse(readFileSync(path, 'utf8'));
}

const idPattern = /^[A-Za-z0-9_-]{1,128}$/;
const reserved = new Set(['constructor', '__proto__', 'prototype']);
const image = /^https:\/\/cdn\.arctracker\.io\/(?:[a-zA-Z0-9_-]+\/)+[a-zA-Z0-9_-]+\.(?:png|webp|jpe?g|avif)$/;
const portrait = /^\.\/assets\/bots\/(arc_[a-z0-9_]+)\.webp(?:\?v=[a-f0-9]{16})?$/;
const count = n => Number.isSafeInteger(n) && n >= 0;
const positive = n => count(n) && n > 0;
const action = a => ['sell', 'keep', 'salvage'].includes(a);

function checkValues(value) {
  if (typeof value === 'string') {
    check(value.length <= 8192 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value), 'text');
  } else if (typeof value === 'number') {
    check(Number.isFinite(value), 'number');
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      check(!reserved.has(key), 'reserved field');
      checkValues(child);
    }
  }
}

export function validate(data, previous) {
  checkValues(data);
  const ids = {};
  for (const key of ['items', 'maps', 'bots', 'workshops', 'eventTips']) {
    const rows = data[key];
    check(Array.isArray(rows) && rows.length > 0, key);
    if (key !== 'eventTips') check(data.meta.stats[key] === rows.length, key + ' stats');
    ids[key] = new Set();
    for (const row of rows) {
      check(typeof row.id === 'string' && idPattern.test(row.id) && !reserved.has(row.id)
        && !ids[key].has(row.id), key + ' id');
      ids[key].add(row.id);
      check(typeof row.nameZh === 'string' && row.nameZh.trim(), key + ' name');
      if ('image' in row) {
        check(typeof row.image === 'string' && (!row.image || image.test(row.image)
          || (key === 'bots' && portrait.exec(row.image)?.[1] === row.id)), key + ' image');
      }
    }
    if (previous) {
      // Reject large deletions or rewrites even if the total count stays constant.
      const before = key === 'eventTips' ? previous.eventTips ?? previous.eventSchedules : previous[key];
      const kept = before.filter(row => ids[key].has(row.id)).length;
      check(kept >= before.length * 0.9 && rows.length <= Math.ceil(before.length * 1.25),
        key + ' changed substantially, review manually');
    }
  }
  for (const item of data.items) {
    check(count(item.price) && Number.isFinite(item.weight) && item.weight >= 0
      && count(item.valuePerKg) && count(item.recycleValue), 'item values');
    check(['common', 'uncommon', 'rare', 'epic', 'legendary'].includes(item.rarity)
      && action(item.baseAction) && action(item.fallbackAction), 'item category');
    check(item.stackSize === null || positive(item.stackSize), 'stack size');
    check(positive(item.craftQuantity) && (item.craftLevel === null || count(item.craftLevel)), 'craft values');
    check(Array.isArray(item.craftBenches) && item.craftBenches.every(id =>
      ids.workshops.has(id) || ['in_raid', 'workbench'].includes(id)), 'craft bench');
    check(Array.isArray(item.areas) && item.areas.every(area => typeof area === 'string'), 'loot areas');
    check(typeof item.nameEn === 'string' && typeof item.category === 'string' && typeof item.tip === 'string', 'search fields');
    if ('aliases' in item) check(Array.isArray(item.aliases) && item.aliases.every(a => typeof a === 'string' && a.trim()), 'aliases');
    for (const field of ['recyclesInto', 'salvagesInto', 'recipe']) {
      const parts = item[field];
      check(parts && typeof parts === 'object' && !Array.isArray(parts), field);
      for (const [id, qty] of Object.entries(parts)) {
        check(ids.items.has(id) && positive(qty), field + ' material');
      }
    }
    check(Array.isArray(item.questReqs) && item.questReqs.every(q =>
      typeof q.questName === 'string' && positive(q.qty)), 'quest requirements');
    for (const r of item.allWorkshopReqs) {
      check(ids.workshops.has(r.workshopId) && positive(r.qty) && positive(r.targetLevel)
        && typeof r.workshopName === 'string', 'item workshop');
    }
  }
  const byId = new Map(data.items.map(item => [item.id, item]));
  const requirements = new Map(data.items.map(i => [i.id, []]));
  for (const w of data.workshops) {
    check(positive(w.maxLevel) && Object.keys(w.levels).length, 'workshop');
    check(Object.keys(w.levels).length === w.maxLevel - (w.levels[1] ? 0 : 1), 'missing workshop level');
    for (const [level, plan] of Object.entries(w.levels)) {
      check(/^[1-9]\d*$/.test(level) && Number(level) <= w.maxLevel && Array.isArray(plan.reqs), 'level');
      check(plan.reqs.length && new Set(plan.reqs.map(r => r.itemId)).size === plan.reqs.length, 'duplicate material');
      for (const r of plan.reqs) {
        check(ids.items.has(r.itemId) && positive(r.qty) && r.name === byId.get(r.itemId).nameZh, 'material');
        requirements.get(r.itemId).push({ workshopId: w.id, workshopName: w.nameZh, targetLevel: Number(level), qty: r.qty });
      }
    }
  }
  for (const item of data.items) {
    check(isDeepStrictEqual(item.allWorkshopReqs, requirements.get(item.id)), 'workshop reverse lookup');
    const resale = Object.entries(item.recyclesInto).reduce((v, [id, qty]) => v + byId.get(id).price * qty, 0);
    check(item.recycleValue === resale, 'recycle value');
  }
  for (const m of data.maps) {
    check(count(m.unlockRuns) && /^#[\da-f]{6}$/i.test(m.accent), 'map');
    check(Array.isArray(m.finds) && m.finds.every(f => typeof f.spot === 'string'
      && Array.isArray(f.items) && f.items.every(id => ids.items.has(id))), 'map items');
  }
  for (const b of data.bots) {
    check(count(b.destroyXp) && count(b.lootXp) && ['normal', 'high', 'boss'].includes(b.threatLevel), 'bot');
    check(Array.isArray(b.dropIds) && b.dropIds.every(id => ids.items.has(id)), 'bot drops');
  }
  for (const e of data.eventTips) {
    check(ids.maps.has(e.mapId) && typeof e.desc === 'string' && e.desc.trim(), 'event tip');
  }
}

// With a baseline, keep the original bytes when only the generation time changed.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , file, baseline] = process.argv;
  const data = readData(file);
  const previous = baseline ? readData(baseline) : null;
  validate(data, previous);
  if (previous) data.meta.generatedAt = previous.meta.generatedAt;
  console.log(isDeepStrictEqual(data, previous) ? 'unchanged' : 'validated');
}
