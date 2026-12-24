import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarWindow, parseCalendar, queryCalendar } from '../assets/js/events.js';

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
