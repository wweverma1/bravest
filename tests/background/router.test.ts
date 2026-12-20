import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRouter } from '../../src/background/router';
import { JudgeQueue } from '../../src/background/queue';
import { resetMemoryStorage } from '../../src/background/storage';
import { BADGE_COLOR } from '../../src/background/stats';
import { MAX_ENTRIES_PER_TAB } from '../../src/background/hidden-log';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import type { HiddenEntry, Settings, SlopJudge } from '../../src/shared/types';
import type { Registry } from '../../src/judges/registry';
import { installChromeMock, sendToListener, uninstallChromeMock, type ChromeMock } from '../helpers/chrome-mock';
import { makeHeuristics, makeItem } from '../helpers/judge-fixtures';
import { fakeCache } from './fakes';

const EXT = 'chrome-extension://testextensionid/';
const popup = { url: EXT + 'popup.html' };
const content = (tabId = 7) => ({ url: 'https://www.reddit.com/r/x', tab: { id: tabId } as chrome.tabs.Tab });

function entry(hash: string, signals = ['template-opener', 'engagement-bait']): HiddenEntry {
  return {
    hash,
    kind: 'post',
    domain: 'www.reddit.com',
    snippet: 'In today’s fast-paced world…'.repeat(20),
    verdict: { isSlop: true, confidence: 0.8, reasonCode: 'template-opener', shortLabel: 'Generic AI template', layer: 1 },
    signals,
    ts: 1,
  };
}

function setup() {
  const chrome: ChromeMock = installChromeMock();
  const cache = fakeCache();
  const judge: SlopJudge = {
    id: 'ollama',
    label: 'Local Ollama',
    remote: false,
    multimodal: false,
    status: async () => ({ state: 'ready' }),
    judge: vi.fn(async () => ({ isSlop: true, confidence: 0.9, reasonCode: 'model-judgement' as const, shortLabel: 'Likely AI slop', layer: 2 as const })),
  };
  const registry = {
    overview: vi.fn(async () => ({ active: 'ollama', statuses: { ollama: { state: 'ready' } } })),
    test: vi.fn(async () => ({ state: 'ready' })),
    ollamaModels: vi.fn(async () => ['qwen3:1.7b']),
    invalidate: vi.fn(),
    resolve: vi.fn(async () => judge),
  } as unknown as Registry;
  const { getSettings } = { getSettings: async () => (await import('../../src/background/settings')).getSettings() };
  const queue = new JudgeQueue({ getSettings, cache: () => cache, resolveJudge: async () => judge });
  const onSettingsChanged = vi.fn();
  const nanoDownload = vi.fn(async () => ({ state: 'downloading' as const, progress: 0.1 }));
  const router = createRouter({
    registry,
    queue,
    cache: () => cache,
    rulesInfo: async () => ({ version: 'v', counts: { domains: 1 }, source: 'bundled' as const }),
    nanoDownload,
    onSettingsChanged,
    extensionOrigin: EXT,
  });
  chrome.runtime.onMessage.addListener(router.listener);
  const send = (msg: unknown, sender: object = popup) => sendToListener(chrome, msg, sender);
  return { chrome, cache, judge, registry, router, send, onSettingsChanged, nanoDownload };
}

describe('background router', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    resetMemoryStorage();
    t = setup();
  });
  afterEach(() => uninstallChromeMock());

  it('ignores offscreen-targeted and foreign messages', async () => {
    const r = t.router.listener({ target: 'offscreen', op: 'ping' }, { id: 'testextensionid' }, () => undefined);
    expect(r).toBe(false);
    expect(t.router.listener({ type: 'get-settings' }, { id: 'other-ext' }, () => undefined)).toBe(false);
    expect(t.router.listener('junk', {}, () => undefined)).toBe(false);
  });

  it('returns true for async handling', () => {
    expect(t.router.listener({ type: 'get-settings' }, { id: 'testextensionid' }, () => undefined)).toBe(true);
  });

  it('get-settings merges defaults; set-settings deep-merges nested objects', async () => {
    t.chrome.storage.local.data.settings = { mode: 'hide', ollama: { model: 'phi4' }, bogus: 1 };
    const s = (await t.send({ type: 'get-settings' })) as Settings;
    expect(s.mode).toBe('hide');
    expect(s.ollama).toEqual({ baseUrl: DEFAULT_SETTINGS.ollama.baseUrl, model: 'phi4' });
    expect(s.sensitivity).toBe('balanced');
    expect((s as any).bogus).toBeUndefined();
    const next = (await t.send({ type: 'set-settings', patch: { byok: { apiKey: 'sk-1234567890' }, sensitivity: 'strict', mode: 42 } })) as Settings;
    expect(next.byok).toEqual({ ...DEFAULT_SETTINGS.byok, apiKey: 'sk-1234567890' });
    expect(next.sensitivity).toBe('strict');
    expect(next.mode).toBe('hide');
    expect(t.onSettingsChanged).toHaveBeenCalled();
    expect((t.chrome.storage.local.data.settings as Settings).sensitivity).toBe('strict');
  });

  it('redacts the BYOK key and blocks privileged patches from content scripts', async () => {
    await t.send({ type: 'set-settings', patch: { byok: { baseUrl: 'https://a.example/v1', apiKey: 'sk-secret-key-123', model: 'm' } } });
    const s = (await t.send({ type: 'get-settings' }, content())) as Settings;
    expect(JSON.stringify(s)).not.toContain('sk-secret-key-123');
    const after = (await t.send(
      { type: 'set-settings', patch: { pausedDomains: ['x.com'], byok: { baseUrl: 'https://evil.example', apiKey: 'k', model: 'm' }, engine: 'byok' } },
      content(),
    )) as Settings;
    expect(after.pausedDomains).toEqual(['x.com']);
    const full = (await t.send({ type: 'get-settings' })) as Settings;
    expect(full.byok.baseUrl).toBe('https://a.example/v1');
    expect(full.engine).toBe('auto');
  });

  it('judge returns verdicts and caches them; cache-get reads back', async () => {
    const r = (await t.send({ type: 'judge', items: [{ item: makeItem({ hash: 'q1' }), heuristics: makeHeuristics() }] }, content())) as any;
    expect(r.verdicts[0]).toMatchObject({ isSlop: true, engine: 'ollama' });
    const c = (await t.send({ type: 'cache-get', hashes: ['q1', 'nope'] }, content())) as any;
    expect(c.verdicts[0]).toMatchObject({ isSlop: true });
    expect(c.verdicts[1]).toBeNull();
  });

  it('feedback writes user-override verdicts', async () => {
    await t.send({ type: 'feedback', hash: 'f1', domain: 'reddit.com', verdict: 'not-slop' }, content());
    expect(t.cache.map.get('f1')).toMatchObject({ isSlop: false, reasonCode: 'user-override', confidence: 1 });
    await t.send({ type: 'feedback', hash: 'f2', domain: 'reddit.com', verdict: 'slop' }, content());
    expect(t.cache.map.get('f2')).toMatchObject({ isSlop: true, reasonCode: 'user-override' });
  });

  it('count drives the tab badge while today/all-time derive from log-hidden', async () => {
    await t.send({ type: 'count', n: 3 }, content(7));
    await t.send({ type: 'count', n: 2 }, content(7));
    await t.send({ type: 'count', n: 1 }, content(8));
    await t.send({ type: 'log-hidden', entries: [entry('c1'), entry('c2'), entry('c3')] }, content(7));
    await t.send({ type: 'log-hidden', entries: [entry('c3'), entry('c4')] }, content(8));
    const s = (await t.send({ type: 'get-stats', tabId: 7 })) as any;
    expect(s).toMatchObject({ tab: 5, today: 4, allTime: 4 });
    expect(t.chrome.action.setBadgeText).toHaveBeenLastCalledWith({ tabId: 8, text: '1' });
    expect(t.chrome.action.setBadgeBackgroundColor).toHaveBeenCalledWith({ tabId: 7, color: BADGE_COLOR });
    expect(((await t.send({ type: 'get-stats' }, content(8))) as any).tab).toBe(1);
  });

  it('content scripts cannot read other tabs', async () => {
    await t.send({ type: 'count', n: 3 }, content(7));
    expect(((await t.send({ type: 'get-stats', tabId: 7 }, content(9))) as any).tab).toBe(0);
  });

  it('engine-status, engine-test, engine-models, nano-download, get-rules-info', async () => {
    expect(await t.send({ type: 'engine-status' })).toMatchObject({ active: 'ollama' });
    expect(await t.send({ type: 'engine-test', engine: 'ollama' })).toEqual({ state: 'ready' });
    expect(await t.send({ type: 'engine-test', engine: 'evil' })).toMatchObject({ state: 'error' });
    expect(await t.send({ type: 'engine-models' })).toEqual(['qwen3:1.7b']);
    expect(await t.send({ type: 'nano-download' })).toMatchObject({ state: 'downloading' });
    expect(t.registry.invalidate).toHaveBeenCalled();
    expect(await t.send({ type: 'get-rules-info' })).toMatchObject({ version: 'v' });
  });

  it('enable-tab injects content.js only for extension pages', async () => {
    expect(await t.send({ type: 'enable-tab', tabId: 42 })).toEqual({ ok: true });
    expect(t.chrome.scripting.executeScript).toHaveBeenCalledWith({ target: { tabId: 42 }, files: ['content.js'] });
    expect(await t.send({ type: 'enable-tab', tabId: 42 }, content())).toMatchObject({ ok: false });
  });

  describe('review log', () => {
    it('logs hidden entries per tab, dedupes by hash, trims snippets and caps size', async () => {
      await t.send({ type: 'log-hidden', entries: [entry('a'), entry('b')] }, content(7));
      await t.send({ type: 'log-hidden', entries: [entry('a')] }, content(7));
      const log = ((await t.send({ type: 'hidden-log', tabId: 7 })) as any).entries as HiddenEntry[];
      expect(log.map((e) => e.hash)).toEqual(['b', 'a']);
      expect(log[0].snippet.length).toBeLessThanOrEqual(200);
      expect(((await t.send({ type: 'hidden-log' }, content(7))) as any).entries).toHaveLength(2);
      expect(((await t.send({ type: 'hidden-log', tabId: 7 }, content(8))) as any).entries).toHaveLength(0);
      for (let i = 0; i < 4; i++) {
        await t.send({ type: 'log-hidden', entries: Array.from({ length: 100 }, (_, k) => entry(`e${i}-${k}`)) }, content(7));
      }
      expect(((await t.send({ type: 'hidden-log', tabId: 7 })) as any).entries).toHaveLength(MAX_ENTRIES_PER_TAB);
    });

    it('rejects malformed entries', async () => {
      await t.send({ type: 'log-hidden', entries: [{ hash: 5 }, null, { hash: 'x' }, entry('ok')] }, content(7));
      expect(((await t.send({ type: 'hidden-log', tabId: 7 })) as any).entries.map((e: HiddenEntry) => e.hash)).toEqual(['ok']);
    });

    it('decide records decision, override verdict, signal tallies and reveals the item', async () => {
      await t.send({ type: 'log-hidden', entries: [entry('d1')] }, content(7));
      await t.send({ type: 'decide', hash: 'd1', tabId: 7, decision: 'not-slop' });
      const log = ((await t.send({ type: 'hidden-log', tabId: 7 })) as any).entries as HiddenEntry[];
      expect(log[0].decision).toBe('not-slop');
      expect(t.cache.map.get('d1')).toMatchObject({ isSlop: false, reasonCode: 'user-override' });
      expect(t.chrome.tabs.sendMessage).toHaveBeenCalledWith(7, { type: 'reveal', hash: 'd1' });
      expect(t.chrome.storage.local.data.signalStats).toEqual({
        'template-opener': { slop: 0, notSlop: 1 },
        'engagement-bait': { slop: 0, notSlop: 1 },
      });
      await t.send({ type: 'decide', hash: 'd1', tabId: 7, decision: 'slop' });
      expect(t.chrome.storage.local.data.signalStats).toEqual({
        'template-opener': { slop: 1, notSlop: 0 },
        'engagement-bait': { slop: 1, notSlop: 0 },
      });
      await t.send({ type: 'decide', hash: 'd1', tabId: 7, decision: 'slop' });
      expect((t.chrome.storage.local.data.signalStats as any)['template-opener']).toEqual({ slop: 1, notSlop: 0 });
    });

    it('feedback from the stub uses the logged signals too', async () => {
      await t.send({ type: 'log-hidden', entries: [entry('s1', ['low-density'])] }, content(3));
      await t.send({ type: 'feedback', hash: 's1', domain: 'reddit.com', verdict: 'not-slop' }, content(3));
      expect(t.chrome.storage.local.data.signalStats).toEqual({ 'low-density': { slop: 0, notSlop: 1 } });
    });

    it('decide ignores tabs.sendMessage failures', async () => {
      t.chrome.tabs.sendMessage.mockRejectedValueOnce(new Error('no receiver'));
      expect(await t.send({ type: 'decide', hash: 'zz', tabId: 99, decision: 'not-slop' })).toEqual({ ok: true });
    });

    it('works without storage.session (memory fallback)', async () => {
      uninstallChromeMock();
      resetMemoryStorage();
      const chrome = installChromeMock({ withSession: false });
      const { createRouter: cr } = await import('../../src/background/router');
      const r = cr({ registry: {} as Registry, queue: {} as JudgeQueue, cache: () => fakeCache(), rulesInfo: async () => ({ version: '', counts: {}, source: 'bundled' as const }), nanoDownload: async () => ({ state: 'unavailable', detail: '' }), extensionOrigin: EXT });
      await r.handle({ type: 'log-hidden', entries: [entry('m')] }, content(1));
      expect(((await r.handle({ type: 'hidden-log', tabId: 1 }, popup)) as any).entries).toHaveLength(1);
      expect(chrome.storage.session).toBeUndefined();
    });
  });
});
