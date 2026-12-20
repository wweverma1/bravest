import type { CompiledRules } from '../shared/types';
import { readKey, removeKey, updateKey, writeKey } from './storage';

export const RULES_URL = 'https://raw.githubusercontent.com/wweverma1/bravest/main/dist-rules/rules.json';
export const RULES_KEY = 'rules';
export const RULES_CHECK_KEY = 'rulesCheck';
export const RULE_SYNC_ALARM = 'bravest-rule-sync';
export const RULE_RETRY_ALARM = 'bravest-rule-sync-retry';
export const SYNC_PERIOD_MINUTES = 360;
export const RETRY_DELAY_MINUTES = 5;
export const STALE_AFTER_MS = SYNC_PERIOD_MINUTES * 60_000;
export const MIN_ATTEMPT_GAP_MS = RETRY_DELAY_MINUTES * 60_000;
export const MAX_RULES_BYTES = 3 * 1024 * 1024;

export interface StoredRules {
  version: string;
  fetchedAt: number;
  etag?: string;
  lastModified?: string;
  rules: CompiledRules;
}

export interface RulesCheckState {
  lastChecked?: number;
  lastUpdated?: number;
  lastAttempt?: number;
  lastError?: string;
  failures: number;
}

export interface RuleDeps {
  validateRules(raw: unknown): CompiledRules | null;
  loadBundledRules(): CompiledRules;
  fetchImpl?: typeof fetch;
  now?(): number;
}

export type CheckOutcome = 'updated' | 'not-modified' | 'same-version' | 'invalid' | 'older' | 'failed' | 'disabled';

export interface RulesInfo {
  version: string;
  counts: Record<string, number>;
  lastChecked?: number;
  lastUpdated?: number;
  source: 'bundled' | 'remote';
}

export function compareVersions(a: string, b: string): number {
  const da = a.split('-')[0] ?? '';
  const db = b.split('-')[0] ?? '';
  return da === db ? 0 : da > db ? 1 : -1;
}

function alarmsApi(): typeof chrome.alarms | undefined {
  return (globalThis as { chrome?: typeof chrome }).chrome?.alarms;
}

async function scheduleRetry(): Promise<void> {
  const alarms = alarmsApi();
  if (!alarms) return;
  try {
    await alarms.create(RULE_RETRY_ALARM, { delayInMinutes: RETRY_DELAY_MINUTES });
  } catch {
    void 0;
  }
}

function patchCheck(patch: Partial<RulesCheckState> | ((s: RulesCheckState) => Partial<RulesCheckState>)): Promise<RulesCheckState> {
  return updateKey<RulesCheckState>('local', RULES_CHECK_KEY, { failures: 0 }, (s) => ({
    ...s,
    ...(typeof patch === 'function' ? patch(s) : patch),
  }));
}

export async function readStoredRules(deps: RuleDeps): Promise<StoredRules | null> {
  const stored = await readKey<StoredRules | null>('local', RULES_KEY, null);
  if (!stored || typeof stored !== 'object' || !stored.rules) return null;
  const rules = deps.validateRules(stored.rules);
  return rules ? { ...stored, rules, version: rules.version } : null;
}

let inflight: Promise<CheckOutcome> | null = null;

export function checkRules(deps: RuleDeps, opts: { isRetry?: boolean } = {}): Promise<CheckOutcome> {
  inflight ??= runCheck(deps, !!opts.isRetry).finally(() => {
    inflight = null;
  });
  return inflight;
}

async function runCheck(deps: RuleDeps, isRetry: boolean): Promise<CheckOutcome> {
  const now = deps.now ?? (() => Date.now());
  const fetchImpl = deps.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const bundled = deps.loadBundledRules();
  const stored = await readStoredRules(deps);
  await patchCheck({ lastAttempt: now() });

  const headers: Record<string, string> = {};
  if (stored?.etag) headers['If-None-Match'] = stored.etag;
  if (stored?.lastModified) headers['If-Modified-Since'] = stored.lastModified;

  let res: Response;
  try {
    res = await fetchImpl(RULES_URL, {
      headers,
      cache: 'no-cache',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      mode: 'cors',
    });
  } catch (e) {
    await patchCheck((s) => ({ failures: s.failures + 1, lastError: `network: ${(e as Error)?.message ?? e}` }));
    if (!isRetry) await scheduleRetry();
    return 'failed';
  }

  if (res.status === 304) {
    await patchCheck({ lastChecked: now(), failures: 0, lastError: undefined });
    return 'not-modified';
  }
  if (!res.ok) {
    await patchCheck((s) => ({ failures: s.failures + 1, lastError: `HTTP ${res.status}` }));
    if (!isRetry) await scheduleRetry();
    return 'failed';
  }

  let rules: CompiledRules | null = null;
  try {
    const text = await res.text();
    if (text.length <= MAX_RULES_BYTES) rules = deps.validateRules(JSON.parse(text));
  } catch {
    rules = null;
  }
  if (!rules) {
    await patchCheck({ lastChecked: now(), failures: 0, lastError: 'invalid rules payload' });
    return 'invalid';
  }
  const floor = stored && compareVersions(stored.version, bundled.version) > 0 ? stored.version : bundled.version;
  if (compareVersions(rules.version, floor) < 0) {
    await patchCheck({ lastChecked: now(), failures: 0, lastError: `rejected downgrade to ${rules.version}` });
    return 'older';
  }

  const etag = res.headers.get('ETag') ?? undefined;
  const lastModified = res.headers.get('Last-Modified') ?? undefined;
  if (stored && stored.version === rules.version) {
    await writeKey('local', RULES_KEY, { ...stored, etag, lastModified } satisfies StoredRules);
    await patchCheck({ lastChecked: now(), failures: 0, lastError: undefined });
    return 'same-version';
  }
  const record: StoredRules = { version: rules.version, fetchedAt: now(), etag, lastModified, rules };
  await writeKey('local', RULES_KEY, record);
  await patchCheck({ lastChecked: now(), lastUpdated: now(), failures: 0, lastError: undefined });
  return 'updated';
}

export async function checkIfStale(deps: RuleDeps, enabled: boolean): Promise<CheckOutcome | null> {
  if (!enabled) return null;
  const now = (deps.now ?? (() => Date.now()))();
  const s = await readKey<RulesCheckState>('local', RULES_CHECK_KEY, { failures: 0 });
  if (s.lastChecked && now - s.lastChecked < STALE_AFTER_MS) return null;
  const gap = s.failures > 0 ? STALE_AFTER_MS : MIN_ATTEMPT_GAP_MS;
  if (s.lastAttempt && now - s.lastAttempt < gap) return null;
  return checkRules(deps);
}

export async function activeRules(deps: RuleDeps): Promise<{ rules: CompiledRules; source: 'bundled' | 'remote' }> {
  const bundled = deps.loadBundledRules();
  const stored = await readStoredRules(deps);
  return stored && compareVersions(stored.version, bundled.version) >= 0
    ? { rules: stored.rules, source: 'remote' }
    : { rules: bundled, source: 'bundled' };
}

export async function rulesInfo(deps: RuleDeps): Promise<RulesInfo> {
  const { rules, source } = await activeRules(deps);
  const check = await readKey<RulesCheckState>('local', RULES_CHECK_KEY, { failures: 0 });
  return {
    version: rules.version,
    counts: { domains: rules.domains.length, authors: rules.authors.length, patterns: rules.patterns.length },
    lastChecked: check.lastChecked,
    lastUpdated: check.lastUpdated,
    source,
  };
}

export async function configureRuleSync(enabled: boolean): Promise<void> {
  const alarms = alarmsApi();
  if (enabled) {
    if (!alarms) return;
    const existing = await alarms.get(RULE_SYNC_ALARM);
    if (!existing || existing.periodInMinutes !== SYNC_PERIOD_MINUTES) {
      await alarms.create(RULE_SYNC_ALARM, { delayInMinutes: SYNC_PERIOD_MINUTES, periodInMinutes: SYNC_PERIOD_MINUTES });
    }
    return;
  }
  if (alarms) {
    await alarms.clear(RULE_SYNC_ALARM);
    await alarms.clear(RULE_RETRY_ALARM);
  }
  await removeKey('local', RULES_KEY);
}

export function isRuleAlarm(name: string): boolean {
  return name === RULE_SYNC_ALARM || name === RULE_RETRY_ALARM;
}
