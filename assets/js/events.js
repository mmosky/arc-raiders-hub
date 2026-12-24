const calendarUrl = 'https://arc-api.qq.com/arc-web-mp-server/mp/api/wiki/getMapEventList';
const calendarMaps = new Map([
  ['TheDam', 'dam_battlegrounds'], ['BuriedCity', 'buried_city'], ['Spaceport', 'the_spaceport'],
  ['TheBlueGate', 'the_blue_gate'], ['MountainCompound', 'stella_montis'], ['RivenTides', 'riven_tides'],
]);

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
  const entries = new Map();
  for (const row of [...data.ongoing, ...data.upcoming]) {
    const { eventId, eventName, startTime, endTime } = row || {};
    const mapId = calendarMaps.get(row?.mapId);
    if (!mapId || typeof eventId !== 'string' || !/^-?\d{1,20}$/.test(eventId) ||
        typeof eventName !== 'string' || !eventName.trim() || eventName.length > 60 ||
        !Number.isSafeInteger(startTime) || !Number.isSafeInteger(endTime) ||
        startTime >= endTime || endTime <= now || endTime - startTime > 86400000 ||
        startTime > now + 2 * 86400000) continue;
    const key = [eventId, mapId, startTime].join('/');
    entries.set(key, { id: 'cn-' + eventId, mapId, nameZh: eventName.trim(), startTime, endTime });
  }
  if (!entries.size) throw new Error('暂无有效场次');
  return [...entries.values()].sort((a, b) => a.startTime - b.startTime || a.endTime - b.endTime);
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

export function calendarWindow(entries, now) {
  const active = entries.filter(e => e.startTime <= now && e.endTime > now);
  const upcoming = entries.filter(e => e.startTime > now);
  const next = upcoming.filter(e => e.startTime === upcoming[0].startTime);
  return { active, next, upcoming };
}
