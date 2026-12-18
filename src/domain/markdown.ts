import type { DiaryEntry } from './types';
import { isValidDiaryDate, parseDiaryDate } from './dates';

/** Markdown 导出：YAML frontmatter + 正文。导入可完整往返。 */
export function entryToMarkdown(e: DiaryEntry): string {
  const lines = [
    '---',
    `id: ${e.id}`,
    `date: ${e.diaryDate}`,
    `title: ${JSON.stringify(e.title)}`,
    `tags: [${e.tags.map((t) => JSON.stringify(t)).join(', ')}]`,
    `created: ${e.createdAt}`,
    `updated: ${e.updatedAt}`,
    '---',
    '',
    e.contentMd.trimEnd(),
    '',
  ];
  return lines.join('\n');
}

export function entriesToMarkdown(entries: DiaryEntry[]): string {
  return entries
    .filter((e) => !e.deletedAt)
    .sort((a, b) => a.diaryDate.localeCompare(b.diaryDate) || a.createdAt.localeCompare(b.createdAt))
    .map(entryToMarkdown)
    .join('\n');
}

export interface ParsedMarkdown {
  id: string | null;
  diaryDate: string | null;
  title: string;
  tags: string[];
  contentMd: string;
}

function unquote(v: string): string {
  const s = v.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    try { return JSON.parse(s.startsWith("'") ? `"${s.slice(1, -1)}"` : s); } catch { return s.slice(1, -1); }
  }
  return s;
}

/** 解析单个 Markdown 文件；无 frontmatter 时从文件名推断日期。 */
export function parseMarkdown(text: string, fileName = ''): ParsedMarkdown {
  let body = text.replace(/^\uFEFF/, '');
  const meta: Record<string, string> = {};
  const fm = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(body);
  if (fm) {
    body = body.slice(fm[0].length);
    for (const line of fm[1].split(/\r?\n/)) {
      const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
      if (kv) meta[kv[1].toLowerCase()] = kv[2].trim();
    }
  }
  let diaryDate: string | null = null;
  const dateCandidate = meta.date ?? meta.diarydate ?? '';
  if (isValidDiaryDate(dateCandidate)) diaryDate = dateCandidate;
  if (!diaryDate) {
    const fromName = /(\d{4}-\d{2}-\d{2})/.exec(fileName);
    if (fromName && isValidDiaryDate(fromName[1])) diaryDate = fromName[1];
  }
  if (!diaryDate) {
    // Nenrin 式 MM-DD.md：年份未知，留空由调用方决定，不猜年份
    diaryDate = null;
  }
  let title = meta.title ? unquote(meta.title) : '';
  if (!title) {
    const h1 = /^#\s+(.+)$/m.exec(body);
    if (h1) title = h1[1].trim();
  }
  let tags: string[] = [];
  if (meta.tags) {
    const inner = meta.tags.replace(/^\[|\]$/g, '');
    tags = inner.split(',').map((t) => unquote(t)).filter(Boolean);
  }
  // 正文里的 #标签 也收集（去重）
  for (const m of body.matchAll(/(?:^|\s)#([^\s#]{1,30})/g)) {
    if (!tags.includes(m[1])) tags.push(m[1]);
  }
  return {
    id: meta.id || null,
    diaryDate,
    title,
    tags,
    contentMd: body.trim(),
  };
}

export function excerpt(contentMd: string, max = 120): string {
  const plain = contentMd
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > max ? `${plain.slice(0, max)}…` : plain;
}

export function wordCount(contentMd: string): number {
  const cjk = (contentMd.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length;
  const words = (contentMd.replace(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ').match(/[A-Za-z0-9]+/g) ?? []).length;
  return cjk + words;
}

export { parseDiaryDate };
