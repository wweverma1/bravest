import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { activeQuips, checkQuips, loadBundledQuips, QUIPS_KEY, QUIPS_URL, validateQuipSet } from '../../src/background/quips';
import { checkRules, compareVersions, configureRuleSync, isRuleAlarm } from '../../src/background/rule-sync';
import { resetMemoryStorage } from '../../src/background/storage';
import type { QuipSet } from '../../src/shared/types';
import { installChromeMock, uninstallChromeMock, type ChromeMock } from '../helpers/chrome-mock';

const BUNDLED: QuipSet = { version: '2026.12.1-aaaa', quips: [{ id: 'bundled', text: 'Bundled quip.' }] };
const set = (version: string, quips = [{ id: 'fresh', text: 'Fresh quip.' }]) => ({ version, quips });
const ok = (body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status: 200, headers });
const deps = (fetchImpl: any, now = () => 5_000) => ({ fetchImpl, now, loadBundled: () => BUNDLED });

describe('quip validation', () => {
  it('accepts the bundled set', () => {
    expect(loadBundledQuips().quips.length).toBeGreaterThan(0);
  });

  it.each([
    ['markup', '<b>hi</b>'],
    ['links', 'see https://evil.example'],
    ['www', 'visit www.evil.example'],
    ['js urls', 'javascript:alert(1)'],
    ['handlers', 'x onclick=alert(1)'],
    ['too long', 'x'.repeat(91)],
    ['empty', '   '],
  ])('rejects the whole payload for %s', (_name, text) => {
    expect(validateQuipSet(set('2026.12.20-b', [{ id: 'ok', text: 'Fine.' }, { id: 'bad', text }]))).toBeNull();
  });

  it('rejects bad ids, duplicates, oversize lists and missing versions', () => {
    expect(validateQuipSet(set('v', [{ id: 'Bad Id', text: 'x' }]))).toBeNull();
    expect(validateQuipSet(set('v', [{ id: 'a', text: 'x' }, { id: 'a', text: 'y' }]))).toBeNull();
    expect(validateQuipSet(set('v', Array.from({ length: 501 }, (_, i) => ({ id: `q${i}`, text: 'x' }))))).toBeNull();
    expect(validateQuipSet({ quips: [{ id: 'a', text: 'x' }] })).toBeNull();
    expect(validateQuipSet(set('v', []))).toBeNull();
    expect(validateQuipSet(set('2026.12.20-b', [{ id: 'a', text: '  Fine.  ' }]))).toEqual({ version: '2026.12.20-b', quips: [{ id: 'a', text: 'Fine.' }] });
  });
});

describe('quip sync', () => {
  let chrome: ChromeMock;
  beforeEach(() => {
    resetMemoryStorage();
    chrome = installChromeMock();
  });
  afterEach(() => uninstallChromeMock());

  it('fetches anonymously, stores last-known-good and serves it', async () => {
    const fetchImpl = vi.fn(async () => ok(set('2026.12.20-bbbb'), { ETag: '"q1"' }));
    expect(await checkQuips(deps(fetchImpl))).toBe('updated');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(QUIPS_URL);
    expect(init.credentials).toBe('omit');
    expect((chrome.storage.local.data[QUIPS_KEY] as any).etag).toBe('"q1"');
    expect((await activeQuips(deps(fetchImpl))).quips[0].id).toBe('fresh');
  });

  it('keeps bundled quips when the remote payload is invalid', async () => {
    expect(await checkQuips(deps(vi.fn(async () => ok(set('2026.12.20-b', [{ id: 'x', text: '<script>' }])))))).toBe('invalid');
    expect(chrome.storage.local.data[QUIPS_KEY]).toBeUndefined();
    expect(await activeQuips(deps(vi.fn()))).toEqual(BUNDLED);
  });

  it('never downgrades, comparing unpadded date versions numerically', async () => {
    await checkQuips(deps(vi.fn(async () => ok(set('2027.10.2-new')))));
    expect(await checkQuips(deps(vi.fn(async () => ok(set('2027.9.30-old')))))).toBe('older');
    expect((await activeQuips(deps(vi.fn()))).version).toBe('2027.10.2-new');
    expect(compareVersions('2027.2.3-a', '2027.10.1-b')).toBe(-1);
  });

  it('ignores a tampered stored set', async () => {
    chrome.storage.local.data[QUIPS_KEY] = { version: '2099.1.1-x', fetchedAt: 1, set: set('2099.1.1-x', [{ id: 'x', text: 'http://evil' }]) };
    expect(await activeQuips(deps(vi.fn()))).toEqual(BUNDLED);
  });

  it('tracks quip failures separately from rule sync', async () => {
    expect(await checkQuips(deps(vi.fn(async () => new Response('', { status: 404 }))))).toBe('failed');
    expect((chrome.storage.local.data.quipsCheck as any).failures).toBe(1);
    expect(chrome.storage.local.data.rulesCheck).toBeUndefined();
    await checkRules({
      fetchImpl: vi.fn(async () => new Response(null, { status: 304 })) as any,
      loadBundledRules: () => ({ version: '1', domains: [], authors: [], patterns: [] }),
      validateRules: () => null,
    });
    expect((chrome.storage.local.data.rulesCheck as any).failures).toBe(0);
    expect(isRuleAlarm('bravest-quip-sync-retry')).toBe(true);
  });

  it('disabling sync removes synced quips too', async () => {
    chrome.storage.local.data[QUIPS_KEY] = { version: 'x' };
    await configureRuleSync(false);
    expect(chrome.storage.local.data[QUIPS_KEY]).toBeUndefined();
  });
});
