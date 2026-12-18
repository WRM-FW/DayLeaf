import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import type { BackupFile, DiaryEntry, SyncOperation } from './domain/types';
import { newId } from './domain/types';
import {
  allMonthDays366, daysInMonth, diaryDateOf, index366, isLeapYear,
  localTimezone, monthGrid, parseDiaryDate, shiftDate, todayLocal,
} from './domain/dates';
import { entriesToMarkdown, entryToMarkdown, excerpt, parseMarkdown, wordCount } from './domain/markdown';
import { searchEntries } from './domain/search';
import { planImport } from './domain/importMerge';
import { IndexedDbDiaryRepository } from './data/indexedDbRepository';
import { WebPlatformAdapter } from './platform/adapter';
import { SyncEngine } from './sync/engine';
import { SupabaseTransport, supabase } from './sync/supabaseTransport';
import {
  formatDateTime, formatDiaryDate, formatMonthDayLong, formatMonthName,
  formatNumber, formatTime, formatYearMonth, t, weekdayNames,
} from './i18n';

type View = 'day' | 'monthDay' | 'index366' | 'search' | 'trash' | 'data';

const repo = new IndexedDbDiaryRepository();
const platform = new WebPlatformAdapter();
const transport = new SupabaseTransport();
const syncEngine = new SyncEngine(repo, transport);

function renderMd(md: string): string {
  const html = marked.parse(md, { async: false }) as string;
  return DOMPurify.sanitize(html);
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [entries, setEntries] = useState<DiaryEntry[]>([]);
  const [outboxCount, setOutboxCount] = useState(0);
  const [deviceId, setDeviceId] = useState('');
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [view, setView] = useState<View>('day');
  const today = todayLocal();
  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedMonthDay, setSelectedMonthDay] = useState(today.slice(5));
  const [calYear, setCalYear] = useState(Number(today.slice(0, 4)));
  const [calMonth, setCalMonth] = useState(Number(today.slice(5, 7)));
  const [yearFilter, setYearFilter] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState({ title: '', contentMd: '', tags: '', diaryDate: today });
  const [preview, setPreview] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [notice, setNotice] = useState('');
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [authForm, setAuthForm] = useState({ email: '', password: '' });
  const [syncing, setSyncing] = useState(false);
  const saveTimer = useRef<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const reload = useCallback(async () => {
    const [all, ops] = await Promise.all([repo.listAll(), repo.listOutbox()]);
    setEntries(all);
    setOutboxCount(ops.length);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await repo.init();
        setDeviceId(await platform.deviceId());
        await reload();
        setReady(true);
        // 持久化申请不阻塞首屏
        platform.requestPersistentStorage().then(setPersisted).catch(() => setPersisted(false));
      } catch (err) {
        setNotice(t('data.importFailed', { reason: err instanceof Error ? err.message : String(err) }));
        setReady(true);
      }
    })();
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [reload]);

  const live = useMemo(() => entries.filter((e) => !e.deletedAt), [entries]);
  const trashed = useMemo(
    () => entries.filter((e) => e.deletedAt && !e.purgedAt)
      .sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? '')),
    [entries],
  );
  const byDate = useMemo(() => {
    const map = new Map<string, DiaryEntry[]>();
    for (const e of live) {
      const arr = map.get(e.diaryDate) ?? [];
      arr.push(e);
      map.set(e.diaryDate, arr);
    }
    return map;
  }, [live]);
  const byMonthDay = useMemo(() => {
    const map = new Map<string, DiaryEntry[]>();
    for (const e of live) {
      const arr = map.get(e.monthDay) ?? [];
      arr.push(e);
      map.set(e.monthDay, arr);
    }
    return map;
  }, [live]);

  const stats = useMemo(() => ({
    writtenDays: byDate.size,
    totalEntries: live.length,
    totalWords: live.reduce((s, e) => s + wordCount(e.contentMd), 0),
    firstYear: live.length ? Math.min(...live.map((e) => e.year)) : null,
    covered366: byMonthDay.size,
  }), [live, byDate, byMonthDay]);

  const runSync = useCallback(async () => {
    const user = await transport.currentUser();
    if (!user) return;
    setSyncing(true);
    try {
      const report = await syncEngine.syncNow(navigator.onLine);
      await reload();
      if (report.status === 'ok') {
        setNotice(t('sync.done', {
          pushed: report.pushed, pulled: report.pulled, conflicts: report.conflicts,
        }));
      } else if (report.status === 'error') {
        setNotice(t('sync.failed', { reason: report.message ?? '' }));
      }
    } finally {
      setSyncing(false);
    }
  }, [reload]);

  useEffect(() => {
    if (!ready) return;
    let unsubscribe: (() => void) | null = null;
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user?.email ?? null);
      if (session?.user) {
        void runSync();
        unsubscribe = transport.subscribe(() => { void runSync(); });
      } else if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
    });
    const onOnlineSync = () => { void runSync(); };
    window.addEventListener('online', onOnlineSync);
    return () => {
      listener.subscription.unsubscribe();
      window.removeEventListener('online', onOnlineSync);
      if (unsubscribe) unsubscribe();
    };
  }, [ready, runSync]);

  const handleAuth = async (mode: 'signIn' | 'signUp') => {
    const { email, password } = authForm;
    if (!email || !password) return;
    const result = mode === 'signIn'
      ? await supabase.auth.signInWithPassword({ email, password })
      : await supabase.auth.signUp({ email, password });
    if (result.error) {
      setNotice(t('sync.authFailed', { reason: result.error.message }));
    } else if (mode === 'signUp' && !result.data.session) {
      setNotice(t('sync.confirmEmail'));
    }
  };

  const persistEntry = useCallback(async (entry: DiaryEntry, type: 'upsert' | 'delete') => {
    const op: SyncOperation = {
      opId: newId(), entryId: entry.id, type,
      baseVersion: entry.baseVersion, version: entry.version,
      payload: entry, createdAt: new Date().toISOString(), attempts: 0,
    };
    await repo.saveWithOutbox(entry, op);
    await reload();
  }, [reload]);

  const openEditor = (entry: DiaryEntry) => {
    setEditingId(entry.id);
    setDraft({
      title: entry.title, contentMd: entry.contentMd,
      tags: entry.tags.join(', '), diaryDate: entry.diaryDate,
    });
    setPreview(false);
    setSaveState('saved');
  };

  const startNew = (diaryDate: string) => {
    setEditingId('new');
    setDraft({ title: '', contentMd: '', tags: '', diaryDate });
    setPreview(false);
    setSaveState('saved');
    setView('day');
    setSelectedDate(diaryDate);
  };

  const scheduleSave = useCallback((next: typeof draft, id: string) => {
    setSaveState('unsaved');
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(async () => {
      setSaveState('saving');
      const parsed = parseDiaryDate(next.diaryDate);
      if (!parsed) { setSaveState('unsaved'); return; }
      const now = new Date().toISOString();
      const tags = next.tags.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
      if (id === 'new') {
        if (!next.title.trim() && !next.contentMd.trim()) { setSaveState('saved'); return; }
        const entry: DiaryEntry = {
          id: newId(), diaryDate: next.diaryDate, monthDay: parsed.monthDay, year: parsed.year,
          title: next.title.trim(), contentMd: next.contentMd, tags,
          timezone: localTimezone(), createdAt: now, updatedAt: now,
          version: 1, baseVersion: 0, deviceId, deletedAt: null, purgedAt: null, conflictOf: null,
        };
        await persistEntry(entry, 'upsert');
        setEditingId(entry.id);
      } else {
        const cur = entries.find((e) => e.id === id);
        if (!cur) return;
        const updated: DiaryEntry = {
          ...cur, title: next.title.trim(), contentMd: next.contentMd, tags,
          diaryDate: next.diaryDate, monthDay: parsed.monthDay, year: parsed.year,
          updatedAt: now, version: cur.version + 1, deviceId,
        };
        await persistEntry(updated, 'upsert');
      }
      setSaveState('saved');
    }, 600);
  }, [deviceId, entries, persistEntry]);

  const updateDraft = (patch: Partial<typeof draft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    if (editingId) scheduleSave(next, editingId);
  };

  const deleteEntry = async (entry: DiaryEntry) => {
    if (!window.confirm(t('entry.deleteConfirm'))) return;
    const now = new Date().toISOString();
    await persistEntry(
      { ...entry, deletedAt: now, updatedAt: now, version: entry.version + 1, deviceId },
      'delete',
    );
    if (editingId === entry.id) setEditingId(null);
  };

  const restoreEntry = async (entry: DiaryEntry) => {
    const now = new Date().toISOString();
    await persistEntry(
      { ...entry, deletedAt: null, updatedAt: now, version: entry.version + 1, deviceId },
      'upsert',
    );
  };

  const purgeEntry = async (entry: DiaryEntry) => {
    if (!window.confirm(t('trash.confirmPurge'))) return;
    const now = new Date().toISOString();
    await persistEntry(
      { ...entry, title: '', contentMd: '', tags: [], purgedAt: now, updatedAt: now, version: entry.version + 1, deviceId },
      'delete',
    );
  };

  const goDate = (diaryDate: string) => {
    setSelectedDate(diaryDate);
    setSelectedMonthDay(diaryDate.slice(5));
    setCalYear(Number(diaryDate.slice(0, 4)));
    setCalMonth(Number(diaryDate.slice(5, 7)));
    setYearFilter(null);
    setEditingId(null);
    setView('day');
  };

  const goMonthDay = (monthDay: string) => {
    setSelectedMonthDay(monthDay);
    setYearFilter(null);
    setEditingId(null);
    setView('monthDay');
  };

  const exportEntryMd = (entry: DiaryEntry) =>
    platform.saveTextFile(`${entry.diaryDate}-${entry.id.slice(0, 8)}.md`, entryToMarkdown(entry), 'text/markdown');

  const exportAllMd = () =>
    platform.saveTextFile(`DayLeaf-${today}.md`, entriesToMarkdown(live), 'text/markdown');

  const exportBackup = () => {
    const backup: BackupFile = {
      app: 'DayLeaf', formatVersion: 1, exportedAt: new Date().toISOString(), entries,
    };
    return platform.saveTextFile(`DayLeaf-backup-${today}.json`, JSON.stringify(backup, null, 2), 'application/json');
  };

  const handleImport = async (files: FileList) => {
    try {
      const incoming: DiaryEntry[] = [];
      for (const file of Array.from(files)) {
        const text = await file.text();
        if (file.name.toLowerCase().endsWith('.json')) {
          const parsed = JSON.parse(text) as BackupFile;
          if (parsed.app !== 'DayLeaf' || !Array.isArray(parsed.entries)) {
            throw new Error(file.name);
          }
          incoming.push(...parsed.entries);
        } else {
          const md = parseMarkdown(text, file.name);
          const diaryDate = md.diaryDate ?? today;
          const p = parseDiaryDate(diaryDate);
          if (!p) continue;
          const now = new Date().toISOString();
          incoming.push({
            id: md.id ?? newId(), diaryDate, monthDay: p.monthDay, year: p.year,
            title: md.title, contentMd: md.contentMd, tags: md.tags,
            timezone: localTimezone(), createdAt: now, updatedAt: now,
            version: 1, baseVersion: 0, deviceId, deletedAt: null, purgedAt: null, conflictOf: null,
          });
        }
      }
      const plan = planImport(entries, incoming);
      if (plan.toInsert.length > 0) {
        await repo.putMany(plan.toInsert);
        for (const e of plan.toInsert) {
          await repo.saveWithOutbox(e, {
            opId: newId(), entryId: e.id, type: e.deletedAt ? 'delete' : 'upsert',
            baseVersion: e.baseVersion, version: e.version, payload: e,
            createdAt: new Date().toISOString(), attempts: 0,
          });
        }
      }
      await reload();
      setNotice(t('data.importDone', {
        added: plan.toInsert.length - plan.conflictCopies,
        skipped: plan.skippedIdentical, conflicts: plan.conflictCopies,
      }));
    } catch (err) {
      setNotice(t('data.importFailed', { reason: err instanceof Error ? err.message : String(err) }));
    }
  };

  if (!ready) return <div className="loading">{t('common.loading')}</div>;

  const dayEntries = (byDate.get(selectedDate) ?? [])
    .slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const monthDayEntries = (byMonthDay.get(selectedMonthDay) ?? [])
    .slice().sort((a, b) => b.year - a.year || a.createdAt.localeCompare(b.createdAt));
  const memoryEntries = monthDayEntries.filter((e) => e.diaryDate !== selectedDate);
  const yearsForMonthDay = [...new Set(monthDayEntries.map((e) => e.year))].sort((a, b) => b - a);
  const searchHits = view === 'search' ? searchEntries(live, query) : [];
  const grid = monthGrid(calYear, calMonth);

  const renderEntryCard = (entry: DiaryEntry, showYear = false) => (
    <article key={entry.id} className="entry-card">
      <div className="entry-meta">
        <span className="entry-year">{showYear ? entry.year : formatTime(entry.createdAt)}</span>
        {entry.conflictOf && <span className="badge">{t('entry.conflictCopy')}</span>}
        <span className="entry-words">{t('day.words', { count: wordCount(entry.contentMd) })}</span>
      </div>
      {entry.title && <h3 className="entry-title">{entry.title}</h3>}
      <div
        className="entry-body md"
        dangerouslySetInnerHTML={{ __html: renderMd(entry.contentMd) }}
      />
      {entry.tags.length > 0 && (
        <div className="tags">{entry.tags.map((tag) => <span key={tag} className="tag">#{tag}</span>)}</div>
      )}
      <div className="entry-actions">
        <button onClick={() => { goDate(entry.diaryDate); openEditor(entry); }}>{t('action.edit')}</button>
        <button onClick={() => exportEntryMd(entry)}>{t('action.exportMd')}</button>
        <button className="danger" onClick={() => deleteEntry(entry)}>{t('action.delete')}</button>
      </div>
    </article>
  );

  const editor = editingId && (
    <section className="editor">
      <div className="editor-toolbar">
        <input
          type="date" value={draft.diaryDate}
          onChange={(e) => updateDraft({ diaryDate: e.target.value })}
          aria-label={t('nav.calendar')}
        />
        <div className="seg">
          <button className={!preview ? 'on' : ''} onClick={() => setPreview(false)}>{t('action.edit')}</button>
          <button className={preview ? 'on' : ''} onClick={() => setPreview(true)}>{t('action.preview')}</button>
        </div>
        <span className="save-state">
          {saveState === 'saved' ? t('editor.autosaved') : saveState === 'saving' ? t('editor.saving') : t('editor.unsaved')}
        </span>
        <button onClick={() => setEditingId(null)}>{t('action.close')}</button>
      </div>
      <input
        className="editor-title" value={draft.title} placeholder={t('editor.titlePlaceholder')}
        onChange={(e) => updateDraft({ title: e.target.value })}
      />
      {preview ? (
        <div className="md editor-preview" dangerouslySetInnerHTML={{ __html: renderMd(draft.contentMd) }} />
      ) : (
        <textarea
          className="editor-body" value={draft.contentMd} placeholder={t('editor.bodyPlaceholder')}
          onChange={(e) => updateDraft({ contentMd: e.target.value })} autoFocus
        />
      )}
      <input
        className="editor-tags" value={draft.tags} placeholder={t('editor.tagsPlaceholder')}
        onChange={(e) => updateDraft({ tags: e.target.value })}
      />
    </section>
  );

  return (
    <div className="app">
      <aside className="rail">
        <div className="brand">
          <img className="brand-logo" src={`${import.meta.env.BASE_URL}logo.png`} alt="" aria-hidden />
          <div>
            <div className="brand-name">{t('app.name')}</div>
            <div className="brand-tag">{t('app.tagline')}</div>
          </div>
        </div>

        <div className="rail-search">
          <input
            value={query} placeholder={t('search.placeholder')}
            onChange={(e) => { setQuery(e.target.value); setView(e.target.value ? 'search' : 'day'); }}
          />
        </div>

        <nav className="rail-nav">
          <button className={view === 'day' ? 'on' : ''} onClick={() => goDate(today)}>{t('nav.today')}</button>
          <button className={view === 'index366' ? 'on' : ''} onClick={() => setView('index366')}>{t('nav.index366')}</button>
          <button className={view === 'monthDay' ? 'on' : ''} onClick={() => goMonthDay(today.slice(5))}>{t('nav.memories')}</button>
          <button className={view === 'trash' ? 'on' : ''} onClick={() => setView('trash')}>
            {t('nav.trash')}{trashed.length > 0 ? ` (${trashed.length})` : ''}
          </button>
          <button className={view === 'data' ? 'on' : ''} onClick={() => setView('data')}>{t('nav.data')}</button>
        </nav>

        <section className="mini-cal">
          <header>
            <button aria-label={t('action.prevMonth')} onClick={() => {
              const m = calMonth === 1 ? 12 : calMonth - 1;
              setCalMonth(m); if (calMonth === 1) setCalYear(calYear - 1);
            }}>‹</button>
            <span>{formatYearMonth(calYear, calMonth)}</span>
            <button aria-label={t('action.nextMonth')} onClick={() => {
              const m = calMonth === 12 ? 1 : calMonth + 1;
              setCalMonth(m); if (calMonth === 12) setCalYear(calYear + 1);
            }}>›</button>
          </header>
          <div className="mini-cal-grid head">
            {weekdayNames().map((w, i) => <span key={i}>{w}</span>)}
          </div>
          <div className="mini-cal-grid">
            {grid.map((d) => {
              const p = parseDiaryDate(d)!;
              const inMonth = p.month === calMonth;
              const has = byDate.has(d);
              return (
                <button
                  key={d}
                  className={[
                    inMonth ? '' : 'dim', has ? 'has' : '',
                    d === selectedDate && view === 'day' ? 'sel' : '',
                    d === today ? 'today' : '',
                  ].join(' ')}
                  onClick={() => goDate(d)}
                >
                  {p.day}
                </button>
              );
            })}
          </div>
          <button className="back-today" onClick={() => goDate(today)}>
            {t('action.backToToday')} · {today.slice(5)}
          </button>
        </section>

        <dl className="rail-stats">
          <div><dt>{t('calendar.writtenDays')}</dt><dd>{formatNumber(stats.writtenDays)} / 366</dd></div>
          <div><dt>{t('calendar.totalEntries')}</dt><dd>{formatNumber(stats.totalEntries)}</dd></div>
          <div><dt>{t('calendar.totalWords')}</dt><dd>{formatNumber(stats.totalWords)}</dd></div>
          <div><dt>{t('calendar.firstYear')}</dt><dd>{stats.firstYear ?? '—'}</dd></div>
          <div><dt>{t('calendar.files366')}</dt><dd>{formatNumber(stats.covered366)} / 366</dd></div>
        </dl>

        <div className="rail-foot">
          <span className={online ? 'dot on' : 'dot'} />
          {online ? t('common.online') : t('common.offline')}
        </div>
      </aside>

      <main className="main">
        {view === 'day' && (
          <>
            <header className="day-head">
              <div className="eyebrow">— {selectedDate} · {formatDiaryDate(selectedDate)}</div>
              <div className="day-head-row">
                <h1>{selectedDate.slice(5)}</h1>
                <span className="day-sub">{formatMonthDayLong(selectedDate.slice(5))}</span>
                <span className="spacer" />
                <button aria-label={t('action.prevDay')} onClick={() => goDate(shiftDate(selectedDate, -1))}>‹</button>
                <button aria-label={t('action.nextDay')} onClick={() => goDate(shiftDate(selectedDate, 1))}>›</button>
                <button className="primary" onClick={() => startNew(selectedDate)}>{t('action.newEntry')}</button>
              </div>
              <div className="year-chips">
                <button className={yearFilter === null ? 'on' : ''} onClick={() => goMonthDay(selectedMonthDay)}>
                  {t('common.all')} · {monthDayEntries.length}
                </button>
                {yearsForMonthDay.map((y) => (
                  <button
                    key={y}
                    className={y === Number(selectedDate.slice(0, 4)) ? 'on' : ''}
                    onClick={() => {
                      const d = diaryDateOf(y, Number(selectedMonthDay.slice(0, 2)), Number(selectedMonthDay.slice(3, 5)));
                      goDate(d);
                    }}
                  >
                    {y}
                  </button>
                ))}
              </div>
            </header>
            {editor}
            {dayEntries.length === 0 && !editingId ? (
              <div className="empty">
                <img className="empty-logo" src={`${import.meta.env.BASE_URL}logo.png`} alt="" aria-hidden />
                <p>{t('day.empty')}</p>
                <button className="primary" onClick={() => startNew(selectedDate)}>{t('day.writeFirst')}</button>
              </div>
            ) : (
              dayEntries.filter((e) => e.id !== editingId).map((e) => renderEntryCard(e))
            )}
          </>
        )}

        {view === 'monthDay' && (
          <>
            <header className="day-head">
              <div className="eyebrow">— {t('memories.title')} · {selectedMonthDay}.md</div>
              <div className="day-head-row">
                <h1>{selectedMonthDay}</h1>
                <span className="day-sub">{formatMonthDayLong(selectedMonthDay)}</span>
                <span className="spacer" />
                <span className="muted">{t('day.entriesCount', { count: monthDayEntries.length })}</span>
              </div>
              <div className="year-chips">
                <button className={yearFilter === null ? 'on' : ''} onClick={() => setYearFilter(null)}>
                  {t('common.all')} · {monthDayEntries.length}
                </button>
                {yearsForMonthDay.map((y) => (
                  <button key={y} className={yearFilter === y ? 'on' : ''} onClick={() => setYearFilter(y)}>{y}</button>
                ))}
              </div>
            </header>
            {monthDayEntries.length === 0 ? (
              <div className="empty"><p>{t('memories.empty')}</p></div>
            ) : (
              monthDayEntries
                .filter((e) => yearFilter === null || e.year === yearFilter)
                .map((e) => renderEntryCard(e, true))
            )}
          </>
        )}

        {view === 'index366' && (
          <Index366
            byMonthDay={byMonthDay}
            live={live}
            covered={stats.covered366}
            onPick={goMonthDay}
          />
        )}

        {view === 'search' && (
          <>
            <header className="day-head">
              <div className="eyebrow">— {t('nav.search')}</div>
              <div className="day-head-row"><h1 className="h1-small">{query || t('nav.search')}</h1></div>
              <p className="muted">{t('search.hint')}</p>
            </header>
            {searchHits.length === 0 ? (
              <div className="empty"><p>{t('search.empty')}</p></div>
            ) : searchHits.map(({ entry, snippet }) => (
              <article key={entry.id} className="entry-card clickable" onClick={() => goDate(entry.diaryDate)}>
                <div className="entry-meta">
                  <span className="entry-year">{entry.diaryDate}</span>
                  <span className="entry-words">{t('day.words', { count: wordCount(entry.contentMd) })}</span>
                </div>
                <h3 className="entry-title">{entry.title || t('entry.untitled')}</h3>
                <p className="snippet">{snippet}</p>
              </article>
            ))}
          </>
        )}

        {view === 'trash' && (
          <>
            <header className="day-head">
              <div className="eyebrow">— {t('trash.title')}</div>
              <div className="day-head-row"><h1 className="h1-small">{t('trash.title')}</h1></div>
            </header>
            {trashed.length === 0 ? (
              <div className="empty"><p>{t('trash.empty')}</p></div>
            ) : trashed.map((e) => (
              <article key={e.id} className="entry-card">
                <div className="entry-meta">
                  <span className="entry-year">{e.diaryDate}</span>
                  <span className="muted">{t('trash.deletedAt', { date: formatDateTime(e.deletedAt!) })}</span>
                </div>
                <h3 className="entry-title">{e.title || t('entry.untitled')}</h3>
                <p className="snippet">{excerpt(e.contentMd)}</p>
                <div className="entry-actions">
                  <button onClick={() => restoreEntry(e)}>{t('action.restore')}</button>
                  <button className="danger" onClick={() => purgeEntry(e)}>{t('action.purge')}</button>
                </div>
              </article>
            ))}
          </>
        )}

        {view === 'data' && (
          <>
            <header className="day-head">
              <div className="eyebrow">— {t('data.title')}</div>
              <div className="day-head-row"><h1 className="h1-small">{t('data.title')}</h1></div>
            </header>
            {notice && <div className="notice">{notice}</div>}
            <section className="data-block">
              <div className="data-label">{t('data.localFirst')}</div>
              <div>
                <h3>{t('data.syncStatus')}</h3>
                <p>{syncEngine.configured ? t('common.online') : t('data.syncLocalOnly')}</p>
                <p className="muted">
                  {t('data.outbox')}：{formatNumber(outboxCount)} · {t('data.device')}：{deviceId.slice(0, 8)}…
                </p>
                <p className="muted">
                  {t('data.storage')}：{persisted ? t('data.storagePersisted') : t('data.storageNotPersisted')}
                </p>
              </div>
            </section>
            <section className="data-block">
              <div className="data-label">{t('sync.title')}</div>
              <div>
                <p>{t('sync.desc')}</p>
                {userEmail ? (
                  <>
                    <p className="muted">{t('sync.signedInAs', { email: userEmail })}</p>
                    <div className="row-gap">
                      <button className="primary" disabled={syncing} onClick={() => void runSync()}>
                        {syncing ? t('sync.syncing') : t('sync.now')}
                      </button>
                      <button onClick={() => void supabase.auth.signOut()}>{t('sync.signOut')}</button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="muted">{t('sync.notSignedIn')}</p>
                    <div className="auth-form">
                      <input
                        type="email" autoComplete="email" placeholder={t('sync.email')}
                        value={authForm.email}
                        onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                      />
                      <input
                        type="password" autoComplete="current-password" placeholder={t('sync.password')}
                        value={authForm.password}
                        onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                      />
                      <div className="row-gap">
                        <button className="primary" onClick={() => void handleAuth('signIn')}>{t('sync.signIn')}</button>
                        <button onClick={() => void handleAuth('signUp')}>{t('sync.signUp')}</button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </section>
            <section className="data-block">
              <div className="data-label">{t('action.import')}</div>
              <div>
                <p>{t('data.importDesc')}</p>
                <input
                  ref={fileInput} type="file" accept=".md,.markdown,.json" multiple hidden
                  onChange={(e) => { if (e.target.files) handleImport(e.target.files); e.target.value = ''; }}
                />
                <button className="primary" onClick={() => fileInput.current?.click()}>{t('action.import')}</button>
              </div>
            </section>
            <section className="data-block">
              <div className="data-label">{t('action.exportBackup')}</div>
              <div>
                <p>{t('data.backupDesc')}</p>
                <div className="row-gap">
                  <button className="primary" onClick={exportBackup}>{t('action.exportBackup')}</button>
                  <button onClick={exportAllMd}>{t('action.exportAllMd')}</button>
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      {(view === 'day' || view === 'monthDay') && (
        <aside className="memories">
          <header>
            <span>{t('memories.title')}</span>
            <button onClick={() => goMonthDay(selectedMonthDay)}>{t('common.all')}</button>
          </header>
          {memoryEntries.length === 0 ? (
            <p className="muted small">{t('memories.empty')}</p>
          ) : memoryEntries.map((e) => {
            const currentYear = Number(today.slice(0, 4));
            const diff = currentYear - e.year;
            return (
              <article key={e.id} className="memory-card" onClick={() => goDate(e.diaryDate)}>
                <div className="memory-year">
                  {e.year}
                  <span>{diff === 0 ? t('memories.thisYear') : t('memories.yearsAgo', { years: diff })}</span>
                </div>
                {e.title && <div className="memory-title">{e.title}</div>}
                <p>{excerpt(e.contentMd, 90)}</p>
                <div className="memory-foot">{t('day.words', { count: wordCount(e.contentMd) })}</div>
              </article>
            );
          })}
        </aside>
      )}
    </div>
  );
}

function Index366({ byMonthDay, live, covered, onPick }: {
  byMonthDay: Map<string, DiaryEntry[]>;
  live: DiaryEntry[];
  covered: number;
  onPick: (monthDay: string) => void;
}) {
  const years = [...new Set(live.map((e) => e.year))].sort((a, b) => a - b);
  const yearRange = years.length ? `${years[0]}–${years[years.length - 1]}` : '—';
  const cx = 130;
  const cy = 130;
  const ringYears = years.slice(-8);
  return (
    <>
      <header className="day-head">
        <div className="eyebrow">— 366</div>
        <div className="day-head-row"><h1 className="h1-small">{t('index366.title')}</h1></div>
        <p className="muted">{t('index366.subtitle', { covered })}</p>
      </header>

      <section className="ring-wrap">
        <svg viewBox="0 0 260 260" className="ring" role="img" aria-label={t('index366.title')}>
          {ringYears.map((year, yi) => {
            const r = 118 - yi * 13;
            const written = new Set(
              live.filter((e) => e.year === year).map((e) => e.monthDay),
            );
            return (
              <g key={year}>
                <circle cx={cx} cy={cy} r={r} className="ring-track" />
                {[...written].map((md) => {
                  const idx = index366(md);
                  const a0 = (idx / 366) * Math.PI * 2 - Math.PI / 2;
                  const a1 = ((idx + 1) / 366) * Math.PI * 2 - Math.PI / 2;
                  const x0 = cx + r * Math.cos(a0);
                  const y0 = cy + r * Math.sin(a0);
                  const x1 = cx + r * Math.cos(a1);
                  const y1 = cy + r * Math.sin(a1);
                  return (
                    <path
                      key={md}
                      d={`M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}`}
                      className="ring-arc"
                      style={{ opacity: 0.45 + (yi / Math.max(1, ringYears.length)) * 0.55 }}
                    />
                  );
                })}
              </g>
            );
          })}
          <text x={cx} y={cy - 4} className="ring-center-num">{covered}</text>
          <text x={cx} y={cy + 16} className="ring-center-label">/ 366 · {t('index366.ringCenter')}</text>
        </svg>
        <div className="ring-legend">
          <div className="ring-years">{yearRange}</div>
          {ringYears.slice().reverse().map((y) => (
            <div key={y} className="legend-row">
              <span className="legend-dot" />
              <span>{y}</span>
              <span className="muted">
                {formatNumber(new Set(live.filter((e) => e.year === y).map((e) => e.diaryDate)).size)}
                {isLeapYear(y) ? ' / 366' : ' / 365'}
              </span>
            </div>
          ))}
        </div>
      </section>

      <section className="heat">
        {Array.from({ length: 12 }, (_, mi) => mi + 1).map((month) => (
          <div key={month} className="heat-month">
            <div className="heat-title">{formatMonthName(month)}</div>
            <div className="heat-grid">
              {Array.from({ length: daysInMonth(2024, month) }, (_, di) => di + 1).map((day) => {
                const md = `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const count = byMonthDay.get(md)?.length ?? 0;
                const level = count === 0 ? 0 : count === 1 ? 1 : count === 2 ? 2 : 3;
                return (
                  <button
                    key={md}
                    className={`heat-cell l${level}`}
                    title={`${md} · ${count}`}
                    aria-label={`${md} · ${count}`}
                    onClick={() => onPick(md)}
                  />
                );
              })}
            </div>
          </div>
        ))}
      </section>
      <p className="muted small">{allMonthDays366().length} · 02-29 ✓</p>
    </>
  );
}
