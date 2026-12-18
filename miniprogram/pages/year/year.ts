// @ts-nocheck
import * as store from '../../utils/store';
import { allMonthDays, MONTH_DAYS, pad } from '../../utils/dates';

Page({
  data: { year: new Date().getFullYear(), months: [], total: 0, covered: 0 },
  onShow() { this.build(this.data.year); },
  build(year) {
    const entries = store.visible().filter((e) => e.year === year);
    const countByMd = {};
    entries.forEach((e) => { countByMd[e.monthDay] = (countByMd[e.monthDay] || 0) + 1; });
    const months = MONTH_DAYS.map((days, i) => ({
      name: `${i + 1} 月`,
      cells: Array.from({ length: days }, (_, d) => {
        const md = `${pad(i + 1)}-${pad(d + 1)}`;
        return { md, day: d + 1, count: countByMd[md] || 0 };
      }),
    }));
    this.setData({
      year, months, total: entries.length,
      covered: Object.keys(countByMd).length,
    });
  },
  prevYear() { this.build(this.data.year - 1); },
  nextYear() { this.build(this.data.year + 1); },
  tapDay(e) {
    const md = e.currentTarget.dataset.md;
    // 02-29 在非闰年跳到该年最近的闰年同日
    let year = this.data.year;
    if (md === '02-29' && !((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0)) {
      while (!((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0)) year -= 1;
    }
    wx.setStorageSync('dayleaf_jump_date', `${year}-${md}`);
    wx.switchTab({ url: '/pages/index/index' });
  },
});
