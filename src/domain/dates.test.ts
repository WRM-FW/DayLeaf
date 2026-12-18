import { describe, expect, it } from 'vitest';
import {
  allMonthDays366, daysInMonth, index366, isLeapYear, isValidDiaryDate,
  monthGrid, shiftDate, todayInTimezone, weekdayOf,
} from './dates';

describe('366 索引', () => {
  it('恒为 366 个且含 02-29', () => {
    const all = allMonthDays366();
    expect(all).toHaveLength(366);
    expect(all).toContain('02-29');
    expect(new Set(all).size).toBe(366);
    expect(all[0]).toBe('01-01');
    expect(all[365]).toBe('12-31');
  });
  it('index366 顺序正确', () => {
    expect(index366('01-01')).toBe(0);
    expect(index366('02-29')).toBe(59);
    expect(index366('03-01')).toBe(60);
    expect(index366('12-31')).toBe(365);
    expect(index366('02-30')).toBe(-1);
    expect(index366('13-01')).toBe(-1);
  });
});

describe('闰年与日期合法性', () => {
  it('闰年判定', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2026)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(2100)).toBe(false);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
  });
  it('2 月 29 日仅闰年合法', () => {
    expect(isValidDiaryDate('2024-02-29')).toBe(true);
    expect(isValidDiaryDate('2026-02-29')).toBe(false);
    expect(isValidDiaryDate('2026-04-31')).toBe(false);
  });
});

describe('时区', () => {
  it('同一时刻不同时区可为不同日历日期', () => {
    const instant = new Date('2026-12-18T16:30:00Z'); // 北京 12-19 00:30，纽约 12-18 11:30
    expect(todayInTimezone('Asia/Shanghai', instant)).toBe('2026-12-19');
    expect(todayInTimezone('America/New_York', instant)).toBe('2026-12-18');
    expect(todayInTimezone('UTC', instant)).toBe('2026-12-18');
  });
});

describe('日历网格与平移', () => {
  it('monthGrid 42 格、周一首列', () => {
    const grid = monthGrid(2026, 12); // 2026-12-01 周二
    expect(grid).toHaveLength(42);
    expect(grid[0]).toBe('2026-11-30');
    expect(weekdayOf(grid[0])).toBe(1);
    expect(grid).toContain('2026-12-31');
  });
  it('shiftDate 跨月跨年与闰日', () => {
    expect(shiftDate('2024-02-28', 1)).toBe('2024-02-29');
    expect(shiftDate('2026-02-28', 1)).toBe('2026-03-01');
    expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDate('2027-01-01', -1)).toBe('2026-12-31');
  });
});
