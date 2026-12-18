// @ts-nocheck
import * as store from '../../utils/store';
import { addDays, todayKey, monthDayOf } from '../../utils/dates';

Page({
  data: {
    date: todayKey(), monthDay: '', year: 0, weekday: '', entries: [], history: [],
    editingId: '', draftTitle: '', draftContent: '', draftTags: '', savedHint: '',
  },
  onShow() {
    const jump = wx.getStorageSync('dayleaf_jump_date');
    if (jump) { wx.removeStorageSync('dayleaf_jump_date'); this.load(jump); }
    else this.load(this.data.date);
  },
  load(date) {
    const entries = store.byDate(date);
    const WEEK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
    const weekday = WEEK[new Date(`${date}T12:00:00`).getDay()];
    this.setData({
      date, monthDay: monthDayOf(date), year: Number(date.slice(0, 4)), weekday,
      entries, history: store.sameDayHistory(monthDayOf(date), Number(date.slice(0, 4))),
      editingId: '', savedHint: '',
    });
  },
  prevDay() { this.load(addDays(this.data.date, -1)); },
  nextDay() { this.load(addDays(this.data.date, 1)); },
  goToday() { this.load(todayKey()); },
  pickDate(e) { this.load(e.detail.value); },
  newEntry() {
    const entry = store.createEntry(this.data.date);
    this.load(this.data.date);
    this.startEdit({ currentTarget: { dataset: { id: entry.id } } });
  },
  startEdit(e) {
    const entry = this.data.entries.find((x) => x.id === e.currentTarget.dataset.id);
    if (!entry) return;
    this.setData({
      editingId: entry.id, draftTitle: entry.title,
      draftContent: entry.contentMd, draftTags: (entry.tags || []).join(' '),
      savedHint: '',
    });
  },
  onTitle(e) { this.setData({ draftTitle: e.detail.value }); this.scheduleSave(); },
  onContent(e) { this.setData({ draftContent: e.detail.value }); this.scheduleSave(); },
  onTags(e) { this.setData({ draftTags: e.detail.value }); this.scheduleSave(); },
  scheduleSave() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.flushSave(), 600);
  },
  flushSave() {
    const entry = store.loadEntries().find((x) => x.id === this.data.editingId);
    if (!entry) return;
    const tags = this.data.draftTags.split(/[\s,，]+/).filter(Boolean);
    if (entry.title === this.data.draftTitle && entry.contentMd === this.data.draftContent
        && JSON.stringify(entry.tags) === JSON.stringify(tags)) return;
    const saved = store.saveEntry(entry, {
      title: this.data.draftTitle, contentMd: this.data.draftContent, tags,
    });
    this.setData({
      entries: this.data.entries.map((x) => (x.id === saved.id ? saved : x)),
      savedHint: '已自动保存到本机',
    });
  },
  doneEdit() { this.flushSave(); this.load(this.data.date); },
  deleteEntry(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '删除这篇日记？', content: '将移入回收站，可恢复。',
      success: (res) => {
        if (!res.confirm) return;
        const entry = store.loadEntries().find((x) => x.id === id);
        if (entry) store.saveEntry(entry, { deletedAt: new Date().toISOString() });
        this.load(this.data.date);
      },
    });
  },
  openHistory(e) { this.load(e.currentTarget.dataset.date); },
});
