import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { DiaryEntry, SyncOperation } from '../domain/types';
import type { PullResult, PushResult, SyncTransport } from './engine';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '../config';

export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

interface DiaryRow {
  id: string;
  diary_date: string;
  month_day: string;
  year: number;
  title: string;
  content_md: string;
  tags: string[];
  timezone: string;
  version: number;
  device_id: string;
  deleted_at: string | null;
  purged_at: string | null;
  conflict_of: string | null;
  created_at: string;
  updated_at: string;
  server_seq: number;
}

export function rowToEntry(row: DiaryRow): DiaryEntry {
  return {
    id: row.id,
    diaryDate: row.diary_date,
    monthDay: row.month_day,
    year: row.year,
    title: row.title,
    contentMd: row.content_md,
    tags: row.tags ?? [],
    timezone: row.timezone,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    version: Number(row.version),
    baseVersion: Number(row.version),
    deviceId: row.device_id,
    deletedAt: row.deleted_at,
    purgedAt: row.purged_at,
    conflictOf: row.conflict_of,
  };
}

/**
 * Supabase 同步传输：推送走 dayleaf_apply_op RPC（幂等+冲突检测原子完成），
 * 拉取按 server_seq 游标增量。未登录时 configured 仍为 true，
 * 但 push/pull 会因无会话抛错，由 UI 引导登录。
 */
export class SupabaseTransport implements SyncTransport {
  readonly configured = true;

  async currentUser(): Promise<User | null> {
    const { data } = await supabase.auth.getSession();
    return data.session?.user ?? null;
  }

  async push(ops: SyncOperation[]): Promise<PushResult> {
    const user = await this.currentUser();
    if (!user) throw new Error('NOT_SIGNED_IN');
    const acceptedOpIds: string[] = [];
    const conflicts: PushResult['conflicts'] = [];
    for (const op of ops) {
      const { data, error } = await supabase.rpc('dayleaf_apply_op', { op });
      if (error) throw new Error(error.message);
      const result = data as { status: string; entry: DiaryRow | null };
      if (result.status === 'applied' || result.status === 'duplicate') {
        acceptedOpIds.push(op.opId);
      } else if (result.status === 'conflict' && result.entry) {
        conflicts.push({ opId: op.opId, serverEntry: rowToEntry(result.entry) });
      }
    }
    return { acceptedOpIds, conflicts };
  }

  async pull(cursor: string | null): Promise<PullResult> {
    const user = await this.currentUser();
    if (!user) throw new Error('NOT_SIGNED_IN');
    const since = cursor ? Number(cursor) : 0;
    const { data, error } = await supabase
      .from('dayleaf_diaries')
      .select('*')
      .gt('server_seq', since)
      .order('server_seq', { ascending: true })
      .limit(500);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as DiaryRow[];
    const nextCursor = rows.length
      ? String(Math.max(...rows.map((r) => Number(r.server_seq))))
      : (cursor ?? '0');
    return { entries: rows.map(rowToEntry), nextCursor };
  }

  /** Realtime 仅作通知：有变化时回调，由引擎走增量拉取。返回取消订阅函数。 */
  subscribe(onChange: () => void): () => void {
    const channel = supabase
      .channel('dayleaf-diaries-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'dayleaf_diaries' },
        () => onChange(),
      )
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }
}
