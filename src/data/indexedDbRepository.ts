import { openDB, type IDBPDatabase } from 'idb';
import type { DiaryEntry, SyncOperation } from '../domain/types';
import type { DiaryRepository } from './repository';

const DB_NAME = 'dayleaf';
const DB_VERSION = 1;

export class IndexedDbDiaryRepository implements DiaryRepository {
  private db: IDBPDatabase | null = null;

  async init(): Promise<void> {
    this.db = await openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        const entries = db.createObjectStore('entries', { keyPath: 'id' });
        entries.createIndex('by-monthDay', 'monthDay');
        entries.createIndex('by-diaryDate', 'diaryDate');
        db.createObjectStore('outbox', { keyPath: 'opId' });
        db.createObjectStore('meta', { keyPath: 'key' });
      },
    });
  }

  private get database(): IDBPDatabase {
    if (!this.db) throw new Error('Repository not initialized');
    return this.db;
  }

  async listAll(): Promise<DiaryEntry[]> {
    return (await this.database.getAll('entries')) as DiaryEntry[];
  }

  async getById(id: string): Promise<DiaryEntry | null> {
    return ((await this.database.get('entries', id)) as DiaryEntry | undefined) ?? null;
  }

  async saveWithOutbox(entry: DiaryEntry, op: SyncOperation | null): Promise<void> {
    const tx = this.database.transaction(['entries', 'outbox'], 'readwrite');
    await tx.objectStore('entries').put(entry);
    if (op) await tx.objectStore('outbox').put(op);
    await tx.done;
  }

  async putMany(entries: DiaryEntry[]): Promise<void> {
    const tx = this.database.transaction('entries', 'readwrite');
    for (const e of entries) await tx.store.put(e);
    await tx.done;
  }

  async listOutbox(): Promise<SyncOperation[]> {
    const ops = (await this.database.getAll('outbox')) as SyncOperation[];
    return ops.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async removeOutbox(opIds: string[]): Promise<void> {
    const tx = this.database.transaction('outbox', 'readwrite');
    for (const id of opIds) await tx.store.delete(id);
    await tx.done;
  }

  async getMeta(key: string): Promise<string | null> {
    const row = (await this.database.get('meta', key)) as { key: string; value: string } | undefined;
    return row?.value ?? null;
  }

  async setMeta(key: string, value: string): Promise<void> {
    await this.database.put('meta', { key, value });
  }
}
