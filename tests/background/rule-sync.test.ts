import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  checkIfStale,
  checkRules,
  compareVersions,
  configureRuleSync,
  RETRY_DELAY_MINUTES,
  RULE_RETRY_ALARM,
  RULE_SYNC_ALARM,
  RULES_URL,
  rulesInfo,
  STALE_AFTER_MS,
  SYNC_PERIOD_MINUTES,
  type RuleDeps,
} from '../../src/background/rule-sync';
import { resetMemoryStorage } from '../../src/background/storage';
import type { CompiledRules } from '../../src/shared/types';
import { installChromeMock, uninstallChromeMock, type ChromeMock } from '../helpers/chrome-mock';

const rules = (version: string, domains = ['farm.example']): CompiledRules => ({ version, domains, authors: [], patterns: [] });
const BUNDLED = rules('2026.12.01-aaaa');

function deps(fetchImpl: any, now = () => 1_000_000): RuleDeps {
  return {
    fetchImpl,
    now,
    loadBundledRules: () => BUNDLED,
    validateRules: (raw: any) => (raw && typeof raw.version === 'string' && Array.isArray(raw.domains) ? raw : null),
  };
}

const ok = (body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status: 200, headers });

describe('rule sync', () => {
  let chrome: ChromeMock;
  beforeEach(() => {
    resetMemoryStorage();
    chrome = installChromeMock();
  });
  afterEach(() => uninstallChromeMock());

  it('fetches anonymously, stores last-known-good with etag, and reports remote source', async () => {
    const fetchImpl = vi.fn(async () => ok(rules('2026.12.20-bbbb', ['a.example', 'b.example']), { ETag: '"v1"', 'Last-Modified': 'Sun, 20 Dec 2026 00:00:00 GMT' }));
    expect(await checkRules(deps(fetchImpl))).toBe('updated');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(RULES_URL);
    expect(init.credentials).toBe('omit');
    expect(init.cache).toBe('no-cache');
    expect(init.referrerPolicy).toBe('no-referrer');
    const stored = chrome.storage.local.data.rules as any;
    expect(stored).toMatchObject({ version: '2026.12.20-bbbb', etag: '"v1"', fetchedAt: 1_000_000 });
    expect(stored.rules.domains).toEqual(['a.example', 'b.example']);
    const info = await rulesInfo(deps(fetchImpl));
    expect(info).toMatchObject({ version: '2026.12.20-bbbb', source: 'remote', lastChecked: 1_000_000, lastUpdated: 1_000_000 });
    expect(info.counts.domains).toBe(2);
  });

  it('sends conditional headers and handles 304 by only updating lastChecked', async () => {
    const first = vi.fn(async () => ok(rules('2026.12.20-bbbb'), { ETag: '"v1"', 'Last-Modified': 'X' }));
    await checkRules(deps(first, () => 1));
    const second = vi.fn(async () => new Response(null, { status: 304 }));
    expect(await checkRules(deps(second, () => 2))).toBe('not-modified');
    const init = (second.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>)['If-None-Match']).toBe('"v1"');
    expect((init.headers as Record<string, string>)['If-Modified-Since']).toBe('X');
    const info = await rulesInfo(deps(second));
    expect(info.lastChecked).toBe(2);
    expect(info.lastUpdated).toBe(1);
  });

  it('rejects invalid payloads and keeps the bundled rules', async () => {
    expect(await checkRules(deps(vi.fn(async () => ok({ nope: true }))))).toBe('invalid');
    expect(await checkRules(deps(vi.fn(async () => new Response('not json', { status: 200 }))))).toBe('invalid');
    expect(chrome.storage.local.data.rules).toBeUndefined();
    expect((await rulesInfo(deps(vi.fn()))).source).toBe('bundled');
  });

  it('never downgrades below bundled or the last-known-good version', async () => {
    expect(await checkRules(deps(vi.fn(async () => ok(rules('2026.11.01-old')))))).toBe('older');
    await checkRules(deps(vi.fn(async () => ok(rules('2026.12.20-new')))));
    expect(await checkRules(deps(vi.fn(async () => ok(rules('2026.12.10-mid')))))).toBe('older');
    expect((chrome.storage.local.data.rules as any).version).toBe('2026.12.20-new');
  });

  it('does not rewrite rules when the version is unchanged', async () => {
    await checkRules(deps(vi.fn(async () => ok(rules('2026.12.20-new')))));
    chrome.storage.local.set.mockClear();
    expect(await checkRules(deps(vi.fn(async () => ok(rules('2026.12.20-new'), { ETag: '"v2"' }))))).toBe('same-version');
    expect((chrome.storage.local.data.rules as any).etag).toBe('"v2"');
  });

  it('backs off on network failure with a one-shot retry alarm', async () => {
    expect(await checkRules(deps(vi.fn(async () => Promise.reject(new TypeError('offline')))))).toBe('failed');
    expect(chrome.alarms.create).toHaveBeenCalledWith(RULE_RETRY_ALARM, { delayInMinutes: RETRY_DELAY_MINUTES });
    expect(await checkRules(deps(vi.fn(async () => new Response('', { status: 503 }))))).toBe('failed');
    expect((chrome.storage.local.data.rulesCheck as any).failures).toBe(2);
  });

  it('schedules only one retry: a failing retry does not reschedule, and lazy checks back off to 6h', async () => {
    let t = 50_000_000;
    const failing = vi.fn(async () => new Response('', { status: 404 }));
    expect(await checkRules(deps(failing, () => t))).toBe('failed');
    expect(chrome.alarms.create).toHaveBeenCalledTimes(1);
    t += RETRY_DELAY_MINUTES * 60_000;
    expect(await checkRules(deps(failing, () => t), { isRetry: true })).toBe('failed');
    expect(chrome.alarms.create).toHaveBeenCalledTimes(1);
    t += 10 * 60_000;
    expect(await checkIfStale(deps(failing, () => t), true)).toBeNull();
    t += STALE_AFTER_MS;
    expect(await checkIfStale(deps(failing, () => t), true)).toBe('failed');
  });

  it('checks lazily only when stale and not attempted recently', async () => {
    let t = 10_000_000;
    const fetchImpl = vi.fn(async () => new Response(null, { status: 304 }));
    expect(await checkIfStale(deps(fetchImpl, () => t), true)).toBe('not-modified');
    t += 60_000;
    expect(await checkIfStale(deps(fetchImpl, () => t), true)).toBeNull();
    t += STALE_AFTER_MS;
    expect(await checkIfStale(deps(fetchImpl, () => t), true)).toBe('not-modified');
    expect(await checkIfStale(deps(fetchImpl, () => t), false)).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('configures a 6-hourly alarm and removes synced rules when disabled', async () => {
    await configureRuleSync(true);
    expect(chrome.alarms._alarms.get(RULE_SYNC_ALARM)?.periodInMinutes).toBe(SYNC_PERIOD_MINUTES);
    await configureRuleSync(true);
    expect(chrome.alarms.create).toHaveBeenCalledTimes(1);
    chrome.storage.local.data.rules = { version: 'x' };
    await configureRuleSync(false);
    expect(chrome.alarms._alarms.has(RULE_SYNC_ALARM)).toBe(false);
    expect(chrome.storage.local.data.rules).toBeUndefined();
  });

  it('compares date-prefixed versions', () => {
    expect(compareVersions('2026.12.20-a', '2026.12.01-b')).toBe(1);
    expect(compareVersions('2026.12.01-a', '2026.12.01-b')).toBe(0);
    expect(compareVersions('2026.01.01-a', '2026.12.01-b')).toBe(-1);
  });
});
