import type { AuthorStats } from '../shared/types';
import { updateAuthor } from '../filters/authors';
import { readKey, updateKey } from './storage';
import { platformOf } from './platform';

export const AUTHORS_KEY = 'authors';
export const MAX_AUTHORS = 5000;
export const AUTHOR_SNAPSHOT_LIMIT = 2000;
export const CLEAN_EVIDENCE_PER_NOT_SLOP_DECISION = 3;
export const SLOP_EVIDENCE_PER_SLOP_DECISION = 2;

export type AuthorTable = Record<string, AuthorStats>;

export interface AuthorEvidence {
  domain: string;
  authorId: string;
  slop: number;
  clean: number;
}

export function authorKey(domain: string, authorId: string | undefined): string | null {
  if (typeof authorId !== 'string') return null;
  const id = authorId.trim().slice(0, 200);
  if (!id) return null;
  return `${platformOf(domain)}:${id}`;
}

export function pruneAuthors(table: AuthorTable, max = MAX_AUTHORS): AuthorTable {
  const keys = Object.keys(table);
  if (keys.length <= max) return table;
  const keep = keys.sort((a, b) => table[b].updatedAt - table[a].updatedAt).slice(0, max);
  const out: AuthorTable = {};
  for (const k of keep) out[k] = table[k];
  return out;
}

export function applyAuthorEvidence(table: AuthorTable, evidence: AuthorEvidence[], now: number, max = MAX_AUTHORS): AuthorTable {
  const next: AuthorTable = { ...table };
  let changed = false;
  for (const e of evidence) {
    const key = authorKey(e.domain, e.authorId);
    if (!key || (!(e.slop > 0) && !(e.clean > 0))) continue;
    next[key] = updateAuthor(next[key], { slop: e.slop, clean: e.clean }, now);
    changed = true;
  }
  return changed ? pruneAuthors(next, max) : table;
}

export async function recordAuthorEvidence(evidence: AuthorEvidence[], now = Date.now()): Promise<void> {
  if (!evidence.length) return;
  await updateKey<AuthorTable>('local', AUTHORS_KEY, {}, (t) => applyAuthorEvidence(t, evidence, now));
}

export function decisionEvidence(decision: 'slop' | 'not-slop'): { slop: number; clean: number } {
  return decision === 'slop' ? { slop: SLOP_EVIDENCE_PER_SLOP_DECISION, clean: 0 } : { slop: 0, clean: CLEAN_EVIDENCE_PER_NOT_SLOP_DECISION };
}

export function authorSnapshot(table: AuthorTable, limit = AUTHOR_SNAPSHOT_LIMIT): AuthorTable {
  const keys = Object.keys(table);
  if (keys.length <= limit) return { ...table };
  const out: AuthorTable = {};
  for (const k of keys.sort((a, b) => table[b].updatedAt - table[a].updatedAt).slice(0, limit)) out[k] = table[k];
  return out;
}

export async function getAuthorSnapshot(): Promise<AuthorTable> {
  return authorSnapshot(await readKey<AuthorTable>('local', AUTHORS_KEY, {}));
}
