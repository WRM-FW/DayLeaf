// Local-First 存储：日记与离线队列同存 wx storage，变更即入队
const { todayKey, monthDayOf } = require('./dates');

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}
const get = (k, dft) => { const v = wx.getStorageSync(k); return v === '' || v == null ? dft : v; };
const set = (k, v) => wx.setStorageSync(k, v);

function deviceId() {
  let id = get('dayleaf_device_id', '');
  if (!id) { id = uuid(); set('dayleaf_device_id', id); }
  return id;
}
const loadEntries = () => get('dayleaf_entries', []);
const saveEntries = (list) => set('dayleaf_entries', list);
const loadOps = () => get('dayleaf_ops', []);
const saveOps = (ops) => set('dayleaf_ops', ops);

function upsertLocal(entry) {
  const list = loadEntries();
  const i = list.findIndex((e) => e.id === entry.id);
  if (i >= 0) list[i] = entry; else list.push(entry);
  saveEntries(list);
  return entry;
}
function queueOp(entry, type) {
  const ops = loadOps().filter((o) => o.entryId !== entry.id);
  ops.push({
    opId: uuid(), entryId: entry.id, type,
    baseVersion: entry.baseVersion, version: entry.version,
    payload: entry, createdAt: new Date().toISOString(),
  });
  saveOps(ops);
}
function createEntry(diaryDate) {
  const now = new Date().toISOString();
  const entry = {
    id: uuid(), diaryDate, monthDay: monthDayOf(diaryDate),
    year: Number(diaryDate.slice(0, 4)), title: '', contentMd: '', tags: [],
    timezone: 'Asia/Shanghai', createdAt: now, updatedAt: now,
    version: 1, baseVersion: 0, deviceId: deviceId(),
    deletedAt: null, purgedAt: null, conflictOf: null,
  };
  upsertLocal(entry); queueOp(entry, 'upsert');
  return entry;
}
function saveEntry(entry, patch) {
  const next = { ...entry, ...patch, version: entry.version + 1, updatedAt: new Date().toISOString(), deviceId: deviceId() };
  upsertLocal(next); queueOp(next, next.deletedAt ? 'delete' : 'upsert');
  return next;
}
const visible = () => loadEntries().filter((e) => !e.deletedAt && !e.purgedAt);
const byDate = (date) => visible().filter((e) => e.diaryDate === date)
  .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
const sameDayHistory = (monthDay, excludeYear) => visible()
  .filter((e) => e.monthDay === monthDay && e.year !== excludeYear)
  .sort((a, b) => b.year - a.year);
const trash = () => loadEntries().filter((e) => e.deletedAt && !e.purgedAt);

module.exports = {
  uuid, get, set, deviceId, loadEntries, saveEntries, loadOps, saveOps,
  upsertLocal, queueOp, createEntry, saveEntry, visible, byDate, sameDayHistory, trash, todayKey,
};
