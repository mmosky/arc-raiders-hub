import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readData } from '../scripts/validate-data.mjs';

const data = readData(new URL('../data/generated-data.json', import.meta.url));
const storeUrl = new URL('../assets/js/store.js', import.meta.url);

async function load(t, saved = {}) {
  const storage = new Map([['arc_raiders_hub_state_v2', JSON.stringify(saved)]]);
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  t.mock.method(globalThis, 'fetch', async () => Response.json(data));
  const store = await import(storeUrl.href + '?' + encodeURIComponent(t.name));
  assert.equal(await store.loadFullDataset(), true);
  return store;
}

test('start empty and preserve an unbuilt bench', async t => {
  const s = await load(t, { workshopLevels: { refiner: 0 } });
  assert.deepEqual(s.state.counts, {});
  assert.equal(s.state.workshopLevels.refiner, 0);
  assert.ok(s.getPlan().missing.some(row => row.item.id === 'metal_parts'));
  s.setWorkshopLevel('scrappy', 0);
  assert.equal(s.state.workshopLevels.scrappy, 1);
});

test('count shared stock once and consume it only for a completed upgrade', async t => {
  const s = await load(t);
  const id = 'electrical_components';
  const { qty, uses } = s.getPlan().materials.get(id);
  assert.ok(uses.length > 1);
  const first = uses[0];
  s.setItemCount(id, first.qty);
  assert.equal(s.getPlan().missing.find(r => r.item.id === id).missing, qty - first.qty);
  assert.equal(s.finishUpgrade(first.ws.id), false);
  assert.equal(s.state.counts[id], first.qty);
  for (const req of first.ws.levels[first.target].reqs) {
    s.setItemCount(req.itemId, req.qty + 1);
  }
  assert.equal(s.finishUpgrade(first.ws.id), true);
  assert.equal(s.state.counts[id], 1);
  s.setWorkshopLevel(first.ws.id, first.target - 1);
  assert.equal(s.state.counts[id], 1);
});

test('reserve all remaining levels and retain quest needs at max level', async t => {
  const s = await load(t);
  const item = s.findItem('apricot');
  const total = item.allWorkshopReqs.reduce((sum, r) => sum + r.qty, 0);
  assert.equal(s.getEffectiveDecision(item).needed, total);
  for (const ws of s.dataset.workshops) s.setWorkshopLevel(ws.id, ws.maxLevel);
  assert.deepEqual(s.getPlan().list, []);
  assert.equal(s.getEffectiveDecision(item).needed, 0);
  for (const i of s.dataset.items.filter(i => i.questReqs.length || i.questItem)) {
    assert.equal(s.getEffectiveDecision(i).action, 'keep');
  }
});

test('index each source once, including recipes with only one dismantling mode', async t => {
  const s = await load(t);
  for (const material of s.dataset.items) {
    const id = material.id;
    const rows = s.sourcesFor(id);
    const expected = s.dataset.items.filter(i => i.recyclesInto[id] || i.salvagesInto[id]);
    assert.deepEqual(rows.map(r => r.item.id), expected.map(i => i.id));
    for (const { item, base, field } of rows) {
      assert.equal(base, item.recyclesInto[id] || 0);
      assert.equal(field, item.salvagesInto[id] || 0);
    }
  }
});

test('keep existing levels and inventory when the former maximum of three becomes five', async t => {
  const s = await load(t, { workshopLevels: { weapon_bench: 3, refiner: 0 },
    counts: { rusted_gear: 2, magnetic_accelerator: 2, rocketeer_driver: 5, queen_reactor: 6 } });
  assert.equal(s.state.workshopLevels.refiner, 0);
  assert.equal(s.state.workshopLevels.weapon_bench, 3);
  assert.ok(s.dataset.workshops.every(w => w.cnUpgrades && w.maxLevel === 5));
  const queen = s.findItem('queen_reactor');
  assert.equal(queen.price, 13000);
  assert.equal(s.getEffectiveDecision(queen).needed, 6);
  assert.equal(s.getEffectiveDecision(s.findItem('matriarch_reactor')).needed, 8);
  assert.equal(s.finishUpgrade('weapon_bench'), true);
  assert.equal(s.state.counts.rusted_gear, 0);
  assert.equal(s.state.counts.queen_reactor, 6);
  assert.equal(s.finishUpgrade('weapon_bench'), false);
  s.setItemCount('vaporizer_regulator', 5);
  assert.equal(s.finishUpgrade('weapon_bench'), true);
  assert.equal(s.state.counts.queen_reactor, 4);
  assert.equal(s.getEffectiveDecision(queen).needed, 4);
  assert.equal(s.finishUpgrade('weapon_bench'), false);
});

test('national names keep legacy searches, driver types and adjusted unit values distinct', async t => {
  const s = await load(t);
  const hornet = s.findItem('hornet_driver');
  assert.ok(hornet.aliases.includes('大黄蜂引擎'));
  assert.ok(s.findItem('sample_cleaner').aliases.includes('样本清洁器'));
  assert.equal(s.getPlan().materials.get('hornet_driver').qty, 2);
  assert.equal(s.getPlan().materials.get('wasp_driver').qty, 5);
  assert.equal(s.findItem('chemicals').weight, 0.1);
  assert.equal(s.findItem('chemicals').valuePerKg, 500);
  assert.equal(s.findItem('bastion_cell').price, 5000);
});

test('localized equipment, blueprints and descriptions use the same names and keep previous searches', async t => {
  const s = await load(t);
  for (const [id, name, legacy] of [
    ['angled_grip_ii', '斜角握把二型', '直角握把 II'],
    ['silencer_ii', '消音器二型', '消音器 II'],
    ['lure_grenade', '诱饵手雷', '诱捕手雷'],
  ]) {
    const item = s.findItem(id);
    assert.equal(item.nameZh, name);
    assert.ok(item.aliases.includes(legacy));
    assert.equal(s.findItem(id + '_blueprint').nameZh, name + '蓝图');
  }
  assert.match(s.findItem('silencer_ii').descZh, /三连奏、生铁、叛逆、铁砧、钉机/);
  assert.ok(s.findItem('sample_cleaner').areas.includes('离巢设施'));
  assert.equal(s.findItem('hornet_driver').aliases.includes('黄蜂引擎'), false);
});
