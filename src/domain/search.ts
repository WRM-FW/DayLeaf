import type { DiaryEntry } from './types';

/** 全文搜索：标题/正文/标签/日期，空格分词 AND 匹配，标题命中加权。 */
export interface SearchHit { entry: DiaryEntry; score: number; snippet: string }

export function searchEntries(entries: DiaryEntry[], query: string): SearchHit[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  const hits: SearchHit[] = [];
  for (const e of entries) {
    if (e.deletedAt) continue;
    const title = e.title.toLowerCase();
    const body = e.contentMd.toLowerCase();
    const tags = e.tags.join(' ').toLowerCase();
    let score = 0;
    let ok = true;
    for (const t of terms) {
      const inTitle = title.includes(t);
      const inBody = body.includes(t);
      const inTags = tags.includes(t);
      const inDate = e.diaryDate.includes(t) || e.monthDay === t;
      if (!inTitle && !inBody && !inTags && !inDate) { ok = false; break; }
      score += (inTitle ? 5 : 0) + (inTags ? 3 : 0) + (inBody ? 1 : 0) + (inDate ? 2 : 0);
    }
    if (!ok) continue;
    const first = terms[0];
    const idx = body.indexOf(first);
    let snippet = '';
    if (idx >= 0) {
      const start = Math.max(0, idx - 30);
      snippet = `${start > 0 ? '…' : ''}${e.contentMd.slice(start, idx + first.length + 60).replace(/\s+/g, ' ')}…`;
    } else {
      snippet = e.contentMd.replace(/\s+/g, ' ').slice(0, 90);
    }
    hits.push({ entry: e, score, snippet });
  }
  return hits.sort((a, b) => b.score - a.score || b.entry.diaryDate.localeCompare(a.entry.diaryDate));
}
