// @ts-nocheck
import * as store from '../../utils/store';
Page({
  data: { keyword: '', results: [] },
  onInput(e) {
    const keyword = e.detail.value.trim();
    if (!keyword) { this.setData({ keyword, results: [] }); return; }
    const terms = keyword.toLowerCase().split(/\s+/);
    const results = store.visible()
      .filter((entry) => {
        const hay = `${entry.title}\n${entry.contentMd}\n${(entry.tags || []).join(' ')}\n${entry.diaryDate}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .sort((a, b) => b.diaryDate.localeCompare(a.diaryDate))
      .slice(0, 100);
    this.setData({ keyword, results });
  },
  open(e) {
    wx.setStorageSync('dayleaf_jump_date', e.currentTarget.dataset.date);
    wx.switchTab({ url: '/pages/index/index' });
  },
});
