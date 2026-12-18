// @ts-nocheck
import * as store from '../../utils/store';
Page({
  data: { keyword: '', results: [], recent: [], tags: [] },
  onShow() {
    const all = store.visible().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const tagSet = new Set();
    all.forEach((e) => (e.tags || []).forEach((t) => tagSet.add(t)));
    this.setData({ recent: all.slice(0, 10), tags: [...tagSet].slice(0, 24) });
  },
  onInput(e) { this.search(e.detail.value); },
  tapTag(e) { this.search(e.currentTarget.dataset.tag); },
  search(raw) {
    const keyword = (raw || '').trim();
    if (!keyword) { this.setData({ keyword: '', results: [] }); return; }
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
