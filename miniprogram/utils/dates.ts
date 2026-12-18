// @ts-nocheck
const pad = (n) => String(n).padStart(2, '0');
function toKey(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function todayKey() { return toKey(new Date()); }
function parseKey(key) { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); }
function addDays(key, n) { const d = parseKey(key); d.setDate(d.getDate() + n); return toKey(d); }
function monthDayOf(key) { return key.slice(5); }
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; // 366 索引恒含 02-29
function allMonthDays() {
  const out = [];
  MONTH_DAYS.forEach((days, i) => {
    for (let d = 1; d <= days; d++) out.push(`${pad(i + 1)}-${pad(d)}`);
  });
  return out;
}
export { pad, todayKey, parseKey, addDays, monthDayOf, allMonthDays, MONTH_DAYS };
