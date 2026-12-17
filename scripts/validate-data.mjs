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
const count = n => Number.isSafeInteger(n) && n >= 0;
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
  for (const key of ['items', 'maps', 'bots', 'workshops', 'eventSchedules']) {
    const rows = data[key];
    check(Array.isArray(rows) && rows.length > 0, key);
    if (key !== 'eventSchedules') check(data.meta.stats[key] === rows.length, key + ' stats');
    ids[key] = new Set();
    for (const row of rows) {
      check(typeof row.id === 'string' && idPattern.test(row.id) && !reserved.has(row.id)
        && !ids[key].has(row.id), key + ' id');
      ids[key].add(row.id);
      check(typeof row.nameZh === 'string' && row.nameZh.trim(), key + ' name');
      if ('image' in row) check(typeof row.image === 'string'
        && (!row.image || image.test(row.image)), key + ' image');
    }
    if (previous) {
      // Reject large deletions or rewrites even if the total count stays constant.
      const before = previous[key];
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
    for (const r of item.allWorkshopReqs) {
      check(ids.workshops.has(r.workshopId) && count(r.qty) && count(r.targetLevel), 'item workshop');
    }
  }
  for (const w of data.workshops) {
    check(count(w.maxLevel) && w.maxLevel > 0 && Object.keys(w.levels).length, 'workshop');
    for (const [level, plan] of Object.entries(w.levels)) {
      check(/^[1-9]\d*$/.test(level) && Number(level) <= w.maxLevel && Array.isArray(plan.reqs), 'level');
      for (const r of plan.reqs) check(ids.items.has(r.itemId) && count(r.qty) && r.qty > 0, 'material');
    }
  }
  for (const m of data.maps) {
    check(count(m.unlockRuns) && /^#[\da-f]{6}$/i.test(m.accent), 'map');
  }
  for (const b of data.bots) {
    check(count(b.destroyXp) && ['normal', 'high', 'boss'].includes(b.threatLevel), 'bot');
  }
  for (const e of data.eventSchedules) {
    check(ids.maps.has(e.mapId) && count(e.cycleMinutes) && e.cycleMinutes > 0
      && Number.isSafeInteger(e.offsetMinutes), 'event');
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
