// @ts-nocheck
// Supabase 代理云函数：正式版小程序 request 域名需 ICP 备案，
// 故经云函数转发到 Supabase REST/Auth，免备案域名。
// 仅允许转发 DayLeaf 用到的两类路径，避免成为开放代理。
import * as https from 'https';

const SUPABASE_URL = 'https://fqgbdgsinlmdznnxnmml.supabase.co';
const SUPABASE_KEY = 'sb_publishable_Ch1M5T0EB9PUts3urEQx3w_hljC3Bwg';
const ALLOWED = ['/auth/v1/', '/rest/v1/'];

export async function main(event) {
  const { path, method = 'GET', data, token } = event || {};
  if (!path || !ALLOWED.some((p) => path.startsWith(p))) {
    return { status: 400, data: { message: 'path not allowed' } };
  }
  const url = new URL(SUPABASE_URL + path);
  const body = data ? JSON.stringify(data) : null;
  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: url.hostname,
        path: url.pathname + url.search,
        method,
        headers: {
          apikey: SUPABASE_KEY,
          Authorization: `Bearer ${token || SUPABASE_KEY}`,
          'Content-Type': 'application/json',
          ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}),
        },
        timeout: 15000,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let parsed = null;
          try { parsed = text ? JSON.parse(text) : null; } catch { parsed = { message: text }; }
          resolve({ status: res.statusCode, data: parsed });
        });
      },
    );
    req.on('error', (err) => resolve({ status: 502, data: { message: String(err && err.message || err) } }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 504, data: { message: 'proxy timeout' } }); });
    if (body) req.write(body);
    req.end();
  });
}
