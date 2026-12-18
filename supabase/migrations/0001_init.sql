-- DayLeaf Supabase 初始迁移
-- 在 Supabase 项目的 SQL Editor 中执行，或用 Supabase CLI: supabase db push
-- 设计要点：RLS 仅本人可读写；sync_operations 以 op_id 幂等去重；
-- server_seq 为增量拉取游标；version 做乐观并发冲突检测。

create extension if not exists pgcrypto;

create table public.diaries (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  diary_date date not null,
  month_day text not null check (month_day ~ '^\d{2}-\d{2}$'),
  year int not null,
  title text not null default '',
  content_md text not null default '',
  tags text[] not null default '{}',
  timezone text not null default 'UTC',
  version bigint not null default 1,
  device_id text not null default '',
  deleted_at timestamptz,
  purged_at timestamptz,
  conflict_of uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  server_seq bigint generated always as identity
);

create index diaries_user_seq_idx on public.diaries (user_id, server_seq);
create index diaries_user_monthday_idx on public.diaries (user_id, month_day);
create index diaries_user_date_idx on public.diaries (user_id, diary_date);

create table public.sync_operations (
  op_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  entry_id uuid not null,
  op_type text not null check (op_type in ('upsert', 'delete')),
  base_version bigint not null,
  version bigint not null,
  applied_at timestamptz not null default now()
);

create index sync_operations_user_idx on public.sync_operations (user_id, applied_at);

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  entry_id uuid references public.diaries (id) on delete set null,
  r2_key text not null unique,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  created_at timestamptz not null default now()
);

create index attachments_user_idx on public.attachments (user_id, entry_id);

-- 行级安全：所有表仅本人可读写，前端 anon key + 用户 JWT 访问
alter table public.diaries enable row level security;
alter table public.sync_operations enable row level security;
alter table public.attachments enable row level security;

create policy "diaries own rows" on public.diaries
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "sync_operations own rows" on public.sync_operations
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create policy "attachments own rows" on public.attachments
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Realtime：仅作「有新变化」通知信号，客户端收到后走增量拉取
alter publication supabase_realtime add table public.diaries;
