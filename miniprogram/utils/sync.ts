// @ts-nocheck
// Supabase REST 直连同步：与 Web 版同一协议
// 推送 dayleaf_apply_op RPC（幂等+冲突不覆盖），拉取 server_seq 游标增量
import { SUPABASE_URL, SUPABASE_KEY, CLOUD_ENV_ID } from './config';
import * as store from './store';

function request(path, { method = 'GET', data, token } = {}) {
  if (CLOUD_ENV_ID && wx.cloud) {
    return wx.cloud.callFunction({
      name: 'supabaseProxy',
      data: { path, method, data, token },
    }).then((res) => {
      const { status, data: payload } = res.result || {};
      if (status >= 200 && status < 300) return payload;
      throw new Error((payload && (payload.message || payload.msg || payload.error_description)) || `HTTP ${status}`);
    });
  }
  return new Promise((resolve, reject) => {
    wx.request({
      url: SUPABASE_URL + path, method, data,
      header: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${token || SUPABASE_KEY}`,
        'Content-Type': 'application/json',
      },
      success: (res) => {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve(res.data);
        else reject(new Error((res.data && (res.data.message || res.data.msg || res.data.error_description)) || `HTTP ${res.statusCode}`));
      },
      fail: (err) => reject(new Error(err.errMsg || '网络错误')),
    });
  });
}

const session = () => store.get('dayleaf_session', null);
async function signIn(email, password) {
  const data = await request('/auth/v1/token?grant_type=password', {
    method: 'POST', data: { email, password },
  });
  store.set('dayleaf_session', {
    accessToken: data.access_token, refreshToken: data.refresh_token,
    email: data.user && data.user.email,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  });
  return data.user;
}
async function signUp(email, password) {
  return request('/auth/v1/signup', { method: 'POST', data: { email, password } });
}
function signOut() { store.set('dayleaf_session', null); }

async function validToken() {
  const s = session();
  if (!s) return null;
  if (Date.now() < s.expiresAt - 60000) return s.accessToken;
  const data = await request('/auth/v1/token?grant_type=refresh_token', {
    method: 'POST', data: { refresh_token: s.refreshToken },
  });
  store.set('dayleaf_session', {
    ...s, accessToken: data.access_token, refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  });
  return data.access_token;
}

function rowToEntry(row) {
  return {
    id: row.id, diaryDate: row.diary_date, monthDay: row.month_day, year: row.year,
    title: row.title, contentMd: row.content_md, tags: row.tags || [],
    timezone: row.timezone, createdAt: row.created_at, updatedAt: row.updated_at,
    version: Number(row.version), baseVersion: Number(row.version),
    deviceId: row.device_id, deletedAt: row.deleted_at, purgedAt: row.purged_at,
    conflictOf: row.conflict_of,
  };
}

async function syncNow() {
  const token = await validToken();
  if (!token) throw new Error('NOT_SIGNED_IN');
  let pushed = 0, pulled = 0, conflicts = 0;

  // 推送离线队列
  const ops = store.loadOps();
  const remaining = [];
  for (const op of ops) {
    const result = await request('/rest/v1/rpc/dayleaf_apply_op', {
      method: 'POST', token, data: { op },
    });
    if (result.status === 'applied' || result.status === 'duplicate') {
      pushed += 1;
      const local = store.loadEntries().find((e) => e.id === op.entryId);
      if (local && local.version === op.version) {
        store.upsertLocal({ ...local, baseVersion: local.version });
      }
    } else if (result.status === 'conflict' && result.entry) {
      conflicts += 1;
      const server = rowToEntry(result.entry);
      const local = op.payload;
      store.upsertLocal(server);
      if (local.contentMd !== server.contentMd || local.title !== server.title) {
        const copy = {
          ...local, id: store.uuid(), conflictOf: server.id,
          title: `${local.title || '无标题'}（冲突副本）`,
          version: 1, baseVersion: 0, deletedAt: null, purgedAt: null,
        };
        store.upsertLocal(copy);
        remaining.push({
          opId: store.uuid(), entryId: copy.id, type: 'upsert',
          baseVersion: 0, version: 1, payload: copy, createdAt: new Date().toISOString(),
        });
      }
    }
  }
  store.saveOps(remaining);

  // 增量拉取
  const cursor = store.get('dayleaf_cursor', '0');
  const rows = await request(
    `/rest/v1/dayleaf_diaries?select=*&server_seq=gt.${cursor}&order=server_seq.asc&limit=500`,
    { token },
  );
  const dirtyIds = new Set(store.loadOps().map((o) => o.entryId));
  let maxSeq = Number(cursor);
  for (const row of rows || []) {
    maxSeq = Math.max(maxSeq, Number(row.server_seq));
    const remote = rowToEntry(row);
    const local = store.loadEntries().find((e) => e.id === remote.id);
    if (local && dirtyIds.has(remote.id) && local.version !== local.baseVersion
        && (local.contentMd !== remote.contentMd || local.title !== remote.title)) {
      // 本地有未推送修改且与服务端不同：保留冲突副本，不静默覆盖
      conflicts += 1;
      const copy = {
        ...local, id: store.uuid(), conflictOf: remote.id,
        title: `${local.title || '无标题'}（冲突副本）`,
        version: 1, baseVersion: 0, deletedAt: null, purgedAt: null,
      };
      store.upsertLocal(copy);
      store.queueOp(copy, 'upsert');
      store.saveOps(store.loadOps().filter((o) => o.entryId !== remote.id || o.payload.id === copy.id));
    }
    store.upsertLocal(remote);
    pulled += 1;
  }
  store.set('dayleaf_cursor', String(maxSeq));
  return { pushed, pulled, conflicts };
}

export { session, signIn, signUp, signOut, syncNow };
