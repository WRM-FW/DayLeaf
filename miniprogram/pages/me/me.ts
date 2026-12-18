// @ts-nocheck
import * as store from '../../utils/store';
import * as sync from '../../utils/sync';

Page({
  data: {
    email: '', password: '', signedInEmail: '', syncing: false,
    pending: 0, total: 0, trashList: [],
  },
  onShow() { this.refresh(); },
  refresh() {
    const s = sync.session();
    this.setData({
      signedInEmail: s ? s.email || '' : '',
      pending: store.loadOps().length,
      total: store.visible().length,
      trashList: store.trash(),
    });
  },
  onEmail(e) { this.setData({ email: e.detail.value }); },
  onPassword(e) { this.setData({ password: e.detail.value }); },
  async doSignIn() {
    if (!this.data.email || !this.data.password) return;
    wx.showLoading({ title: '登录中' });
    try {
      await sync.signIn(this.data.email.trim(), this.data.password);
      wx.hideLoading();
      this.refresh();
      this.doSync();
    } catch (err) {
      wx.hideLoading();
      wx.showModal({ title: '登录失败', content: err.message, showCancel: false });
    }
  },
  async doSignUp() {
    if (!this.data.email || !this.data.password) return;
    wx.showLoading({ title: '注册中' });
    try {
      await sync.signUp(this.data.email.trim(), this.data.password);
      wx.hideLoading();
      wx.showModal({
        title: '注册成功', content: '请去邮箱点击确认链接后再登录。', showCancel: false,
      });
    } catch (err) {
      wx.hideLoading();
      wx.showModal({ title: '注册失败', content: err.message, showCancel: false });
    }
  },
  doSignOut() { sync.signOut(); this.refresh(); },
  async doSync() {
    if (this.data.syncing) return;
    this.setData({ syncing: true });
    try {
      const r = await sync.syncNow();
      wx.showToast({ title: `推送 ${r.pushed} · 拉取 ${r.pulled}${r.conflicts ? ` · 冲突 ${r.conflicts}` : ''}`, icon: 'none' });
    } catch (err) {
      wx.showModal({ title: '同步失败', content: `${err.message}（本地日记不受影响）`, showCancel: false });
    } finally {
      this.setData({ syncing: false });
      this.refresh();
    }
  },
  restore(e) {
    const entry = store.loadEntries().find((x) => x.id === e.currentTarget.dataset.id);
    if (entry) store.saveEntry(entry, { deletedAt: null });
    this.refresh();
  },
  purge(e) {
    const id = e.currentTarget.dataset.id;
    wx.showModal({
      title: '彻底删除？', content: '删除后保留最小墓碑防止同步复活，正文不可恢复。',
      success: (res) => {
        if (!res.confirm) return;
        const entry = store.loadEntries().find((x) => x.id === id);
        if (entry) {
          store.saveEntry(entry, {
            purgedAt: new Date().toISOString(), title: '', contentMd: '', tags: [],
          });
        }
        this.refresh();
      },
    });
  },
  exportJson() {
    const payload = JSON.stringify({
      app: 'DayLeaf', version: 1, exportedAt: new Date().toISOString(),
      entries: store.loadEntries(),
    });
    wx.setClipboardData({
      data: payload,
      success: () => wx.showToast({ title: 'JSON 备份已复制', icon: 'none' }),
    });
  },
});
