import type { EngineId, HiddenEntry, Verdict } from '../shared/types';
import { knownReason } from './platform';
import { readKey, removeKey, updateKey } from './storage';

export const HIDDEN_LOG_PREFIX = 'hiddenLog:';
export const MAX_ENTRIES_PER_TAB = 300;
const SNIPPET_MAX = 200;

export const hiddenLogKey = (tabId: number) => `${HIDDEN_LOG_PREFIX}${tabId}`;

const ENGINE_IDS: readonly string[] = ['layer1', 'nano', 'ollama', 'llamacpp', 'transformers', 'byok', 'lmstudio'];

function sanitizeVerdict(v: Verdict): Verdict {
  const confidence = Number(v.confidence);
  const out: Verdict = {
    isSlop: v.isSlop,
    confidence: Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0,
    reasonCode: knownReason(v.reasonCode),
    shortLabel: typeof v.shortLabel === 'string' ? v.shortLabel.slice(0, 64) : '',
    layer: v.layer === 2 ? 2 : 1,
  };
  if (typeof v.engine === 'string' && ENGINE_IDS.includes(v.engine)) out.engine = v.engine as EngineId;
  return out;
}

const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v ? v.slice(0, max) : undefined);

export function sanitizeEntry(raw: unknown): HiddenEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Partial<HiddenEntry>;
  if (typeof e.hash !== 'string' || !e.hash || e.hash.length > 128) return null;
  if (!e.verdict || typeof e.verdict !== 'object' || typeof e.verdict.isSlop !== 'boolean') return null;
  return {
    hash: e.hash,
    kind: e.kind ?? 'block',
    domain: str(e.domain, 253) ?? '',
    url: str(e.url, 2048),
    title: str(e.title, 300),
    snippet: str(e.snippet, SNIPPET_MAX) ?? '',
    authorId: str(e.authorId, 200),
    linkDomain: str(e.linkDomain, 253),
    verdict: sanitizeVerdict(e.verdict),
    signals: Array.isArray(e.signals) ? e.signals.filter((s) => typeof s === 'string').slice(0, 20) : [],
    ruleIds: Array.isArray(e.ruleIds) ? e.ruleIds.filter((s) => typeof s === 'string').slice(0, 20) : undefined,
    ts: typeof e.ts === 'number' ? e.ts : Date.now(),
    decision: e.decision === 'slop' || e.decision === 'not-slop' ? e.decision : undefined,
  };
}

export function appendEntries(list: HiddenEntry[], incoming: HiddenEntry[]): HiddenEntry[] {
  const byHash = new Map(list.map((e) => [e.hash, e] as const));
  for (const e of incoming) {
    const prev = byHash.get(e.hash);
    byHash.delete(e.hash);
    byHash.set(e.hash, prev ? { ...e, decision: prev.decision ?? e.decision } : e);
  }
  const all = [...byHash.values()];
  return all.length > MAX_ENTRIES_PER_TAB ? all.slice(all.length - MAX_ENTRIES_PER_TAB) : all;
}

export async function logHidden(tabId: number, entries: unknown[]): Promise<HiddenEntry[]> {
  const clean = entries.map(sanitizeEntry).filter((e): e is HiddenEntry => !!e);
  if (!clean.length) return clean;
  await updateKey<HiddenEntry[]>('session', hiddenLogKey(tabId), [], (list) => appendEntries(list, clean));
  return clean;
}

export function hiddenLog(tabId: number): Promise<HiddenEntry[]> {
  return readKey<HiddenEntry[]>('session', hiddenLogKey(tabId), []);
}

export async function findEntry(tabId: number | undefined, hash: string): Promise<HiddenEntry | undefined> {
  if (tabId === undefined) return undefined;
  return (await hiddenLog(tabId)).find((e) => e.hash === hash);
}

export async function setDecision(
  tabId: number | undefined,
  hash: string,
  decision: 'slop' | 'not-slop',
): Promise<{ entry?: HiddenEntry; previous?: 'slop' | 'not-slop' }> {
  if (tabId === undefined) return {};
  let result: { entry?: HiddenEntry; previous?: 'slop' | 'not-slop' } = {};
  await updateKey<HiddenEntry[]>('session', hiddenLogKey(tabId), [], (list) => {
    const idx = list.findIndex((e) => e.hash === hash);
    if (idx < 0) return list;
    const entry = { ...list[idx], decision };
    result = { entry, previous: list[idx].decision };
    return [...list.slice(0, idx), entry, ...list.slice(idx + 1)];
  });
  return result;
}

export async function clearTabLog(tabId: number): Promise<void> {
  await removeKey('session', hiddenLogKey(tabId));
}
