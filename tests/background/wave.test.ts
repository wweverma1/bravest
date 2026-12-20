import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFingerprintedStore, verdictFingerprint } from '../../src/background/fingerprint';
import { createIconController, iconState, isHostPaused, PALETTES, SCAN_FRAMES, SCAN_MIN_GAP_MS, sheenCenter } from '../../src/background/icon';
import { createRouter } from '../../src/background/router';
import { JudgeQueue } from '../../src/background/queue';
import { resetMemoryStorage } from '../../src/background/storage';
import { setSettings } from '../../src/background/settings';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import type { HiddenEntry, Settings, SlopJudge, Verdict } from '../../src/shared/types';
import type { Registry } from '../../src/judges/registry';
import { installChromeMock, sendToListener, uninstallChromeMock, type ChromeMock } from '../helpers/chrome-mock';
import { makeHeuristics, makeItem } from '../helpers/judge-fixtures';
import { fakeCache } from './fakes';

const EXT = 'chrome-extension://testextensionid/';
const popup = { url: EXT + 'dashboard.html' };
const content = (tabId = 7) => ({ url: 'https://www.reddit.com/r/x', tab: { id: tabId } as chrome.tabs.Tab });

const model = (over: Partial<Verdict> = {}): Verdict => ({ isSlop: true, confidence: 0.9, reasonCode: 'model-judgement', shortLabel: 'x', layer: 2, engine: 'ollama', ...over });

describe('verdict cache fingerprint', () => {
  const settings = (over: Partial<Settings> = {}): Settings => ({ ...structuredClone(DEFAULT_SETTINGS), ...over });

  it('stamps model verdicts, strips usage, and drops them when engine, model or prompt change but survive rule updates', async () => {
    const inner = fakeCache();
    let ctx = { settings: settings(), rulesVersion: 'r1' };
    const store = createFingerprintedStore(() => inner, async () => ctx);
    await store.put([
      { hash: 'm', verdict: model({ usage: { inputTokens: 1, outputTokens: 1, estimated: true } }) },
      { hash: 'u', verdict: { isSlop: false, confidence: 1, reasonCode: 'user-override', shortLabel: 'x', layer: 1 } },
      { hash: 'l1', verdict: { isSlop: true, confidence: 1, reasonCode: 'rule-domain', shortLabel: 'x', layer: 1 } },
    ]);
    expect(inner.map.get('m')!.usage).toBeUndefined();
    expect(inner.map.get('m')!.fingerprint).toBe(verdictFingerprint('ollama', ctx));
    expect((await store.get(['m', 'u', 'l1'])).every(Boolean)).toBe(true);
    ctx = { settings: settings({ customPrompt: 'I hate crypto threads' }), rulesVersion: 'r1' };
    expect(await store.get(['m', 'u', 'l1'])).toEqual([null, expect.objectContaining({ reasonCode: 'user-override' }), expect.objectContaining({ reasonCode: 'rule-domain' })]);
    ctx = { settings: settings(), rulesVersion: 'r2' };
    expect((await store.get(['m']))[0]).toMatchObject({ isSlop: true });
    ctx = { settings: settings({ ollama: { baseUrl: DEFAULT_SETTINGS.ollama.baseUrl, model: 'gemma3:4b' } }), rulesVersion: 'r1' };
    expect((await store.get(['m']))[0]).toBeNull();
    ctx = { settings: settings(), rulesVersion: 'r1' };
    expect((await store.get(['m']))[0]).toMatchObject({ isSlop: true });
    inner.map.set('legacy', model());
    expect((await store.get(['legacy']))[0]).toBeNull();
  });
});

describe('toolbar icon', () => {
  it('chooses paused over scanning over normal', () => {
    expect(iconState({ enabled: true, paused: false, scanning: false })).toBe('normal');
    expect(iconState({ enabled: true, paused: false, scanning: true })).toBe('scanning');
    expect(iconState({ enabled: true, paused: true, scanning: true })).toBe('paused');
    expect(iconState({ enabled: false, paused: false, scanning: true })).toBe('paused');
    expect(isHostPaused({ enabled: true, pausedDomains: ['reddit.com'] }, 'old.reddit.com')).toBe(true);
    expect(isHostPaused({ enabled: true, pausedDomains: ['reddit.com'] }, 'x.com')).toBe(false);
    expect(PALETTES.normal).toEqual({ tile: '#B3202B', helmet: '#0E0B0A', visor: '#F3E9D8' });
    expect(sheenCenter(0)).toBeLessThan(sheenCenter(SCAN_FRAMES - 1));
  });

  it('applies per-tab paused icons and throttles the visor sweep to once per 3s per tab', async () => {
    let now = 0;
    const timers: { fn: () => void; at: number }[] = [];
    const calls: { tabId?: number; sig: string }[] = [];
    let settings = { enabled: true, pausedDomains: ['x.com'] };
    const icons = createIconController({
      getSettings: async () => settings,
      setIcon: async (d) => void calls.push({ tabId: d.tabId, sig: (d.imageData as any)[16] }),
      images: (state, frame) => ({ 16: `${state}:${frame}`, 32: `${state}:${frame}` }) as any,
      now: () => now,
      setTimer: (fn, ms) => {
        const t = { fn, at: now + ms };
        timers.push(t);
        return t;
      },
      clearTimer: (t) => timers.splice(timers.indexOf(t as any), 1),
    });
    const flush = async () => {
      for (let i = 0; i < 50; i++) await Promise.resolve();
    };
    const advance = async (ms: number) => {
      const end = now + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const next = timers[0];
        if (!next || next.at > end) break;
        timers.shift();
        now = next.at;
        next.fn();
        await flush();
      }
      now = end;
    };
    icons.setHost(1, 'x.com');
    icons.setHost(2, 'reddit.com');
    await flush();
    expect(calls).toEqual([{ tabId: 1, sig: 'paused:0' }, { tabId: 2, sig: 'normal:0' }]);
    calls.length = 0;
    icons.activity(2, 'start');
    await advance(SCAN_FRAMES * 125 + 10);
    expect(calls.filter((c) => c.sig.startsWith('scanning')).length).toBe(SCAN_FRAMES);
    expect(calls.at(-1)).toEqual({ tabId: 2, sig: 'normal:0' });
    calls.length = 0;
    await advance(1000);
    expect(calls).toHaveLength(0);
    await advance(SCAN_MIN_GAP_MS);
    expect(calls.some((c) => c.sig.startsWith('scanning'))).toBe(true);
    icons.activity(2, 'idle');
    await advance(5000);
    calls.length = 0;
    await advance(10_000);
    expect(calls).toHaveLength(0);
    icons.activity(1, 'start');
    await advance(4000);
    expect(calls.some((c) => c.tabId === 1 && c.sig.startsWith('scanning'))).toBe(false);
    settings = { enabled: false, pausedDomains: [] };
    calls.length = 0;
    await icons.refreshAll();
    expect(calls).toContainEqual({ tabId: undefined, sig: 'paused:0' });
    expect(calls).toContainEqual({ tabId: 2, sig: 'paused:0' });
  });
});

function entry(hash: string, over: Partial<HiddenEntry> = {}): HiddenEntry {
  return {
    hash,
    kind: 'post',
    domain: 'www.reddit.com',
    snippet: `text ${hash}`,
    authorId: 'u/farm',
    verdict: { isSlop: true, confidence: 0.8, reasonCode: 'template-opener', shortLabel: 'Generic AI template', layer: 1 },
    signals: ['template-opener'],
    ts: 1,
    ...over,
  };
}

function setup(judgeOver: Partial<SlopJudge> = {}) {
  const chrome: ChromeMock = installChromeMock();
  const cache = fakeCache();
  const judge: SlopJudge = {
    id: 'ollama',
    label: 'Local Ollama',
    remote: false,
    multimodal: false,
    status: async () => ({ state: 'ready' }),
    judge: vi.fn(async () => model()),
    ...judgeOver,
  };
  const registry = {
    overview: vi.fn(),
    test: vi.fn(),
    ollamaModels: vi.fn(async () => []),
    invalidate: vi.fn(),
    resolve: vi.fn(async () => judge),
  } as unknown as Registry;
  const getSettings = async () => (await import('../../src/background/settings')).getSettings();
  const kept: number[] = [];
  const activity: [number, string][] = [];
  const queue = new JudgeQueue({
    getSettings,
    cache: () => cache,
    resolveJudge: async () => judge,
    allowJudge: async (j, s) => !(j.remote && (await (await import('../../src/background/spend')).isBudgetExhausted(s))),
    onKeptLocal: (n) => kept.push(n),
    onActivity: (tabId, state) => activity.push([tabId, state]),
  });
  const seen: [number, string | null][] = [];
  const router = createRouter({
    registry,
    queue,
    cache: () => cache,
    rulesInfo: async () => ({ version: 'v', counts: {}, source: 'bundled' as const }),
    nanoDownload: async () => ({ state: 'ready' }),
    onTabSeen: (tabId, host) => seen.push([tabId, host]),
    extensionOrigin: EXT,
    random: () => 0,
  });
  chrome.runtime.onMessage.addListener(router.listener);
  const send = (msg: unknown, sender: object = popup) => sendToListener(chrome, msg, sender);
  return { chrome, cache, judge, registry, router, send, kept, activity, seen };
}

describe('router: wave messages', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    resetMemoryStorage();
    t = setup();
  });
  afterEach(() => uninstallChromeMock());

  it('get-quips serves a valid quip set to anyone', async () => {
    const q = (await t.send({ type: 'get-quips' }, content())) as any;
    expect(typeof q.version).toBe('string');
    expect(q.quips.length).toBeGreaterThan(0);
  });

  it('privileged messages are refused for content scripts', async () => {
    for (const type of ['get-impact', 'audit-sample', 'audit-answer', 'test-prompt']) {
      expect(await t.send({ type, n: 1, hash: 'x', correct: true, customPrompt: '', sample: 'x' }, content())).toEqual({ error: 'not allowed' });
    }
  });

  it('log-hidden feeds impact, audit pool, authors and kept-local; get-impact reports it', async () => {
    await t.send({ type: 'log-hidden', entries: [entry('a'), entry('b', { verdict: { ...entry('b').verdict, layer: 2 } })] }, content(7));
    await t.send({ type: 'log-hidden', entries: [entry('a')] }, content(8));
    const r = (await t.send({ type: 'get-impact' })) as any;
    expect(r.totals).toMatchObject({ allTime: 2, today: 2, byPlatform: { reddit: 2 } });
    expect(r.timeSavedSeconds).toBe(12);
    expect(r.reviewed).toEqual({ confirmed: 0, rejected: 0, unreviewed: 2 });
    expect(r.spend.keptLocal).toBe(1);
    expect((t.chrome.storage.local.data.auditPool as any[]).map((p) => p.hash)).toEqual(['a', 'b']);
    const authors = (await t.send({ type: 'get-author-snapshot' }, content())) as any;
    expect(authors['reddit:u/farm'].slopEvidence).toBeCloseTo(1.6);
    expect(t.seen).toContainEqual([7, 'www.reddit.com']);
  });

  it('decide and feedback update reviewed counts and author clean evidence', async () => {
    await t.send({ type: 'log-hidden', entries: [entry('a'), entry('b')] }, content(7));
    await t.send({ type: 'decide', hash: 'a', tabId: 7, decision: 'not-slop' });
    await t.send({ type: 'feedback', hash: 'b', domain: 'www.reddit.com', verdict: 'slop', authorId: 'u/farm' }, content(7));
    const r = (await t.send({ type: 'get-impact' })) as any;
    expect(r.reviewed).toEqual({ confirmed: 1, rejected: 1, unreviewed: 0 });
    const a = (t.chrome.storage.local.data.authors as any)['reddit:u/farm'];
    expect(a.cleanEvidence).toBeCloseTo(3);
    expect(a.slopEvidence).toBeCloseTo(1.6 + 2);
    expect(((await t.send({ type: 'audit-sample', n: 5 })) as any).items).toEqual([]);
  });

  it('audit-sample excludes audited items; audit-answer tallies and records a decision for learning', async () => {
    await t.send({ type: 'log-hidden', entries: [entry('a'), entry('b'), entry('c')] }, content(7));
    const s1 = ((await t.send({ type: 'audit-sample', n: 2 })) as any).items;
    expect(s1).toHaveLength(2);
    expect(s1[0].snippet).toMatch(/^text /);
    await t.send({ type: 'audit-answer', hash: s1[0].hash, correct: true });
    await t.send({ type: 'audit-answer', hash: s1[1].hash, correct: false });
    await t.send({ type: 'audit-answer', hash: s1[1].hash, correct: false });
    const s2 = ((await t.send({ type: 'audit-sample', n: 5 })) as any).items;
    expect(s2.map((x: any) => x.hash)).toEqual(['a', 'b', 'c'].filter((h) => h !== s1[0].hash && h !== s1[1].hash));
    const r = (await t.send({ type: 'get-impact' })) as any;
    expect(r.audit).toEqual({ sampled: 2, correct: 1 });
    expect(r.reviewed).toMatchObject({ confirmed: 1, rejected: 1 });
    expect(t.cache.map.get(s1[1].hash)).toMatchObject({ isSlop: false, reasonCode: 'user-override' });
    expect(t.chrome.storage.local.data.signalStats).toEqual({ 'template-opener': { slop: 1, notSlop: 1 } });
  });

  it('judge reports tab activity, passes the custom prompt and counts local verdicts as kept local', async () => {
    await setSettings({ customPrompt: 'Crypto shilling is always slop.' });
    await t.send({ type: 'judge', items: [{ item: makeItem({ hash: 'j1' }), heuristics: makeHeuristics() }] }, content(7));
    expect((t.judge.judge as any).mock.calls[0][0].customPrompt).toBe('Crypto shilling is always slop.');
    expect(t.activity).toEqual([[7, 'start'], [7, 'idle']]);
    await t.send({ type: 'judge', items: [{ item: makeItem({ hash: 'j1' }), heuristics: makeHeuristics() }] }, content(7));
    expect(t.kept).toEqual([1, 1]);
  });

  it('test-prompt runs the active engine on a synthetic item without caching', async () => {
    const r = (await t.send({ type: 'test-prompt', customPrompt: 'Be harsh on listicles', sample: 'Top 10 ways to 10x' })) as any;
    expect(r).toMatchObject({ engine: 'ollama', verdict: { isSlop: true } });
    const input = (t.judge.judge as any).mock.calls[0][0];
    expect(input.customPrompt).toBe('Be harsh on listicles');
    expect(input.item.text).toBe('Top 10 ways to 10x');
    expect(t.cache.put).not.toHaveBeenCalled();
    expect(((await t.send({ type: 'test-prompt', customPrompt: '', sample: ' ' })) as any).error).toBeTruthy();
  });

  it('test-prompt reports when no engine is ready', async () => {
    (t.registry.resolve as any).mockResolvedValueOnce(null);
    expect(await t.send({ type: 'test-prompt', customPrompt: '', sample: 'hello' })).toMatchObject({ verdict: null, engine: 'layer1' });
  });
});

describe('BYOK daily budget', () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    resetMemoryStorage();
    t = setup({ id: 'byok', remote: true });
  });
  afterEach(() => uninstallChromeMock());

  it('stops calling the paid API once today is over budget', async () => {
    await setSettings({ byok: { ...DEFAULT_SETTINGS.byok, dailyBudgetUsd: 0.01 } });
    const { recordUsage } = await import('../../src/background/spend');
    const s = (await import('../../src/background/settings')).getSettings;
    await recordUsage({ inputTokens: 1, outputTokens: 1, costUsd: 0.02, estimated: false }, await s());
    const r = (await t.send({ type: 'judge', items: [{ item: makeItem({ hash: 'b1' }), heuristics: makeHeuristics() }] }, content())) as any;
    expect(r.verdicts).toEqual([null]);
    expect(t.judge.judge).not.toHaveBeenCalled();
    expect(((await t.send({ type: 'get-impact' })) as any).spend).toMatchObject({ budgetHitToday: true, cloudCalls: 1 });
    expect(((await t.send({ type: 'test-prompt', customPrompt: '', sample: 'x' })) as any).error).toMatch(/budget/);
  });
});
