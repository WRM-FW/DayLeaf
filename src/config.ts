/**
 * 云同步配置。与 MuseCodeHelp 互助站共用 Supabase 项目（表名 dayleaf_ 前缀隔离）。
 * publishable key 为公开密钥（互助站前端同样公开使用），安全靠 RLS；
 * service_role/secret key 永不进入前端与仓库。
 * 可用 VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY 覆盖（迁独立项目时改这里即可）。
 */
export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL ?? 'https://fqgbdgsinlmdznnxnmml.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ??
  'sb_publishable_Ch1M5T0EB9PUts3urEQx3w_hljC3Bwg';
