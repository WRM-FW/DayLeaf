import type { DiaryEntry } from './types';
import { newId } from './types';

/**
 * 导入合并：永不静默覆盖。
 * - 新 ID：直接加入
 * - 同 ID 内容相同：跳过
 * - 同 ID 内容不同：生成冲突副本（新 ID、conflictOf 指向原 ID）保留两份
 */
export interface ImportResult {
  toInsert: DiaryEntry[];
  skippedIdentical: number;
  conflictCopies: number;
}

function sameContent(a: DiaryEntry, b: DiaryEntry): boolean {
  return a.title === b.title && a.contentMd === b.contentMd &&
    a.diaryDate === b.diaryDate && a.deletedAt === b.deletedAt;
}

export function planImport(existing: DiaryEntry[], incoming: DiaryEntry[]): ImportResult {
  const byId = new Map(existing.map((e) => [e.id, e]));
  const toInsert: DiaryEntry[] = [];
  let skippedIdentical = 0;
  let conflictCopies = 0;
  for (const inc of incoming) {
    const cur = byId.get(inc.id);
    if (!cur) {
      toInsert.push(inc);
      byId.set(inc.id, inc);
    } else if (sameContent(cur, inc)) {
      skippedIdentical++;
    } else {
      const copy: DiaryEntry = {
        ...inc,
        id: newId(),
        conflictOf: inc.id,
        deletedAt: null,
        purgedAt: null,
        version: 1,
        baseVersion: 0,
      };
      toInsert.push(copy);
      conflictCopies++;
    }
  }
  return { toInsert, skippedIdentical, conflictCopies };
}
