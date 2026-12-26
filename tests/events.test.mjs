import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarWindow, getCalendar, parseCalendar, queryCalendar } from '../assets/js/events.js';

const now = Date.UTC(2026, 11, 21, 16);
const hour = 3600000;
const row = { eventId: '-21', eventName: '测试', mapId: 'TheDam', startTime: now, endTime: now + hour };
const schedule = (...upcoming) => ({ code: 0, data: { serverTime: now - 30000, voteCounting: false,
  ongoing: [{ ...row, startTime: now - hour, endTime: now }], upcoming } });

test('reclassify cached events across midnight, preserving simultaneous maps and removing repeats', () => {
  const entries = parseCalendar(schedule({ ...row, startTime: now + hour, endTime: now + 2 * hour },
    row, row, { ...row, mapId: 'MountainCompound' }), now);
  const { active, next } = calendarWindow(entries, now);
  assert.deepEqual(active.map(e => e.mapId), ['dam_battlegrounds', 'stella_montis']);
  assert.equal(next.length, 1);
  assert.equal(next[0].startTime, now + hour);
  assert.equal(calendarWindow(entries, now + hour).active.length, 1);
  assert.equal(calendarWindow(entries, now + 2 * hour).active.length, 0);
});

test('vote counting pauses the calendar without treating it as a failed request', () => {
  const vote = schedule(row);
  vote.data.voteCounting = true;
  assert.deepEqual(parseCalendar(vote, now), []);
  vote.data.ongoing = [];
  vote.data.upcoming = [];
  assert.deepEqual(parseCalendar(vote, now), []);
  assert.throws(() => parseCalendar(vote, now + 300000));
});

test('reject stale data, missing status, invalid map or interval and unavailable schedules', () => {
  const unknown = schedule(row);
  delete unknown.data.voteCounting;
  for (const invalid of [null, { code: 1 }, schedule(), unknown, schedule({ ...row, startTime: '0' }),
    schedule({ ...row, mapId: 'unknown' }), schedule({ ...row, endTime: now }),
    schedule({ ...row, eventId: 'bad id' })]) {
    assert.throws(() => parseCalendar(invalid, now));
  }
  assert.throws(() => parseCalendar(schedule(row), now + 300000));
});

test('calendar access uses one credential-free GET and fails closed on upstream errors', async t => {
  const get = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 503 }));
  await assert.rejects(queryCalendar);
  assert.equal(get.mock.callCount(), 1);
  const [url, init] = get.mock.calls[0].arguments;
  assert.equal(new URL(url).origin, 'https://arc-api.qq.com');
  assert.equal(new URL(url).search, '');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.referrerPolicy, 'no-referrer');
  assert.equal(init.redirect, 'error');
});

function mockCalendar(t, response) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const cache = new Map();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => cache.get(key) ?? null, setItem: (key, value) => cache.set(key, value),
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  let time = now;
  t.mock.method(Date, 'now', () => time);
  const fetch = t.mock.method(globalThis, 'fetch', async () => response(time));
  return { cache, fetch, at: value => { time = value; } };
}

test('reuse a sanitized schedule through slot changes and refresh exactly at its last end', async t => {
  const { cache, fetch, at } = mockCalendar(t, time => Response.json({
    code: 0, data: { serverTime: time, voteCounting: false,
      ongoing: [{ ...row, startTime: time, endTime: time + hour, extra: 'ignored' }],
      upcoming: [{ ...row, startTime: time + hour, endTime: time + 3 * hour },
        { ...row, startTime: time + 2 * hour, endTime: time + 2.5 * hour }] },
  }));
  const first = await getCalendar();
  assert.equal(first.expiresAt, now + 3 * hour);
  assert.equal(cache.size, 1);
  assert.doesNotMatch([...cache.values()][0], /extra|ignored/);
  at(now + hour);
  const cached = await getCalendar();
  assert.deepEqual(cached, first);
  assert.equal(calendarWindow(cached.entries, Date.now()).active[0].startTime, now + hour);
  at(first.expiresAt - 1);
  assert.deepEqual(await getCalendar(), first);
  assert.equal(fetch.mock.callCount(), 1);
  at(first.expiresAt);
  assert.equal((await getCalendar()).loadedAt, first.expiresAt);
  assert.equal(fetch.mock.callCount(), 2);
});

test('concurrent reads share a single request where cross-tab locks are supported',
  { skip: !globalThis.navigator?.locks }, async t => {
    const { fetch } = mockCalendar(t, () => Response.json(schedule(row)));
    const results = await Promise.all([getCalendar(), getCalendar(), getCalendar()]);
    assert.equal(fetch.mock.callCount(), 1);
    for (const saved of results) assert.equal(saved.status, 'ready');
  });

test('vote counting and failures survive reloads with bounded retry times', async t => {
  const { fetch, at } = mockCalendar(t, time => {
    if (time === now) return Response.json({ code: 0, data: { serverTime: time, voteCounting: true, ongoing: [], upcoming: [] } });
    throw new Error('offline');
  });
  const paused = await getCalendar();
  assert.equal(paused.status, 'counting');
  at(now + 15 * 60000 - 1);
  assert.deepEqual(await getCalendar(), paused);
  assert.equal(fetch.mock.callCount(), 1);
  at(now + 15 * 60000);
  const offline = await getCalendar();
  assert.equal(offline.status, 'unavailable');
  at(now + 20 * 60000 - 1);
  assert.deepEqual(await getCalendar(), offline);
  assert.equal(fetch.mock.callCount(), 2);
  at(now + 20 * 60000);
  await getCalendar();
  assert.equal(fetch.mock.callCount(), 3);
});

test('reject malformed or future cache data, and ignore an extended expiry field', async t => {
  const { fetch, cache, at } = mockCalendar(t, () => Response.json(schedule(row)));
  const good = await getCalendar();
  const key = [...cache.keys()][0];
  for (const bad of ['{', JSON.stringify({ ...good, loadedAt: now + hour }),
    JSON.stringify({ ...good, entries: [{ ...good.entries[0], mapId: 'unknown' }] })]) {
    cache.set(key, bad);
    assert.deepEqual(await getCalendar(), good);
  }
  assert.equal(fetch.mock.callCount(), 4);
  cache.set(key, JSON.stringify({ ...good, expiresAt: now + 100 * hour }));
  at(now + hour);
  assert.equal((await getCalendar()).status, 'unavailable');
  assert.equal(fetch.mock.callCount(), 5);
});
