import { zhCN, type MessageKey } from './zh-CN';

/**
 * 国际化基础：首期只发布 zh-CN。
 * 新增语言：加一份同 key 字典到 catalogs，并把 locale 加入 SupportedLocale，
 * 组件无需改动。日期/数字一律走 Intl，不手写格式。
 */
export type SupportedLocale = 'zh-CN';

const catalogs: Record<SupportedLocale, Record<MessageKey, string>> = {
  'zh-CN': zhCN,
};

let currentLocale: SupportedLocale = 'zh-CN';

export function setLocale(locale: SupportedLocale): void {
  currentLocale = locale;
  document.documentElement.lang = locale;
}

export function getLocale(): SupportedLocale {
  return currentLocale;
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  let s: string = catalogs[currentLocale][key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      s = s.replaceAll(`{${k}}`, typeof v === 'number' ? formatNumber(v) : v);
    }
  }
  return s;
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat(currentLocale).format(n);
}

/** diaryDate (YYYY-MM-DD) → 本地化长日期，如「2026年12月18日星期五」 */
export function formatDiaryDate(diaryDate: string): string {
  const [y, m, d] = diaryDate.split('-').map(Number);
  return new Intl.DateTimeFormat(currentLocale, {
    year: 'numeric', month: 'long', day: 'numeric', weekday: 'long', timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

export function formatMonthDayLong(monthDay: string): string {
  const [m, d] = monthDay.split('-').map(Number);
  return new Intl.DateTimeFormat(currentLocale, {
    month: 'long', day: 'numeric', timeZone: 'UTC',
  }).format(new Date(Date.UTC(2024, m - 1, d, 12))); // 2024 闰年，含 02-29
}

export function formatMonthName(month: number): string {
  return new Intl.DateTimeFormat(currentLocale, { month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(2024, month - 1, 1, 12)));
}

export function formatYearMonth(year: number, month: number): string {
  return new Intl.DateTimeFormat(currentLocale, {
    year: 'numeric', month: 'long', timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, month - 1, 1, 12)));
}

/** 周一到周日的短星期名 */
export function weekdayNames(): string[] {
  const fmt = new Intl.DateTimeFormat(currentLocale, { weekday: 'narrow', timeZone: 'UTC' });
  // 2024-01-01 是周一
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2024, 0, 1 + i, 12))));
}

export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat(currentLocale, { hour: '2-digit', minute: '2-digit' })
    .format(new Date(iso));
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat(currentLocale, {
    year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso));
}
