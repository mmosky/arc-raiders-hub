import { readData, validate } from '../scripts/validate-data.mjs';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

const data = readData(new URL('../data/generated-data.json', import.meta.url));

test('current data', () => validate(data, data));
for (const [name, edit] of Object.entries({
  'unknown icon host': d => { d.items[0].image = 'https://images.example/icon.png'; },
  'insecure icon URL': d => { d.items[0].image = 'http://cdn.arctracker.io/items/icon.png'; },
  'missing items': d => {
    d.items.length = Math.floor(d.items.length / 2);
    d.meta.stats.items = d.items.length;
  },
  'duplicate id': d => { d.items[1].id = d.items[0].id; },
  'reserved key': d => { d.items[0].id = 'constructor'; },
  'invalid price': d => { d.items[0].price = -1; },
  'invalid stack': d => { d.items[0].stackSize = -1; },
  'unknown recycle output': d => { d.items[0].recyclesInto.missing_item_id = 1; },
  'invalid field yield': d => { d.items[0].salvagesInto.assorted_seeds = '3'; },
  'unknown recipe material': d => { d.items[0].recipe.missing_item_id = 2; },
  'invalid quest quantity': d => { d.items[0].questReqs = [{ questName: 'Quest', qty: -1 }]; },
  'unknown map item': d => { d.maps[0].finds = [{ spot: 'Spot', items: ['missing_item_id'] }]; },
  'unknown drop': d => { d.bots[0].dropIds.push('missing_item_id'); },
  'bad event map': d => { d.eventTips[0].mapId = 'missing'; },
  'missing level': d => { delete d.workshops[0].levels[3]; },
  'stale material totals': d => { d.workshops[0].levels[2].reqs[0].qty++; },
  'stale resale value': d => { d.items[0].recycleValue++; },
  'invalid alias': d => { d.items[0].aliases = [false]; },
  'unknown material': d => { Object.values(d.workshops[0].levels)[0].reqs[0].itemId = 'missing_material_id'; },
  'invalid bot XP': d => { d.bots[0].destroyXp = 'unknown'; },
  'invalid loot XP': d => { d.bots[0].lootXp = -1; },
  'missing loot XP': d => { delete d.bots[0].lootXp; },
  'mismatched ARC photo': d => { d.bots[0].image = './assets/bots/' + d.bots[1].id + '.webp'; },
  'unsafe ARC photo': d => { d.bots[0].image = './assets/bots/../../secret.webp'; },
  'local photo outside ARC': d => { d.items[0].image = './assets/bots/' + d.items[0].id + '.webp'; },
})) {
  test('reject ' + name, () => {
    const candidate = structuredClone(data);
    edit(candidate);
    assert.throws(() => validate(candidate, data), /Invalid game data/);
  });
}
