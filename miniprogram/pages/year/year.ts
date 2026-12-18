// @ts-nocheck
import * as store from '../../utils/store';
import { allMonthDays, MONTH_DAYS, pad } from '../../utils/dates';

Page({
  data: { year: new Date().getFullYear(), months: [], total: 0, covered: 0, percent: 0 },
  onShow() { this.build(this.data.year); },
  build(year) {
    const entries = store.visible().filter((e) => e.year === year);
    const countByMd = {};
    entries.forEach((e) => { countByMd[e.monthDay] = (countByMd[e.monthDay] || 0) + 1; });
    const todayMd = new Date().toISOString().slice(5, 10);
    const thisYear = new Date().getFullYear();
    const months = MONTH_DAYS.map((days, i) => ({
      name: `${i + 1} 月`, num: i + 1,
      count: Object.keys(countByMd).filter((md) => md.startsWith(pad(i + 1))).length,
      cells: Array.from({ length: days }, (_, d) => {
        const md = `${pad(i + 1)}-${pad(d + 1)}`;
        return { md, day: d + 1, count: countByMd[md] || 0, isToday: year === thisYear && md === todayMd };
      }),
    }));
    const covered = Object.keys(countByMd).length;
    this.setData({
      year, months, total: entries.length, covered,
      percent: Math.round((covered / 366) * 100),
    }, () => this.drawRing(covered / 366));
  },
  drawRing(ratio) {
    const query = wx.createSelectorQuery();
    query.select('#ring').fields({ node: true, size: true }).exec((res) => {
      if (!res[0] || !res[0].node) return;
      const canvas = res[0].node;
      const ctx = canvas.getContext('2d');
      const dpr = wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 2;
      const size = res[0].width;
      canvas.width = size * dpr; canvas.height = size * dpr;
      ctx.scale(dpr, dpr);
      const c = size / 2, r = c - 7;
      ctx.lineWidth = 9; ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(238,244,236,0.22)';
      ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.stroke();
      if (ratio > 0) {
        ctx.strokeStyle = '#a8dcbc';
        ctx.beginPath();
        ctx.arc(c, c, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(ratio, 0.012));
        ctx.stroke();
      }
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
