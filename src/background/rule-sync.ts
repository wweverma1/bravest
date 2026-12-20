import type { CompiledRules } from '../shared/types';
import { removeKey } from './storage';
import {
  compareVersions,
  createResourceSync,
  MIN_ATTEMPT_GAP_MS,
  RETRY_DELAY_MINUTES,
  STALE_AFTER_MS,
  SYNC_PERIOD_MINUTES,
  type CheckOutcome,
  type CheckState,
} from './resource-sync';
import { QUIP_RETRY_ALARM, QUIPS_KEY } from './quips';

export { compareVersions, MIN_ATTEMPT_GAP_MS, RETRY_DELAY_MINUTES, STALE_AFTER_MS, SYNC_PERIOD_MINUTES, type CheckOutcome };

export const RULES_URL = 'https://raw.githubusercontent.com/wweverma1/bravest/main/dist-rules/rules.json';
export const RULES_KEY = 'rules';
export const RULES_CHECK_KEY = 'rulesCheck';
export const RULE_SYNC_ALARM = 'bravest-rule-sync';
export const RULE_RETRY_ALARM = 'bravest-rule-sync-retry';
export const MAX_RULES_BYTES = 3 * 1024 * 1024;

export interface StoredRules {
  version: string;
  fetchedAt: number;
  etag?: string;
  lastModified?: string;
  rules: CompiledRules;
}

export type RulesCheckState = CheckState;

export interface RuleDeps {
  validateRules(raw: unknown): CompiledRules | null;
  loadBundledRules(): CompiledRules;
  fetchImpl?: typeof fetch;
  now?(): number;
}

export interface RulesInfo {
  version: string;
  counts: Record<string, number>;
  lastChecked?: number;
  lastUpdated?: number;
  source: 'bundled' | 'remote';
}

const ruleSync = createResourceSync<CompiledRules>({
  name: 'rules',
  url: RULES_URL,
  storeKey: RULES_KEY,
  checkKey: RULES_CHECK_KEY,
  retryAlarm: RULE_RETRY_ALARM,
  field: 'rules',
  maxBytes: MAX_RULES_BYTES,
});

const toResourceDeps = (deps: RuleDeps) => ({
  validate: deps.validateRules,
  loadBundled: deps.loadBundledRules,
  fetchImpl: deps.fetchImpl,
  now: deps.now,
});

export async function readStoredRules(deps: RuleDeps): Promise<StoredRules | null> {
  const got = await ruleSync.readStored(toResourceDeps(deps));
  return got ? ({ ...got.record, rules: got.data } as StoredRules) : null;
}

export function checkRules(deps: RuleDeps, opts: { isRetry?: boolean } = {}): Promise<CheckOutcome> {
  return ruleSync.check(toResourceDeps(deps), opts);
}

export function checkIfStale(deps: RuleDeps, enabled: boolean): Promise<CheckOutcome | null> {
  return ruleSync.checkIfStale(toResourceDeps(deps), enabled);
}

export async function activeRules(deps: RuleDeps): Promise<{ rules: CompiledRules; source: 'bundled' | 'remote' }> {
  const { data, source } = await ruleSync.active(toResourceDeps(deps));
  return { rules: data, source };
}

export async function rulesInfo(deps: RuleDeps): Promise<RulesInfo> {
  const { rules, source } = await activeRules(deps);
  const check = await ruleSync.checkState();
  return {
    version: rules.version,
    counts: { domains: rules.domains.length, authors: rules.authors.length, patterns: rules.patterns.length },
    lastChecked: check.lastChecked,
    lastUpdated: check.lastUpdated,
    source,
  };
}

function alarmsApi(): typeof chrome.alarms | undefined {
  return (globalThis as { chrome?: typeof chrome }).chrome?.alarms;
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
    await alarms.clear(QUIP_RETRY_ALARM);
  }
  await removeKey('local', RULES_KEY);
  await removeKey('local', QUIPS_KEY);
}

export function isRuleAlarm(name: string): boolean {
  return name === RULE_SYNC_ALARM || name === RULE_RETRY_ALARM || name === QUIP_RETRY_ALARM;
}
