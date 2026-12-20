import type { Verdict } from '../shared/types';

export const MODEL_VERDICT_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const STORE = 'verdicts';

interface Row {
  hash: string;
  verdict: Verdict;
  ts: number;
  sticky: 0 | 1;
}

function isSticky(v: Verdict): boolean {
  return v.reasonCode === 'user-override';
}

function promisify<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });
}

export class VerdictCache {
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private memory = new Map<string, Row>();
  private now: () => number;

  constructor(
    private readonly dbName = 'bravest',
    private readonly maxEntries = 50000,
    clock: () => number = () => Date.now(),
  ) {
    this.now = clock;
  }

  private open(): Promise<IDBDatabase | null> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase | null>((resolve) => {
        try {
          if (typeof indexedDB === 'undefined' || !indexedDB) return resolve(null);
          const req = indexedDB.open(this.dbName, 1);
          req.onupgradeneeded = () => {
            const store = req.result.createObjectStore(STORE, { keyPath: 'hash' });
            store.createIndex('ts', 'ts');
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
          req.onblocked = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return this.dbPromise;
  }

  private expired(row: Row, now: number): boolean {
    return !row.sticky && now - row.ts > MODEL_VERDICT_TTL_MS;
  }

  async get(hashes: string[]): Promise<(Verdict | null)[]> {
    if (!hashes.length) return [];
    const db = await this.open();
    const now = this.now();
    if (!db) {
      return hashes.map((h) => {
        const row = this.memory.get(h);
        if (!row) return null;
        if (this.expired(row, now)) {
          this.memory.delete(h);
          return null;
        }
        return row.verdict;
      });
    }
    const tx = db.transaction(STORE, 'readonly');
    const store = tx.objectStore(STORE);
    const rows = await Promise.all(hashes.map((h) => promisify(store.get(h) as IDBRequest<Row | undefined>)));
    const stale = hashes.filter((_, i) => rows[i] && this.expired(rows[i]!, now));
    if (stale.length) void this.remove(db, stale);
    return rows.map((r) => (r && !this.expired(r, now) ? r.verdict : null));
  }

  private async remove(db: IDBDatabase, hashes: string[]): Promise<void> {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      for (const h of hashes) store.delete(h);
      await txDone(tx);
    } catch {
      return;
    }
  }

  async put(entries: { hash: string; verdict: Verdict }[]): Promise<void> {
    if (!entries.length) return;
    const db = await this.open();
    const ts = this.now();
    if (!db) {
      for (const { hash, verdict } of entries) {
        const existing = this.memory.get(hash);
        if (existing?.sticky && !isSticky(verdict)) continue;
        this.memory.delete(hash);
        this.memory.set(hash, { hash, verdict, ts, sticky: isSticky(verdict) ? 1 : 0 });
      }
      this.pruneMemory();
      return;
    }
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    for (const { hash, verdict } of entries) {
      const req = store.get(hash) as IDBRequest<Row | undefined>;
      req.onsuccess = () => {
        const existing = req.result;
        if (existing?.sticky && !isSticky(verdict)) return;
        store.put({ hash, verdict, ts, sticky: isSticky(verdict) ? 1 : 0 } satisfies Row);
      };
    }
    await txDone(tx);
    await this.prune(db);
  }

  private pruneMemory(): void {
    if (this.memory.size <= this.maxEntries) return;
    const evictable = [...this.memory.values()].filter((r) => !r.sticky).sort((a, b) => a.ts - b.ts);
    let excess = this.memory.size - this.maxEntries;
    for (const r of evictable) {
      if (excess-- <= 0) break;
      this.memory.delete(r.hash);
    }
  }

  private async prune(db: IDBDatabase): Promise<void> {
    const total = await promisify(db.transaction(STORE, 'readonly').objectStore(STORE).count());
    let excess = total - this.maxEntries;
    if (excess <= 0) return;
    const tx = db.transaction(STORE, 'readwrite');
    const cursorReq = tx.objectStore(STORE).index('ts').openCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor || excess <= 0) return;
      const row = cursor.value as Row;
      if (!row.sticky) {
        cursor.delete();
        excess--;
      }
      cursor.continue();
    };
    await txDone(tx);
  }

  async clear(): Promise<void> {
    this.memory.clear();
    const db = await this.open();
    if (!db) return;
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    await txDone(tx);
  }

  async count(): Promise<number> {
    const db = await this.open();
    if (!db) return this.memory.size;
    return promisify(db.transaction(STORE, 'readonly').objectStore(STORE).count());
  }
}
