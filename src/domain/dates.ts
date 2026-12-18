/** 日期纯函数：366 索引、闰年、时区安全的本地日历日期。 */

export const DAYS_IN_MONTH_LEAP = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return DAYS_IN_MONTH_LEAP[month - 1];
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function monthDayOf(month: number, day: number): string {
  return `${pad2(month)}-${pad2(day)}`;
}

export function diaryDateOf(year: number, month: number, day: number): string {
  return `${year}-${monthDayOf(month, day)}`;
}

/** 366 个 MM-DD，恒含 02-29，顺序即年内顺序。 */
export function allMonthDays366(): string[] {
  const out: string[] = [];
  for (let m = 1; m <= 12; m++) {
    for (let d = 1; d <= DAYS_IN_MONTH_LEAP[m - 1]; d++) out.push(monthDayOf(m, d));
  }
  return out;
}

/** MM-DD 在 366 索引中的序号（0..365），非法返回 -1。 */
export function index366(monthDay: string): number {
  const m = /^(\d{2})-(\d{2})$/.exec(monthDay);
  if (!m) return -1;
  const month = Number(m[1]);
  const day = Number(m[2]);
  if (month < 1 || month > 12 || day < 1 || day > DAYS_IN_MONTH_LEAP[month - 1]) return -1;
  let idx = day - 1;
  for (let i = 1; i < month; i++) idx += DAYS_IN_MONTH_LEAP[i - 1];
  return idx;
}

export interface ParsedDate { year: number; month: number; day: number; monthDay: string }

export function parseDiaryDate(s: string): ParsedDate | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day, monthDay: monthDayOf(month, day) };
}

export function isValidDiaryDate(s: string): boolean {
  return parseDiaryDate(s) !== null;
}

/**
 * 某时区下的「今天」日历日期。用 Intl 取时区内的年月日，
 * 避免 UTC 转换在跨时区时把日期挪走一天。
 */
export function todayInTimezone(timeZone: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function localTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

export function todayLocal(now: Date = new Date()): string {
  return todayInTimezone(localTimezone(), now);
}

/** 星期几 0=周日。用 UTC 正午构造，避免时区偏移影响。 */
export function weekdayOf(diaryDate: string): number {
  const p = parseDiaryDate(diaryDate);
  if (!p) return 0;
  return new Date(Date.UTC(p.year, p.month - 1, p.day, 12)).getUTCDay();
}

export function shiftDate(diaryDate: string, deltaDays: number): string {
  const p = parseDiaryDate(diaryDate);
  if (!p) return diaryDate;
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + deltaDays, 12));
  return diaryDateOf(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** 月历网格：返回 6 行 × 7 列的 diaryDate（含相邻月填充），周一为首列。 */
export function monthGrid(year: number, month: number): string[] {
  const firstWeekday = weekdayOf(diaryDateOf(year, month, 1)); // 0=Sun
  const lead = (firstWeekday + 6) % 7; // 周一首列需要的填充天数
  const start = shiftDate(diaryDateOf(year, month, 1), -lead);
  return Array.from({ length: 42 }, (_, i) => shiftDate(start, i));
}
