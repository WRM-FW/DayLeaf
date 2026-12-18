import type { DiaryEntry, SyncOperation } from '../domain/types';

/**
 * 统一 Repository 接口：Web 用 IndexedDB，原生（Capacitor/Tauri）用 SQLite，
 * UI 与业务层只依赖此接口，扩展 Apple 平台时不重写核心逻辑。
 */
export interface DiaryRepository {
  init(): Promise<void>;
  listAll(): Promise<DiaryEntry[]>; // 含墓碑，UI 自行过滤
  getById(id: string): Promise<DiaryEntry | null>;
  /** 落盘条目并在同一事务写入 Outbox 操作（本地变更的唯一入口） */
  saveWithOutbox(entry: DiaryEntry, op: SyncOperation | null): Promise<void>;
  /** 批量落盘（导入/同步拉取），不写 Outbox */
  putMany(entries: DiaryEntry[]): Promise<void>;
  listOutbox(): Promise<SyncOperation[]>;
  removeOutbox(opIds: string[]): Promise<void>;
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string): Promise<void>;
}
