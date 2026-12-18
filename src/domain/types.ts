/** DayLeaf 领域模型。所有平台（Web/Android/Windows/iOS/macOS）共用。 */

export interface DiaryEntry {
  id: string;
  /** 日历日期 YYYY-MM-DD，创建时按本地时区确定，之后不漂移 */
  diaryDate: string;
  /** MM-DD（含 02-29），366 索引与往年同日的键 */
  monthDay: string;
  year: number;
  title: string;
  contentMd: string;
  tags: string[];
  /** 创建时的 IANA 时区，仅记录 */
  timezone: string;
  createdAt: string; // UTC ISO
  updatedAt: string; // UTC ISO
  /** 本地单调递增版本 */
  version: number;
  /** 最近一次与服务端一致的版本；0 = 从未同步 */
  baseVersion: number;
  deviceId: string;
  /** 软删除墓碑；null = 未删除 */
  deletedAt: string | null;
  /** 彻底删除时间；保留最小墓碑防止同步复活 */
  purgedAt: string | null;
  /** 冲突/导入副本来源标记 */
  conflictOf: string | null;
}

export type SyncOpType = 'upsert' | 'delete';

export interface SyncOperation {
  /** 幂等键，服务端以此去重 */
  opId: string;
  entryId: string;
  type: SyncOpType;
  baseVersion: number;
  version: number;
  payload: DiaryEntry;
  createdAt: string;
  attempts: number;
}

export interface BackupFile {
  app: 'DayLeaf';
  formatVersion: 1;
  exportedAt: string;
  entries: DiaryEntry[];
}

export function newId(): string {
  return crypto.randomUUID();
}
