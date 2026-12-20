import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installChromeMock, sendToListener, uninstallChromeMock, type ChromeMock } from '../helpers/chrome-mock';
import { resetMemoryStorage } from '../../src/background/storage';
import { RULE_RETRY_ALARM, RULE_SYNC_ALARM, RULES_URL, SYNC_PERIOD_MINUTES } from '../../src/background/rule-sync';
import { GENERIC_SCRIPT_ID } from '../../src/background/generic';
import { QUIPS_URL } from '../../src/background/quips';

describe('service worker entry (smoke)', () => {
  let chrome: ChromeMock;
  const fetchMock = vi.fn(async (url: string) => {
    if (url === RULES_URL || url === QUIPS_URL) return new Response(null, { status: 304 });
    throw new TypeError('Failed to fetch');
  });

  beforeAll(async () => {
    resetMemoryStorage();
    chrome = installChromeMock({ grantedOrigins: ['<all_urls>'] });
    vi.stubGlobal('fetch', fetchMock);
    await import('../../src/background/index');
  });

  afterEach(() => undefined);

  it('registers listeners synchronously at import', () => {
    expect(chrome.runtime.onMessage.listeners.length).toBe(1);
    expect(chrome.runtime.onInstalled.listeners.length).toBe(1);
    expect(chrome.runtime.onStartup.listeners.length).toBe(1);
    expect(chrome.alarms.onAlarm.listeners.length).toBe(1);
    expect(chrome.tabs.onUpdated.listeners.length).toBe(1);
    expect(chrome.tabs.onRemoved.listeners.length).toBe(1);
    expect(chrome.contextMenus.onClicked.listeners.length).toBe(1);
  });

  it('onInstalled initialises settings, menus, alarm, generic script, checks rules and quips, and opens onboarding once', async () => {
    chrome.runtime.onInstalled.dispatch({ reason: 'install' });
    await vi.waitFor(() => expect(chrome.storage.local.data.settings).toBeTruthy());
    await vi.waitFor(() => expect(fetchMock.mock.calls.some((c) => c[0] === RULES_URL)).toBe(true));
    expect(chrome.contextMenus.create).toHaveBeenCalledTimes(2);
    expect(chrome.alarms._alarms.get(RULE_SYNC_ALARM)?.periodInMinutes).toBe(SYNC_PERIOD_MINUTES);
    await vi.waitFor(() => expect(chrome.scripting._registered.map((s) => s.id)).toEqual([GENERIC_SCRIPT_ID]));
    await vi.waitFor(() => expect(fetchMock.mock.calls.some((c) => c[0] === QUIPS_URL)).toBe(true));
    await vi.waitFor(() => expect(chrome.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://testextensionid/onboarding.html' }));
    chrome.runtime.onInstalled.dispatch({ reason: 'update' });
    await new Promise((r) => setTimeout(r, 20));
    expect(chrome.tabs.create).toHaveBeenCalledTimes(1);
  });

  it('onStartup and alarms re-check rules', async () => {
    const before = fetchMock.mock.calls.length;
    chrome.runtime.onStartup.dispatch();
    await vi.waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(before));
    const mid = fetchMock.mock.calls.length;
    chrome.alarms.onAlarm.dispatch({ name: RULE_RETRY_ALARM });
    await vi.waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(mid));
  });

  it('answers messages through the router', async () => {
    const s = (await sendToListener(chrome, { type: 'get-settings' }, { url: 'chrome-extension://testextensionid/popup.html' })) as any;
    expect(s.mode).toBeTruthy();
    const info = (await sendToListener(chrome, { type: 'get-rules-info' }, { url: 'chrome-extension://testextensionid/popup.html' })) as any;
    expect(['bundled', 'remote']).toContain(info.source);
  });

  it('clears per-tab state on navigation', async () => {
    await sendToListener(chrome, { type: 'count', n: 2 }, { url: 'https://x.com/', tab: { id: 4 } as chrome.tabs.Tab });
    chrome.tabs.onUpdated.dispatch(4, { status: 'loading' });
    await vi.waitFor(async () => {
      const st = (await sendToListener(chrome, { type: 'get-stats', tabId: 4 }, { url: 'chrome-extension://testextensionid/popup.html' })) as any;
      expect(st.tab).toBe(0);
    });
  });

  it('context menu pauses the site', async () => {
    chrome.contextMenus.onClicked.dispatch({ menuItemId: 'bravest-pause-site', pageUrl: 'https://www.blog.example/post' }, { id: 1 });
    await vi.waitFor(() => expect((chrome.storage.local.data.settings as any).pausedDomains).toContain('blog.example'));
  });

  it('permission grant registers the generic script', async () => {
    chrome.permissions._granted.delete('<all_urls>');
    chrome.permissions.onRemoved.dispatch({ origins: ['<all_urls>'] });
    await vi.waitFor(() => expect(chrome.scripting._registered).toHaveLength(0));
    chrome.permissions._granted.add('<all_urls>');
    chrome.permissions.onAdded.dispatch({ origins: ['<all_urls>'] });
    await vi.waitFor(() => expect(chrome.scripting._registered.map((s) => s.id)).toEqual([GENERIC_SCRIPT_ID]));
  });

  it('serves the new typed messages through the entry router', async () => {
    const page = { url: 'chrome-extension://testextensionid/dashboard.html' };
    expect(((await sendToListener(chrome, { type: 'get-quips' }, page)) as any).quips.length).toBeGreaterThan(0);
    expect(((await sendToListener(chrome, { type: 'get-impact' }, page)) as any).milestones).toHaveLength(3);
    expect(await sendToListener(chrome, { type: 'get-author-snapshot' }, page)).toEqual({});
  });

  it('permission removal unregisters the generic script', async () => {
    chrome.permissions._granted.delete('<all_urls>');
    chrome.permissions.onRemoved.dispatch({ origins: ['<all_urls>'] });
    await vi.waitFor(() => expect(chrome.scripting._registered).toHaveLength(0));
    uninstallChromeMock();
    vi.unstubAllGlobals();
  });
});
