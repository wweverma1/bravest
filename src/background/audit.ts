import type { AuditItem, HiddenEntry } from '../shared/types';
import { readKey, updateKey } from './storage';

export const AUDIT_POOL_KEY = 'auditPool';
export const AUDIT_STATS_KEY = 'auditStats';
export const AUDIT_POOL_MAX = 300;
export const AUDIT_SAMPLE_MAX = 20;

export interface AuditPoolEntry extends AuditItem {
  signals: string[];
  authorId?: string;
  audited?: boolean;
  decision?: 'slop' | 'not-slop';
}

export interface AuditStats {
  sampled: number;
  correct: number;
}

export function toPoolEntry(e: HiddenEntry): AuditPoolEntry {
  const { usage: _usage, ...verdict } = e.verdict;
  const out: AuditPoolEntry = {
    hash: e.hash,
    domain: e.domain,
    kind: e.kind,
    snippet: e.snippet,
    verdict,
    ts: e.ts,
    signals: e.signals.slice(0, 20),
  };
  if (e.title) out.title = e.title;
  if (e.authorId) out.authorId = e.authorId;
  if (e.decision) out.decision = e.decision;
  return out;
}

export function addToPool(pool: AuditPoolEntry[], entries: HiddenEntry[], max = AUDIT_POOL_MAX): AuditPoolEntry[] {
  const byHash = new Map(pool.map((p) => [p.hash, p] as const));
  for (const e of entries) {
    if (!e.verdict?.isSlop) continue;
    const prev = byHash.get(e.hash);
    byHash.delete(e.hash);
    const next = toPoolEntry(e);
    byHash.set(e.hash, prev ? { ...next, audited: prev.audited, decision: prev.decision ?? next.decision } : next);
  }
  const all = [...byHash.values()];
  return all.length > max ? all.slice(all.length - max) : all;
}

export function samplePool(pool: AuditPoolEntry[], n: number, random: () => number = Math.random): AuditItem[] {
  const k = Math.max(0, Math.min(AUDIT_SAMPLE_MAX, Math.floor(Number(n) || 0)));
  const open = pool.filter((p) => !p.audited && !p.decision);
  for (let i = open.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [open[i], open[j]] = [open[j], open[i]];
  }
  return open.slice(0, k).map((p) => {
    const item: AuditItem = { hash: p.hash, domain: p.domain, kind: p.kind, snippet: p.snippet, verdict: p.verdict, ts: p.ts };
    if (p.title) item.title = p.title;
    return item;
  });
}

export async function addHiddenToPool(entries: HiddenEntry[]): Promise<void> {
  if (!entries.length) return;
  await updateKey<AuditPoolEntry[]>('local', AUDIT_POOL_KEY, [], (pool) => addToPool(Array.isArray(pool) ? pool : [], entries));
}

export async function auditSample(n: number, random?: () => number): Promise<AuditItem[]> {
  return samplePool(await readKey<AuditPoolEntry[]>('local', AUDIT_POOL_KEY, []), n, random);
}

export async function findPoolEntry(hash: string): Promise<AuditPoolEntry | undefined> {
  return (await readKey<AuditPoolEntry[]>('local', AUDIT_POOL_KEY, [])).find((p) => p.hash === hash);
}

export async function markPool(hash: string, patch: Partial<Pick<AuditPoolEntry, 'audited' | 'decision'>>): Promise<AuditPoolEntry | undefined> {
  let found: AuditPoolEntry | undefined;
  await updateKey<AuditPoolEntry[]>('local', AUDIT_POOL_KEY, [], (pool) => {
    const idx = pool.findIndex((p) => p.hash === hash);
    if (idx < 0) return pool;
    found = pool[idx];
    const next = [...pool];
    next[idx] = { ...pool[idx], ...patch };
    return next;
  });
  return found;
}

export async function recordAuditTally(correct: boolean): Promise<AuditStats> {
  return updateKey<AuditStats>('local', AUDIT_STATS_KEY, { sampled: 0, correct: 0 }, (s) => ({
    sampled: s.sampled + 1,
    correct: s.correct + (correct ? 1 : 0),
  }));
}

export function readAuditStats(): Promise<AuditStats> {
  return readKey<AuditStats>('local', AUDIT_STATS_KEY, { sampled: 0, correct: 0 });
}
