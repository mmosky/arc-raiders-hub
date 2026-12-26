const calendarUrl = 'https://arc-api.qq.com/arc-web-mp-server/mp/api/wiki/getMapEventList';
const calendarMaps = new Map([
  ['TheDam', 'dam_battlegrounds'], ['BuriedCity', 'buried_city'], ['Spaceport', 'the_spaceport'],
  ['TheBlueGate', 'the_blue_gate'], ['MountainCompound', 'stella_montis'], ['RivenTides', 'riven_tides'],
]);
const calendarKey = 'arcrun_calendar_v1';
const calendarRetry = { counting: 15 * 60000, unavailable: 5 * 60000 };
const knownMaps = new Set(calendarMaps.values());

const eventIconBase = 'https://img-cdn.arc.qq.com/arc-wiki/assets/';
// Schedules cached before icons were supported can still use the published
// files for these event IDs without discarding a valid schedule.
const previousEventIcons = new Map([
  ['cn-625752685', '637c4c8778938b74900de7dfc24baceb.png'], // 安保协议
  ['cn-1708724208', '352959f8d7a32bc43034e12151dc03cc.png'], // 四处窥探的探测器
  ['cn--275944805', '4786a7b2e95779a5ef2cfcdbb24f80ab.png'], // 寒潮
  ['cn--283381849', '3f32a4fab3ce09977a7591853f681cce.png'], // 数据猎取
  ['cn-715222444', '1ec2bf0a0c75dedf8f677dbc9fd8ff1a.png'], // 收割者
  ['cn--1418156678', 'bc69fb87b0041bb572063c7acd81ed9a.png'], // 诱导行动
  ['cn-565496095', 'b399b68f375ac8d62f0d5c898792742f.png'], // 深度探测
  ['cn-327267250', 'c5a007a671392f80ccb3afc6fb1467f9.png'], // 海滩拾荒点
  ['cn--1596769813', '20d80d31beece1e86a4921752c7d06d7.png'], // 绝境族母
  ['cn-2041491100', 'a12ebf339330ae20923ed84ee48caeac.png'], // 上锁的大门
  ['cn-2027004314', 'a1363c2a4e8786cf05846e4b8aeca412.png'], // 全域戒备
  ['cn-1360114865', '44649e84c98dbabe41614c0013d06c52.png'], // “族母”
  ['cn-1675344979', 'dd21eca8b9d2fd137ee71d4379d8f1bd.png'], // 严密排查
  ['cn--858446930', '81155df3ff847834e7ee50b15eb859d7.png'], // 信号追踪
  ['cn-774427374', '440b12fc8e92a565294dcafd718fcfcf.png'], // 绝境双王
  ['cn--607382032', '6d091696c4cdf0f8f2c6860483471475.png'], // 发射塔上的战利品
  ['cn--1860648044', '8f4c7a35d53b8ea382e0fbdea59d173d.png'], // 收获季节
  ['cn--1254576718', '3d60bbc10975d955c5bb5ac9629c03d1.png'], // 暴露的奇袭者箱
]);

function eventIconUrl(value, id) {
  if (typeof value === 'string' && value.startsWith(eventIconBase) &&
      /^[a-f0-9]{32}\.png$/.test(value.slice(eventIconBase.length))) return value;
  const previous = previousEventIcons.get(id);
  return previous ? eventIconBase + previous : '';
}

// Short explanations also work with schedules cached before the feed text was saved.
const eventGuides = new Map([
  ['安保协议', ['区域内启用友方识别，能防止接入协议的玩家互相误伤。', '断开连接的玩家仍可能攻击你。碰到陌生人，先留好退路。']],
  ['四处窥探的探测器', ['地图里会出现更多有防护的 ARC 探测器。', '想搜探测器就沿途多留意。靠近前先看周围有没有巡逻的 ARC。']],
  ['寒潮', ['地图下雪降温，在室外待久了会冻伤。这时能采到烛莓，战利品价值也更高。', '沿有建筑的路线走，提前找好下一处能进屋取暖的地方。']],
  ['数据猎取', ['搜集数据盘并带出地图。奇袭者暗门关闭，玩家间的交战不影响后续匹配。', '进图先标好常规撤离点，拿到数据盘后别在热点久留。']],
  ['收割者', ['地图上出现一台收割者，里面藏着战利品，外面有大型 ARC「女王」把守。', '只想搜物资就绕开女王。想进收割者，先和队友商量谁来吸引火力。']],
  ['诱导行动', ['往诱导器里投入 ARC 材料会引来一波波敌人，投入越多，敌人越强。', '先找掩体、补足弹药，再决定要不要继续投材料。']],
  ['深度探测', ['探针不断发出扫描脉冲。破坏探针能拿到高级物资，也会触发警报，引来大批 ARC。', '先找好掩体和撤退路线。没准备打就别碰探针。']],
  ['海滩拾荒点', ['裂潮镇的沙滩下埋着饰品和小物件，能用码头主管探测器搜寻。', '先找探测器，再沿海滩搜索。挖东西前看看岸边有没有人。']],
  ['绝境族母', ['恶劣天气里会出现强化版「族母」，比平时更难击毁。', '刚入门建议避开战场。想挑战就组队，带足弹药和治疗品。']],
  ['上锁的大门', ['蓝门部分区域被封锁，要集齐 4 张钥匙卡才能打开。可用撤离点变少，奇袭者暗门关闭。', '先确认能从哪里撤离，再决定要不要花时间找卡。']],
  ['全域戒备', ['特殊告密者、空中巡逻队和更多大型 ARC 出动，搜残骸能拿到更值钱的战利品。', '多走有遮挡的路线，搜残骸前先看头顶有没有巡逻队。']],
  ['族母', ['大型 ARC「族母」出现在地图上，还有其他 ARC 保护它。', '不准备打首领就绕开它的活动区，别在附近空地停留。']],
  ['严密排查', ['成群的勘测师和汽化者在搜索物资。普通战利品价值降低，ARC 掉落增多。', '想搜 ARC 残骸可以来这场。只想翻箱子的话，换一场更合适。']],
  ['信号追踪', ['可以搜索探测设备箱，用简易信号装置模拟信号，把 ARC 引过来。', '使用装置前先找好能躲藏的位置，别在空地上引怪。']],
  ['绝境双王', ['强化版「女王」和「族母」同时出现在恶劣天气里。', '新手先绕开两只首领。去撤离点时也要避开它们的交战区。']],
  ['发射塔上的战利品', ['发射塔被封锁，塔顶藏有战利品，附近的 ARC 防守更严。', '上塔前先规划下塔和撤离的路线，留够回程时间。']],
  ['收获季节', ['野外的植物和水果比平时更多，适合采集食物。', '缺水果就沿果树和灌木搜索，先留够升级废品仔需要的数量。']],
  ['暴露的奇袭者箱', ['风暴让藏起来的奇袭者箱露了出来。箱子暴露太久会爆炸。', '发现箱子先判断能不能安全靠近，来不及搜就拉开距离。']],
  ['干扰试验', ['激活干扰装置，推进试验可解锁空投奖励。ARC 残骸消失更快，材料掉落也更少。', '带足补给，趁安全的间隙及时搜残骸。']],
  ['夜间奇袭', ['夜晚光线很暗，室内和路口更难看清敌人。', '先确认撤离点，进屋前听脚步声，过门时留意埋伏。']],
  ['电磁风暴', ['雷暴会让露天行进更危险，雷击可能伤到你。', '尽量沿建筑走，听到雷声就近找掩体。']],
  ['隐藏地堡', ['太空港有一座封闭的地下设施，需要先解除封锁才能进入。', '进地堡前先看剩余时间，给返回地面和撤离留足时间。']],
  ['繁花盛放', ['地图上有更多装着水果的果篮，适合收集食物。', '沿路和进屋时多留意果篮，升级废品仔需要的水果先留好。']],
]);

function eventText(value, limit) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, limit) : '';
}

export function eventHelp(entry) {
  const guide = eventGuides.get(entry.nameZh.replace(/^[“"]|[”"]$/g, ''));
  if (guide) return guide;
  const points = entry.highlights?.join(' · ');
  if (entry.description) return [entry.description, points || ''];
  return [points || '暂时没有这场事件的详细规则，请查看游戏内的事件说明。', ''];
}

function validateEntries(rows, now) {
  const entries = new Map();
  for (const row of rows) {
    const { id, mapId, nameZh, startTime, endTime } = row || {};
    if (!knownMaps.has(mapId) || typeof id !== 'string' || !/^cn--?\d{1,20}$/.test(id) ||
        typeof nameZh !== 'string' || !nameZh.trim() || nameZh.length > 60 ||
        !Number.isSafeInteger(startTime) || !Number.isSafeInteger(endTime) ||
        startTime >= endTime || endTime <= now || endTime - startTime > 86400000 ||
        startTime > now + 2 * 86400000) continue;
    const entry = { id, mapId, nameZh: nameZh.trim(), startTime, endTime };
    const icon = eventIconUrl(row.icon, id);
    if (icon) entry.icon = icon;
    const description = eventText(row.description, 180);
    if (description) entry.description = description;
    if (Array.isArray(row.highlights)) {
      const highlights = row.highlights.slice(0, 3).map(text => eventText(text, 40)).filter(Boolean);
      if (highlights.length) entry.highlights = highlights;
    }
    entries.set([id, mapId, startTime].join('/'), entry);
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
    description: row?.eventDescription, highlights: row?.eventHighlights, icon: row?.eventIcon,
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
