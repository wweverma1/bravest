import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { enableTab, GENERIC_SCRIPT_ID, STATIC_SITE_MATCHES, syncGenericContentScript } from '../../src/background/generic';
import { hostOf, MENU_MARK_DOMAIN, MENU_PAUSE_SITE, menuPatch, createContextMenus } from '../../src/background/menus';
import { addCount, badgeText, clearTabCount, getStats, localDay } from '../../src/background/stats';
import { clearTabLog, hiddenLog, logHidden } from '../../src/background/hidden-log';
import { recordHiddenImpact } from '../../src/background/impact';
import { mergeSettings } from '../../src/background/settings';
import { resetMemoryStorage } from '../../src/background/storage';
import { scaledSize } from '../../src/background/images';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import { installChromeMock, uninstallChromeMock, type ChromeMock } from '../helpers/chrome-mock';

describe('generic adapter registration', () => {
  let chrome: ChromeMock;
  beforeEach(() => {
    resetMemoryStorage();
    chrome = installChromeMock();
  });
  afterEach(() => uninstallChromeMock());

  it('registers only with <all_urls>, idempotently, and unregisters on revoke', async () => {
    expect(await syncGenericContentScript()).toBe('unchanged');
    chrome.permissions._granted.add('<all_urls>');
    expect(await syncGenericContentScript()).toBe('registered');
    expect(await syncGenericContentScript()).toBe('unchanged');
    expect(chrome.scripting._registered).toHaveLength(1);
    expect(chrome.scripting._registered[0]).toMatchObject({
      id: GENERIC_SCRIPT_ID,
      matches: ['<all_urls>'],
      excludeMatches: STATIC_SITE_MATCHES,
      js: ['content.js'],
      runAt: 'document_idle',
    });
    chrome.permissions._granted.delete('<all_urls>');
    expect(await syncGenericContentScript()).toBe('unregistered');
    expect(chrome.scripting._registered).toHaveLength(0);
  });

  it('enableTab reports scripting errors', async () => {
    chrome.scripting.executeScript.mockRejectedValueOnce(new Error('Cannot access a chrome:// URL'));
    expect(await enableTab(3)).toEqual({ ok: false, error: 'Cannot access a chrome:// URL' });
    expect(await enableTab(-1)).toMatchObject({ ok: false });
  });

  it('keeps a single protected site after reload and drops it when access is revoked', async () => {
    (chrome.tabs as unknown as { get: (id: number) => Promise<{ url: string }> }).get = async () => ({ url: 'https://news.example.org/story/1' });
    chrome.permissions._granted.add('https://news.example.org/*');
    expect(await enableTab(4)).toEqual({ ok: true });
    expect(chrome.scripting._registered).toHaveLength(1);
    expect(chrome.scripting._registered[0].matches).toEqual(['https://news.example.org/*']);
    chrome.permissions._granted.add('<all_urls>');
    expect(await syncGenericContentScript()).toBe('registered');
    expect(chrome.scripting._registered[0].matches).toEqual(['<all_urls>']);
    chrome.permissions._granted.clear();
    expect(await syncGenericContentScript()).toBe('unregistered');
    expect(chrome.scripting._registered).toHaveLength(0);
  });
});

describe('context menus', () => {
  afterEach(() => uninstallChromeMock());
  it('creates two items', () => {
    const chrome = installChromeMock();
    createContextMenus();
    expect(chrome.contextMenus.create).toHaveBeenCalledTimes(2);
  });

  it('builds settings patches from the page URL', () => {
    const s = structuredClone(DEFAULT_SETTINGS);
    expect(menuPatch(MENU_MARK_DOMAIN, 'https://www.farm.example/a', s)).toEqual({ blockedDomains: ['farm.example'] });
    expect(menuPatch(MENU_PAUSE_SITE, 'https://news.example/a', s)).toEqual({ pausedDomains: ['news.example'] });
    expect(menuPatch(MENU_PAUSE_SITE, 'chrome://extensions', s)).toBeNull();
    s.pausedDomains = ['news.example'];
    expect(menuPatch(MENU_PAUSE_SITE, 'https://news.example/b', s)).toBeNull();
    expect(hostOf('not a url')).toBeNull();
  });
});

describe('stats and tab lifecycle', () => {
  let chrome: ChromeMock;
  beforeEach(() => {
    resetMemoryStorage();
    chrome = installChromeMock();
  });
  afterEach(() => uninstallChromeMock());

  it('derives today/all-time from the impact roll-up and rolls over at midnight; tab count comes from count', async () => {
    const e = (hash: string) => ({ hash, kind: 'post' as const, domain: 'x.com', snippet: '', verdict: { isSlop: true, confidence: 1, reasonCode: 'rule-domain' as const, shortLabel: 'x', layer: 1 as const }, signals: [], ts: 1 });
    await recordHiddenImpact([e('a'), e('b'), e('c'), e('d')], new Date(2026, 11, 20, 23, 0).getTime());
    await recordHiddenImpact([e('a'), e('z')], new Date(2026, 11, 21, 0, 5).getTime());
    await addCount(1, 6);
    const s = await getStats(1, new Date(2026, 11, 21, 1, 0));
    expect(s).toMatchObject({ today: 2, allTime: 6, day: '2026-12-21', tab: 6 });
  });

  it('seeds impact from the legacy stats counter once', async () => {
    chrome.storage.local.data.stats = { today: 3, allTime: 150, day: '2026-12-21' };
    const s = await getStats(undefined, new Date(2026, 11, 21, 9, 0));
    expect(s).toMatchObject({ today: 3, allTime: 150 });
  });

  it('clears per-tab counts, badge and review log', async () => {
    await addCount(5, 3);
    await logHidden(5, [{ hash: 'h', kind: 'post', domain: 'd', snippet: '', verdict: { isSlop: true, confidence: 1, reasonCode: 'rule-domain', shortLabel: 'x', layer: 1 }, signals: [], ts: 1 }]);
    await clearTabCount(5);
    await clearTabLog(5);
    expect((await getStats(5)).tab).toBe(0);
    expect(await hiddenLog(5)).toEqual([]);
    expect(chrome.action.setBadgeText).toHaveBeenLastCalledWith({ tabId: 5, text: '' });
  });

  it('formats badge text', () => {
    expect(badgeText(0)).toBe('');
    expect(badgeText(42)).toBe('42');
    expect(badgeText(1500)).toBe('999+');
    expect(localDay(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('ignores bogus counts', async () => {
    await addCount(1, -5);
    await addCount(1, Number.NaN);
    expect((await getStats(1)).tab).toBe(0);
  });
});

describe('settings merge', () => {
  it('fills missing keys, keeps valid stored values, drops wrong types', () => {
    const s = mergeSettings({ enabled: 'yes', theme: 'dark', blockedDomains: ['a.com', 3, ' b.com '], byok: { model: 'x' } });
    expect(s.enabled).toBe(true);
    expect(s.theme).toBe('spartan');
    expect(s.blockedDomains).toEqual(['a.com', 'b.com']);
    expect(s.byok).toEqual({ ...DEFAULT_SETTINGS.byok, model: 'x' });
    expect(mergeSettings({ theme: 'neon' }).theme).toBe('vellum');
    expect(mergeSettings({ customPrompt: 'x'.repeat(5000) }).customPrompt).toHaveLength(1000);
    expect(mergeSettings({ byok: { dailyBudgetUsd: -3, inputPricePerMTok: Number.NaN } }).byok).toMatchObject({ dailyBudgetUsd: 0, inputPricePerMTok: 0 });
    expect(mergeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(mergeSettings('garbage')).toEqual(DEFAULT_SETTINGS);
  });
});

describe('image downscale sizing', () => {
  it('fits within 512px preserving aspect ratio', () => {
    expect(scaledSize(1280, 720)).toEqual({ width: 512, height: 288 });
    expect(scaledSize(300, 200)).toEqual({ width: 300, height: 200 });
    expect(scaledSize(720, 1280)).toEqual({ width: 288, height: 512 });
  });
});
