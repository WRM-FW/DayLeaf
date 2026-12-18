import { describe, expect, it } from 'vitest';
import type { DiaryEntry } from './types';
import { decideMerge, pushWouldConflict } from './conflict';
import { planImport } from './importMerge';
import { entryToMarkdown, parseMarkdown } from './markdown';
import { searchEntries } from './search';

function entry(patch: Partial<DiaryEntry> = {}): DiaryEntry {
  return {
    id: 'id-1', diaryDate: '2026-12-18', monthDay: '12-18', year: 2026,
    title: '标题', contentMd: '正文内容', tags: ['日常'],
    timezone: 'Asia/Shanghai', createdAt: '2026-12-18T00:00:00Z',
    updatedAt: '2026-12-18T00:00:00Z', version: 1, baseVersion: 1,
    deviceId: 'dev-a', deletedAt: null, purgedAt: null, conflictOf: null,
    ...patch,
  };
}

describe('冲突判定：永不静默覆盖', () => {
  it('内容相同 → identical', () => {
    expect(decideMerge(entry(), entry()).kind).toBe('identical');
  });
  it('本地无未同步修改 → take-remote', () => {
    const local = entry({ version: 1, baseVersion: 1 });
    const remote = entry({ version: 2, contentMd: '远端新版' });
    expect(decideMerge(local, remote).kind).toBe('take-remote');
  });
  it('远端未前进 → keep-local', () => {
    const local = entry({ version: 2, baseVersion: 1, contentMd: '本地新版' });
    const remote = entry({ version: 1 });
    expect(decideMerge(local, remote).kind).toBe('keep-local');
  });
  it('双方都改 → conflict 并保留本地副本', () => {
    const local = entry({ version: 2, baseVersion: 1, contentMd: '本地版' });
    const remote = entry({ version: 2, contentMd: '远端版' });
    const d = decideMerge(local, remote);
    expect(d.kind).toBe('conflict');
    if (d.kind === 'conflict') {
      expect(d.localCopy.contentMd).toBe('本地版');
      expect(d.localCopy.conflictOf).toBe('id-1');
    }
  });
  it('pushWouldConflict 以 baseVersion 为准', () => {
    expect(pushWouldConflict(3, 3)).toBe(false);
    expect(pushWouldConflict(3, 4)).toBe(true);
  });
});

describe('导入合并', () => {
  it('新条目加入、相同跳过、不同保留副本', () => {
    const existing = [entry()];
    const incoming = [
      entry(), // 相同
      entry({ id: 'id-2', title: '新篇' }),
      entry({ contentMd: '被改过的版本' }), // 同 ID 不同内容
    ];
    const plan = planImport(existing, incoming);
    expect(plan.skippedIdentical).toBe(1);
    expect(plan.conflictCopies).toBe(1);
    expect(plan.toInsert).toHaveLength(2);
    const copy = plan.toInsert.find((e) => e.conflictOf === 'id-1');
    expect(copy?.contentMd).toBe('被改过的版本');
    expect(copy?.id).not.toBe('id-1');
  });
});

describe('Markdown 往返', () => {
  it('导出再导入保持 id/日期/标题/标签/正文', () => {
    const e = entry({ contentMd: '第一段。\n\n第二段 #日常' });
    const md = entryToMarkdown(e);
    const parsed = parseMarkdown(md, 'whatever.md');
    expect(parsed.id).toBe(e.id);
    expect(parsed.diaryDate).toBe(e.diaryDate);
    expect(parsed.title).toBe(e.title);
    expect(parsed.tags).toContain('日常');
    expect(parsed.contentMd).toContain('第二段');
  });
  it('无 frontmatter 时从文件名推断日期', () => {
    const parsed = parseMarkdown('# 随记\n\n内容', '2025-03-09-trip.md');
    expect(parsed.diaryDate).toBe('2025-03-09');
    expect(parsed.title).toBe('随记');
  });
});

describe('全文搜索', () => {
  it('多词 AND、标题加权、墓碑排除', () => {
    const entries = [
      entry({ id: 'a', title: '猫与汤', contentMd: '今天喝了汤' }),
      entry({ id: 'b', title: '随记', contentMd: '猫在窗边，汤在桌上' }),
      entry({ id: 'c', title: '猫', contentMd: '只有猫' }),
      entry({ id: 'd', title: '猫与汤', contentMd: '已删', deletedAt: '2026-12-18T01:00:00Z' }),
    ];
    const hits = searchEntries(entries, '猫 汤');
    expect(hits.map((h) => h.entry.id)).toEqual(['a', 'b']);
  });
});
