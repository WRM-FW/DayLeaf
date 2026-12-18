import type { DiaryEntry, SyncOperation } from '../domain/types';
import { decideMerge } from '../domain/conflict';
import type { DiaryRepository } from '../data/repository';

/**
 * 同步传输层接口。接入 Supabase 时实现此接口：
 * - push: 逐条提交 Outbox 操作，服务端以 opId 幂等去重，
 *   以 baseVersion 做乐观并发检查，冲突时返回 serverEntry 而非覆盖。
 * - pull: 按 server_seq 游标增量拉取。
 * Realtime 只作通知信号，收到后调用 pull，不直接应用推送 payload。
 */
export interface PushResult {
  acceptedOpIds: string[];
  conflicts: { opId: string; serverEntry: DiaryEntry }[];
}

export interface PullResult {
  entries: DiaryEntry[];
  nextCursor: string;
}

export interface SyncTransport {
  readonly configured: boolean;
  push(ops: SyncOperation[]): Promise<PushResult>;
  pull(cursor: string | null): Promise<PullResult>;
}

/** 未配置后端时的传输层：明确报告未配置，操作保留在 Outbox 不丢失。 */
export class UnconfiguredTransport implements SyncTransport {
  readonly configured = false;
  async push(): Promise<PushResult> {
    throw new Error('SYNC_NOT_CONFIGURED');
  }
  async pull(): Promise<PullResult> {
    throw new Error('SYNC_NOT_CONFIGURED');
  }
}

export interface SyncReport {
  status: 'not-configured' | 'offline' | 'ok' | 'error';
  pushed: number;
  pulled: number;
  conflicts: number;
  message?: string;
}

export class SyncEngine {
  constructor(
    private repo: DiaryRepository,
    private transport: SyncTransport,
  ) {}

  get configured(): boolean {
    return this.transport.configured;
  }

  async syncNow(isOnline: boolean): Promise<SyncReport> {
    if (!this.transport.configured) {
      return { status: 'not-configured', pushed: 0, pulled: 0, conflicts: 0 };
    }
    if (!isOnline) return { status: 'offline', pushed: 0, pulled: 0, conflicts: 0 };
    try {
      let conflicts = 0;
      // 1) 推送离线队列
      const ops = await this.repo.listOutbox();
      let pushed = 0;
      if (ops.length > 0) {
        const res = await this.transport.push(ops);
        await this.repo.removeOutbox(res.acceptedOpIds);
        pushed = res.acceptedOpIds.length;
        // 冲突：服务端版本为正文，本地版本存冲突副本，绝不静默覆盖
        for (const c of res.conflicts) {
          const local = await this.repo.getById(c.serverEntry.id);
          if (local) {
            const decision = decideMerge(local, c.serverEntry);
            if (decision.kind === 'conflict') {
              await this.repo.putMany([
                { ...c.serverEntry, baseVersion: c.serverEntry.version },
                { ...decision.localCopy, id: crypto.randomUUID(), version: 1, baseVersion: 0 },
              ]);
              conflicts++;
            } else if (decision.kind === 'take-remote') {
              await this.repo.putMany([{ ...c.serverEntry, baseVersion: c.serverEntry.version }]);
            }
          }
          await this.repo.removeOutbox([c.opId]);
        }
      }
      // 2) 增量拉取
      const cursor = await this.repo.getMeta('pullCursor');
      const pulled = await this.transport.pull(cursor);
      const localAll = await this.repo.listAll();
      const byId = new Map(localAll.map((e) => [e.id, e]));
      const toPut: DiaryEntry[] = [];
      for (const remote of pulled.entries) {
        const local = byId.get(remote.id);
        if (!local) {
          toPut.push({ ...remote, baseVersion: remote.version });
          continue;
        }
        const decision = decideMerge(local, remote);
        if (decision.kind === 'take-remote' || decision.kind === 'identical') {
          toPut.push({ ...remote, baseVersion: remote.version });
        } else if (decision.kind === 'conflict') {
          toPut.push({ ...remote, baseVersion: remote.version });
          toPut.push({ ...decision.localCopy, id: crypto.randomUUID(), version: 1, baseVersion: 0 });
          conflicts++;
        }
        // keep-local：本地待推送，什么都不做
      }
      if (toPut.length > 0) await this.repo.putMany(toPut);
      await this.repo.setMeta('pullCursor', pulled.nextCursor);
      return { status: 'ok', pushed, pulled: pulled.entries.length, conflicts };
    } catch (err) {
      return {
        status: 'error', pushed: 0, pulled: 0, conflicts: 0,
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
