/**
 * When the bell rings by itself. Pure functions, no I/O.
 * - 108 = 12 months + 24 solar terms + 72 pentads; rung at New Year and Spring Festival midnight
 *   in the traditional "18 quick, 18 slow, 18 even, twice" order.
 * - Solar-term days and lunar festivals lend their name to every bell of that day.
 * - Dawn (05:00) and dusk (19:00) bells ring one 18-stroke round; solar terms ring 24 at the exact moment.
 */
const HOUR = 3600e3;
const TERMS = ["春分", "清明", "谷雨", "立夏", "小满", "芒种", "夏至", "小暑", "大暑", "立秋", "处暑", "白露", "秋分", "寒露", "霜降", "立冬", "小雪", "大雪", "冬至", "小寒", "大寒", "立春", "雨水", "惊蛰"];
const SHICHEN = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
const sin = (deg) => Math.sin((deg * Math.PI) / 180);
const cos = (deg) => Math.cos((deg * Math.PI) / 180);

/** Apparent solar longitude in degrees (Meeus, Astronomical Formulae; ~arcsecond-level). */
export function solarLongitude(ms) {
  const T = (ms / 864e5 + 25567.5 + 70 / 86400) / 36525; // centuries from 1900 Jan 0.5 TT
  const M = 358.47583 + 35999.04975 * T - 0.00015 * T * T;
  const L = 279.69668 + 36000.76892 * T + 0.0003025 * T * T
    + (1.91946 - 0.004789 * T) * sin(M) + (0.020094 - 0.0001 * T) * sin(2 * M) + 0.000293 * sin(3 * M)
    + 0.00134 * cos(153.23 + 22518.7541 * T) + 0.00154 * cos(216.57 + 45037.5082 * T)
    + 0.002 * cos(312.69 + 32964.3577 * T) + 0.00179 * sin(350.74 + 445267.1142 * T) + 0.00178 * sin(231.19 + 20.2 * T)
    - 0.00569 - 0.00479 * sin(259.18 - 1934.142 * T);
  return ((L % 360) + 360) % 360;
}

/** The first solar term strictly after `ms`: {at, name}. */
export function nextSolarTerm(ms) {
  // One second of slack keeps rounding from returning the term that has just begun.
  const index = (Math.floor(solarLongitude(ms + 1000) / 15) + 1) % 24, target = index * 15;
  const gap = (t) => ((target - solarLongitude(t) + 540) % 360) - 180;
  let t = ms;
  for (let i = 0; i < 8; i++) t += (gap(t) / 360) * 365.2422 * 864e5;
  return { at: Math.round(t), name: TERMS[index] };
}

// The Feb 2027 new moon falls at 23:56 Beijing time; ICU rounds it past midnight and starts the
// month a day late. Official first day: 2027-02-06 (30-day month).
const LUNATION_FIXES = [{ start: [2027, 1, 6], days: 30, month: "1" }];
let lunarFormat;
/** Lunar month/day for a local date, or null where the Chinese calendar is unavailable. */
export function lunarDate(date) {
  for (const { start, days, month } of LUNATION_FIXES) {
    const day = Math.round((new Date(date.getFullYear(), date.getMonth(), date.getDate()) - new Date(...start)) / 864e5);
    if (day >= 0 && day < days) return { month, day: day + 1 };
  }
  try {
    lunarFormat ||= new Intl.DateTimeFormat("en-u-ca-chinese", { month: "numeric", day: "numeric" });
    const parts = Object.fromEntries(lunarFormat.formatToParts(date).map((p) => [p.type, p.value]));
    return { month: parts.month, day: Number(parts.day) };
  } catch {
    return null;
  }
}

const FESTIVALS = { "1-15": "元宵", "2-2": "龙抬头", "4-8": "浴佛节", "5-5": "端午", "7-7": "七夕", "8-15": "中秋", "9-9": "重阳", "12-8": "腊八" };

/** The festival or solar term a local date is known by, or "". */
export function dayName(date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate()), end = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
  const lunar = lunarDate(date), eve = lunarDate(end), term = nextSolarTerm(start.getTime() - 1);
  if (eve?.month === "1" && eve.day === 1) return "除夕";
  if (lunar?.month === "1" && lunar.day === 1) return "春节";
  return FESTIVALS[`${lunar?.month}-${lunar?.day}`] || (term.at < end.getTime() ? term.name : "");
}

/** What a given local whole hour should ring. */
export function hourEvent(date) {
  const h = date.getHours(), lunar = lunarDate(date);
  if (h === 0 && date.getMonth() === 0 && date.getDate() === 1) return { name: `${date.getFullYear()} 新年钟声`, strikes: 108, blessing: "辞旧迎新，岁岁平安" };
  if (h === 0 && lunar?.month === "1" && lunar.day === 1) return { name: "春节 · 除夕钟声", strikes: 108, blessing: "爆竹声中一岁除" };
  const special = dayName(date), day = special ? `${special} · ` : "", holy = day || (lunar?.day === 1 ? "初一 · " : lunar?.day === 15 ? "十五 · " : "");
  if (h === 5) return { name: `${holy}晨钟`, strikes: 18, blessing: "晨钟破晓，万象更新" };
  if (h === 19) return { name: `${holy}暮钟`, strikes: 18, blessing: "暮钟归心，阖家安宁" };
  const branch = SHICHEN[Math.floor(((h + 1) % 24) / 2)];
  return h % 2 ? { name: `${day}${branch}时`, strikes: 3, blessing: `${branch}时已至，平安喜乐` } : { name: `${day}${h}:00 整点`, strikes: 1, blessing: "钟声一响，烦恼清" };
}

/** Next automatic ringing after `now` (ms): {at, name, strikes, blessing}. */
export function nextRinging(now) {
  // Subtract instead of setMinutes(): that would jump back an hour when daylight saving ends.
  const d = new Date(now), into = d.getMinutes() * 6e4 + d.getSeconds() * 1000 + d.getMilliseconds();
  const at = now - into + HOUR, term = nextSolarTerm(now);
  if (term.at < at) return { at: term.at, name: `今日${term.name}`, strikes: 24, blessing: `${term.name}到，顺时纳福` };
  return { at, ...hourEvent(new Date(at)) };
}

/** Seconds to wait after stroke `i` of `total`: quick / slow / even rounds of 18. */
export function strokeGap(i, total, name = "") {
  if (total <= 3) return 4.5;
  const rounds = total === 108 ? [2.4, 5.2, 3.6] : null;
  if (rounds) return rounds[Math.floor(i / 18) % 3];
  const u = i / Math.max(1, total - 1); // dawn: quick → slow; dusk: slow → quick
  return name.includes("暮") ? 5 - u * 2.4 : 2.6 + u * 2.4;
}
