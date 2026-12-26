import assert from 'node:assert/strict';
import { test } from 'node:test';
import { moveTile, normalizeOrder } from '../assets/js/home.js';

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
