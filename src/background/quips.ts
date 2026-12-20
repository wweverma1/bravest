import type { Quip, QuipSet } from '../shared/types';
import bundledQuips from '../generated/quips.json';
import { createResourceSync, type CheckOutcome } from './resource-sync';

export const QUIPS_URL = 'https://raw.githubusercontent.com/wweverma1/bravest/main/dist-rules/quips.json';
export const QUIPS_KEY = 'quips';
export const QUIPS_CHECK_KEY = 'quipsCheck';
export const QUIP_RETRY_ALARM = 'bravest-quip-sync-retry';
export const MAX_QUIPS_BYTES = 256 * 1024;
export const QUIP_LIMITS = { maxQuips: 500, maxChars: 90, maxId: 48, maxVersion: 64 } as const;

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const FORBIDDEN_RE = /[<>]|https?:|www\.|javascript:|\bon\w+=/i;
const CONTROL_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]/;

export function validateQuipSet(raw: unknown): QuipSet | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { version?: unknown; quips?: unknown };
  if (typeof r.version !== 'string' || !r.version || r.version.length > QUIP_LIMITS.maxVersion) return null;
  if (!Array.isArray(r.quips) || r.quips.length === 0 || r.quips.length > QUIP_LIMITS.maxQuips) return null;
  const seen = new Set<string>();
  const quips: Quip[] = [];
  for (const q of r.quips as unknown[]) {
    if (!q || typeof q !== 'object') return null;
    const { id, text } = q as { id?: unknown; text?: unknown };
    if (typeof id !== 'string' || typeof text !== 'string') return null;
    if (!ID_RE.test(id) || id.length > QUIP_LIMITS.maxId || seen.has(id)) return null;
    seen.add(id);
    const clean = text.normalize('NFC').trim();
    if (!clean || clean.length > QUIP_LIMITS.maxChars || FORBIDDEN_RE.test(clean) || CONTROL_RE.test(clean)) return null;
    quips.push({ id, text: clean });
  }
  return { version: r.version, quips };
}

const FALLBACK: QuipSet = { version: '0', quips: [{ id: 'fallback', text: 'Slop collapsed. Stay brave.' }] };

export function loadBundledQuips(): QuipSet {
  return validateQuipSet(bundledQuips) ?? FALLBACK;
}

export interface QuipDeps {
  fetchImpl?: typeof fetch;
  now?(): number;
  loadBundled?(): QuipSet;
}

const quipSync = createResourceSync<QuipSet>({
  name: 'quips',
  url: QUIPS_URL,
  storeKey: QUIPS_KEY,
  checkKey: QUIPS_CHECK_KEY,
  retryAlarm: QUIP_RETRY_ALARM,
  field: 'set',
  maxBytes: MAX_QUIPS_BYTES,
});

const toDeps = (deps: QuipDeps = {}) => ({
  validate: validateQuipSet,
  loadBundled: deps.loadBundled ?? loadBundledQuips,
  fetchImpl: deps.fetchImpl,
  now: deps.now,
});

export function checkQuips(deps: QuipDeps = {}, opts: { isRetry?: boolean } = {}): Promise<CheckOutcome> {
  return quipSync.check(toDeps(deps), opts);
}

export function checkQuipsIfStale(deps: QuipDeps, enabled: boolean): Promise<CheckOutcome | null> {
  return quipSync.checkIfStale(toDeps(deps), enabled);
}

export async function activeQuips(deps: QuipDeps = {}): Promise<QuipSet> {
  return (await quipSync.active(toDeps(deps))).data;
}
