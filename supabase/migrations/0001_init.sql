-- DayLeaf Supabase 迁移（与 MuseCodeHelp 互助站共用项目，表名 dayleaf_ 前缀隔离）
-- 在 Supabase SQL Editor 执行。设计要点：
-- - 全部表启用 RLS，仅 authenticated 本人可读写，anon 无任何策略
-- - dayleaf_sync_operations 以 op_id 幂等去重
-- - server_seq 由序列+触发器维护（更新也递增），作增量拉取游标
-- - dayleaf_apply_op 原子完成：幂等检查 + 版本冲突检测 + 落盘，冲突不覆盖

create sequence if not exists public.dayleaf_server_seq;

create table if not exists public.dayleaf_diaries (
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
  server_seq bigint not null default nextval('public.dayleaf_server_seq')
);

create index if not exists dayleaf_diaries_user_seq_idx
  on public.dayleaf_diaries (user_id, server_seq);
create index if not exists dayleaf_diaries_user_monthday_idx
  on public.dayleaf_diaries (user_id, month_day);

create or replace function public.dayleaf_bump_seq()
returns trigger language plpgsql as $$
begin
  new.server_seq := nextval('public.dayleaf_server_seq');
  return new;
end;
$$;

drop trigger if exists dayleaf_diaries_bump_seq on public.dayleaf_diaries;
create trigger dayleaf_diaries_bump_seq
  before update on public.dayleaf_diaries
  for each row execute function public.dayleaf_bump_seq();

create table if not exists public.dayleaf_sync_operations (
  op_id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  entry_id uuid not null,
  op_type text not null check (op_type in ('upsert', 'delete')),
  base_version bigint not null,
  version bigint not null,
  applied_at timestamptz not null default now()
);

create table if not exists public.dayleaf_attachments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  entry_id uuid references public.dayleaf_diaries (id) on delete set null,
  r2_key text not null unique,
  file_name text not null,
  mime_type text not null,
  size_bytes bigint not null check (size_bytes >= 0),
  created_at timestamptz not null default now()
);

alter table public.dayleaf_diaries enable row level security;
alter table public.dayleaf_sync_operations enable row level security;
alter table public.dayleaf_attachments enable row level security;

drop policy if exists "dayleaf diaries own rows" on public.dayleaf_diaries;
create policy "dayleaf diaries own rows" on public.dayleaf_diaries
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "dayleaf sync ops own rows" on public.dayleaf_sync_operations;
create policy "dayleaf sync ops own rows" on public.dayleaf_sync_operations
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "dayleaf attachments own rows" on public.dayleaf_attachments;
create policy "dayleaf attachments own rows" on public.dayleaf_attachments
  for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- 原子应用一条同步操作。SECURITY INVOKER：RLS 照常生效。
-- 返回 jsonb: {status: 'applied'|'duplicate'|'conflict', entry: <服务端行或 null>}
create or replace function public.dayleaf_apply_op(op jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_entry jsonb := op -> 'payload';
  v_entry_id uuid := (v_entry ->> 'id')::uuid;
  v_base bigint := (op ->> 'baseVersion')::bigint;
  v_inserted int;
  v_current public.dayleaf_diaries%rowtype;
begin
  if v_user is null then
    raise exception 'not authenticated';
  end if;

  insert into public.dayleaf_sync_operations
    (op_id, user_id, entry_id, op_type, base_version, version)
  values (
    (op ->> 'opId')::uuid, v_user, v_entry_id, op ->> 'type',
    v_base, (op ->> 'version')::bigint
  )
  on conflict (op_id) do nothing;
  get diagnostics v_inserted = row_count;
  if v_inserted = 0 then
    return jsonb_build_object('status', 'duplicate', 'entry', null);
  end if;

  select * into v_current from public.dayleaf_diaries
    where id = v_entry_id and user_id = v_user
    for update;

  if found and v_current.version <> v_base then
    -- 版本冲突：不覆盖，返回服务端版本，由客户端保留冲突副本
    delete from public.dayleaf_sync_operations where op_id = (op ->> 'opId')::uuid;
    return jsonb_build_object('status', 'conflict', 'entry', to_jsonb(v_current));
  end if;

  insert into public.dayleaf_diaries (
    id, user_id, diary_date, month_day, year, title, content_md, tags,
    timezone, version, device_id, deleted_at, purged_at, conflict_of,
    created_at, updated_at
  ) values (
    v_entry_id, v_user,
    (v_entry ->> 'diaryDate')::date, v_entry ->> 'monthDay',
    (v_entry ->> 'year')::int, coalesce(v_entry ->> 'title', ''),
    coalesce(v_entry ->> 'contentMd', ''),
    coalesce(array(select jsonb_array_elements_text(v_entry -> 'tags')), '{}'),
    coalesce(v_entry ->> 'timezone', 'UTC'),
    (v_entry ->> 'version')::bigint, coalesce(v_entry ->> 'deviceId', ''),
    (v_entry ->> 'deletedAt')::timestamptz, (v_entry ->> 'purgedAt')::timestamptz,
    (v_entry ->> 'conflictOf')::uuid,
    (v_entry ->> 'createdAt')::timestamptz, (v_entry ->> 'updatedAt')::timestamptz
  )
  on conflict (id) do update set
    diary_date = excluded.diary_date, month_day = excluded.month_day,
    year = excluded.year, title = excluded.title,
    content_md = excluded.content_md, tags = excluded.tags,
    timezone = excluded.timezone, version = excluded.version,
    device_id = excluded.device_id, deleted_at = excluded.deleted_at,
    purged_at = excluded.purged_at, conflict_of = excluded.conflict_of,
    updated_at = excluded.updated_at
  where public.dayleaf_diaries.user_id = v_user;

  return jsonb_build_object('status', 'applied', 'entry', null);
end;
$$;

-- Realtime 仅作通知信号
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public' and tablename = 'dayleaf_diaries'
  ) then
    alter publication supabase_realtime add table public.dayleaf_diaries;
  end if;
end;
$$;
