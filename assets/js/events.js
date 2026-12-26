const calendarUrl = 'https://arc-api.qq.com/arc-web-mp-server/mp/api/wiki/getMapEventList';
const calendarMaps = new Map([
  ['TheDam', 'dam_battlegrounds'], ['BuriedCity', 'buried_city'], ['Spaceport', 'the_spaceport'],
  ['TheBlueGate', 'the_blue_gate'], ['MountainCompound', 'stella_montis'], ['RivenTides', 'riven_tides'],
]);
const calendarKey = 'arcrun_calendar_v1';
const calendarRetry = { counting: 15 * 60000, unavailable: 5 * 60000 };
const knownMaps = new Set(calendarMaps.values());

function validateEntries(rows, now) {
  const entries = new Map();
  for (const row of rows) {
    const { id, mapId, nameZh, startTime, endTime } = row || {};
    if (!knownMaps.has(mapId) || typeof id !== 'string' || !/^cn--?\d{1,20}$/.test(id) ||
        typeof nameZh !== 'string' || !nameZh.trim() || nameZh.length > 60 ||
        !Number.isSafeInteger(startTime) || !Number.isSafeInteger(endTime) ||
        startTime >= endTime || endTime <= now || endTime - startTime > 86400000 ||
        startTime > now + 2 * 86400000) continue;
    entries.set([id, mapId, startTime].join('/'), { id, mapId, nameZh: nameZh.trim(), startTime, endTime });
  }
  if (!entries.size) throw new Error('暂无有效场次');
  return [...entries.values()].sort((a, b) => a.startTime - b.startTime || a.endTime - b.endTime);
}

// The feed may be cached across an hour boundary. Use the absolute times, not the bucket names.
export function parseCalendar(payload, now = Date.now()) {
  const data = payload?.data;
  if (payload?.code !== 0 || !Number.isSafeInteger(data?.serverTime) ||
      Math.abs(data.serverTime - now) > 5 * 60000 || typeof data.voteCounting !== 'boolean' ||
      !Array.isArray(data.ongoing) || !Array.isArray(data.upcoming) ||
      data.ongoing.length + data.upcoming.length > 500) {
    throw new Error('排期暂不可用');
  }
  // 结票期间官方暂停公布场次，不应显示旧的倒计时。
  if (data.voteCounting) return [];
  return validateEntries([...data.ongoing, ...data.upcoming].map(row => ({
    id: typeof row?.eventId === 'string' ? 'cn-' + row.eventId : '',
    mapId: calendarMaps.get(row?.mapId), nameZh: row?.eventName,
    startTime: row?.startTime, endTime: row?.endTime,
  })), now);
}

export async function queryCalendar() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(calendarUrl, {
      credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error', signal: controller.signal,
    });
    if (!response.ok) throw new Error('查询失败');
    return parseCalendar(await response.json());
  } finally {
    clearTimeout(timer);
  }
}

// Only a new response needs a fresh server timestamp. Cached schedules have
// absolute times, so opening the page never extends their lifetime.
function calendarSnapshot(status, entries, loadedAt) {
  const expiresAt = entries.length ? Math.max(...entries.map(e => e.endTime)) : loadedAt + calendarRetry[status];
  return { status, entries, loadedAt, expiresAt };
}

function readCalendar(now) {
  try {
    const { status, entries, loadedAt } = JSON.parse(localStorage.getItem(calendarKey));
    if (!Number.isSafeInteger(loadedAt) || loadedAt > now || !Array.isArray(entries) || entries.length > 500) return;
    if (status === 'ready') {
      const valid = validateEntries(entries, loadedAt);
      if (valid.length !== entries.length) return;
      const saved = calendarSnapshot(status, valid, loadedAt);
      if (now < saved.expiresAt) return saved;
    } else if (typeof status === 'string' && Object.hasOwn(calendarRetry, status) && !entries.length && now < loadedAt + calendarRetry[status]) {
      return calendarSnapshot(status, [], loadedAt);
    }
  } catch { /* 空缓存、数据损坏或浏览器禁用了存储 */ }
}

async function refreshCalendar() {
  // A different tab may have refreshed the schedule while we waited for the lock.
  const saved = readCalendar(Date.now());
  if (saved) return saved;
  let snapshot;
  try {
    const entries = await queryCalendar();
    snapshot = calendarSnapshot(entries.length ? 'ready' : 'counting', entries, Date.now());
  } catch {
    snapshot = calendarSnapshot('unavailable', [], Date.now());
  }
  try {
    localStorage.setItem(calendarKey, JSON.stringify(snapshot));
  } catch { /* 存储不可用时，页面仍可复用内存中的排期 */ }
  return snapshot;
}

export async function getCalendar() {
  const saved = readCalendar(Date.now());
  if (saved) return saved;
  try {
    if (globalThis.navigator?.locks) return await navigator.locks.request(calendarKey, refreshCalendar);
  } catch { /* 部分隐私模式禁用跨标签页锁 */ }
  return refreshCalendar();
}

export function calendarWindow(entries, now) {
  const active = entries.filter(e => e.startTime <= now && e.endTime > now);
  const upcoming = entries.filter(e => e.startTime > now);
  const next = upcoming.filter(e => e.startTime === upcoming[0].startTime);
  return { active, next, upcoming };
}
