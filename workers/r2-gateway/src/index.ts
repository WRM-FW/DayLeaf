/**
 * DayLeaf R2 网关 Worker（参考实现，接入云同步时部署）。
 *
 * 职责：
 * 1. 校验 Supabase JWT（JWKS 验签，iss/aud/exp 检查）
 * 2. 文件归属检查：R2 对象键必须以 `${userId}/` 开头
 * 3. 签发 R2 预签名上传/下载 URL（SigV4），前端不接触 R2 密钥
 *
 * 环境变量（wrangler secret put，绝不进仓库）：
 *   SUPABASE_URL, R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
 */

interface Env {
  SUPABASE_URL: string;
  R2_ACCOUNT_ID: string;
  R2_ACCESS_KEY_ID: string;
  R2_SECRET_ACCESS_KEY: string;
  R2_BUCKET: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function base64UrlDecode(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=');
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

interface JwtClaims { sub: string; iss: string; aud: string | string[]; exp: number }

async function verifySupabaseJwt(token: string, env: Env): Promise<JwtClaims | null> {
  const [headerB64, payloadB64, signatureB64] = token.split('.');
  if (!headerB64 || !payloadB64 || !signatureB64) return null;
  const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(headerB64)));
  const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64))) as JwtClaims;
  if (claims.exp * 1000 < Date.now()) return null;
  if (claims.iss !== `${env.SUPABASE_URL}/auth/v1`) return null;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes('authenticated')) return null;

  const jwksRes = await fetch(`${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`);
  if (!jwksRes.ok) return null;
  const jwks = (await jwksRes.json()) as { keys: JsonWebKey[] & { kid?: string }[] };
  const jwk = (jwks.keys as (JsonWebKey & { kid?: string })[]).find((k) => k.kid === header.kid)
    ?? jwks.keys[0];
  if (!jwk) return null;
  const key = await crypto.subtle.importKey(
    'jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'],
  );
  const ok = await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    base64UrlDecode(signatureB64),
    new TextEncoder().encode(`${headerB64}.${payloadB64}`),
  );
  return ok ? claims : null;
}

async function hmac(key: ArrayBuffer | Uint8Array, data: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'],
  );
  return crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(data));
}

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 生成 R2 S3 兼容预签名 URL（SigV4 query 签名，有效期 15 分钟）。 */
async function presignR2(env: Env, method: 'GET' | 'PUT', key: string): Promise<string> {
  const host = `${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';
  const credential = `${env.R2_ACCESS_KEY_ID}/${dateStamp}/${region}/${service}/aws4_request`;
  const params = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': credential,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': '900',
    'X-Amz-SignedHeaders': 'host',
  });
  const canonicalUri = `/${env.R2_BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;
  const canonicalRequest = [
    method, canonicalUri, params.toString(), `host:${host}\n`, 'host', 'UNSIGNED-PAYLOAD',
  ].join('\n');
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalRequest));
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, toHex(hash)].join('\n');
  const kDate = await hmac(new TextEncoder().encode(`AWS4${env.R2_SECRET_ACCESS_KEY}`), dateStamp);
  const kRegion = await hmac(kDate, region);
  const kService = await hmac(kRegion, service);
  const kSigning = await hmac(kService, 'aws4_request');
  const signature = toHex(await hmac(kSigning, stringToSign));
  return `https://${host}${canonicalUri}?${params.toString()}&X-Amz-Signature=${signature}`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/presign') {
      return json({ error: 'not found' }, 404);
    }
    const auth = request.headers.get('authorization') ?? '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const claims = token ? await verifySupabaseJwt(token, env) : null;
    if (!claims) return json({ error: 'unauthorized' }, 401);

    const body = (await request.json().catch(() => null)) as
      | { action?: string; key?: string } | null;
    const action = body?.action;
    const key = body?.key ?? '';
    if (action !== 'upload' && action !== 'download') {
      return json({ error: 'action must be upload|download' }, 400);
    }
    // 归属检查：对象键必须位于本人前缀下，禁止路径穿越
    if (!key.startsWith(`${claims.sub}/`) || key.includes('..')) {
      return json({ error: 'forbidden key' }, 403);
    }
    const signedUrl = await presignR2(env, action === 'upload' ? 'PUT' : 'GET', key);
    return json({ url: signedUrl, expiresInSeconds: 900 });
  },
};
