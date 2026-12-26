import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calendarWindow, eventHelp, getCalendar, parseCalendar, queryCalendar } from '../assets/js/events.js';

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

const iconBase = 'https://img-cdn.arc.qq.com/arc-wiki/assets/';
const sampleIcon = iconBase + 'a'.repeat(32) + '.png';

test('calendar accepts only official event icons and ignores full-size artwork', () => {
  const [valid] = parseCalendar(schedule({ ...row, eventIcon: sampleIcon }), now);
  assert.equal(valid.icon, sampleIcon);
  for (const eventIcon of [undefined, 42, {}, 'data:image/png;base64,AA==',
    sampleIcon.replace('https:', 'http:'), sampleIcon.replace('qq.com/', 'qq.com.example.org/'),
    sampleIcon.replace('/assets/', '/other/'), sampleIcon.replace('.png', '.svg'),
    sampleIcon + '?query', sampleIcon + '#fragment', iconBase + '../image.png']) {
    const [entry] = parseCalendar(schedule({ ...row, eventIcon, eventImage: sampleIcon }), now);
    assert.equal(entry.icon, undefined);
    assert.equal(entry.nameZh, row.eventName);
  }
});

test('reuse verified icon URLs and revalidate saved values without querying again', async t => {
  const { cache, fetch, at } = mockCalendar(t, () => Response.json(schedule({ ...row, eventIcon: sampleIcon })));
  const first = await getCalendar();
  at(now + hour / 2);
  assert.equal((await getCalendar()).entries[0].icon, sampleIcon);
  const key = [...cache.keys()][0];
  first.entries[0].icon = 'https://example.org/image.png';
  cache.set(key, JSON.stringify(first));
  assert.equal((await getCalendar()).entries[0].icon, undefined);
  assert.equal(fetch.mock.callCount(), 1);
});

test('resolve an older schedule by event ID, preferring any new official icon', async t => {
  const cold = { ...row, eventId: '-275944805', eventName: '寒潮', eventIcon: sampleIcon };
  const { cache, fetch, at } = mockCalendar(t, () => Response.json(schedule(cold)));
  const first = await getCalendar();
  assert.equal(first.entries[0].icon, sampleIcon);
  delete first.entries[0].icon;
  cache.set([...cache.keys()][0], JSON.stringify(first));
  at(now + hour / 2);
  const saved = await getCalendar();
  assert.ok(saved.entries[0].icon.startsWith(iconBase));
  assert.notEqual(saved.entries[0].icon, sampleIcon);
  assert.equal(saved.expiresAt, first.expiresAt);
  assert.equal(fetch.mock.callCount(), 1);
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

test('older schedules still explain mechanics and give a concrete suggestion for beginners', () => {
  const examples = ['安保协议', '四处窥探的探测器', '寒潮', '数据猎取', '收割者', '诱导行动',
    '深度探测', '海滩拾荒点', '绝境族母', '上锁的大门', '全域戒备', '“族母”', '严密排查',
    '信号追踪', '绝境双王', '发射塔上的战利品', '收获季节', '暴露的奇袭者箱',
    '干扰试验', '繁花盛放', '夜间奇袭', '隐藏地堡', '电磁风暴'];
  for (const nameZh of examples) {
    const [description, advice] = eventHelp({ nameZh });
    assert.ok(description.length && advice.length, nameZh);
  }
  assert.match(eventHelp({ nameZh: '深度探测' })[0], /警报/);
  assert.match(eventHelp({ nameZh: '数据猎取' })[0], /暗门关闭/);
  assert.deepEqual(eventHelp({ nameZh: '“族母”' }), eventHelp({ nameZh: '族母' }));
});

test('new events fall back to bounded official text, including after a cache hit', async t => {
  const sample = {
    ...row, eventDescription: '  新事件\n的说明  ', eventHighlights: [' 要点一 ', '要点二'],
    eventImage: 'unused', eventIcon: 'unused',
  };
  const { fetch, at, cache } = mockCalendar(t, () => Response.json(schedule(sample)));
  for (const offset of [0, hour / 2]) {
    at(now + offset);
    const { entries } = await getCalendar();
    assert.deepEqual(eventHelp(entries[0]), ['新事件 的说明', '要点一 · 要点二']);
  }
  assert.equal(fetch.mock.callCount(), 1);
  assert.doesNotMatch([...cache.values()][0], /unused/);
  const [limited] = parseCalendar(schedule({
    ...sample, eventDescription: '长'.repeat(300), eventHighlights: ['长'.repeat(90), null, {}, 'ignored'],
  }), now);
  assert.equal(limited.description.length, 180);
  assert.deepEqual(limited.highlights, ['长'.repeat(40)]);
  const [plain] = parseCalendar(schedule({ ...sample, eventDescription: {}, eventHighlights: 'broken' }), now);
  assert.match(eventHelp(plain)[0], /游戏内/);
});
