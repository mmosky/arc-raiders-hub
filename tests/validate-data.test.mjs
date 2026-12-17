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
  'bad event': d => { d.eventSchedules[0].cycleMinutes = 0; },
  'unknown material': d => { Object.values(d.workshops[0].levels)[0].reqs[0].itemId = 'missing_material_id'; },
  'invalid bot XP': d => { d.bots[0].destroyXp = 'unknown'; },
})) {
  test('reject ' + name, () => {
    const candidate = structuredClone(data);
    edit(candidate);
    assert.throws(() => validate(candidate, data), /Invalid game data/);
  });
}
