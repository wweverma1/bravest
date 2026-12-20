import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authUrl, base64url, connectOpenRouter, identityApi, OPENROUTER_DEFAULT_MODEL, OPENROUTER_KEYS_URL, pkcePair } from '../../src/background/openrouter';
import { createIconController, HELMET_PATH, PALETTES, renderIcon, VISOR_PATH } from '../../src/background/icon';
import { JudgeQueue } from '../../src/background/queue';
import { createRouter } from '../../src/background/router';
import { getSettings, setSettings } from '../../src/background/settings';
import { resetMemoryStorage } from '../../src/background/storage';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import type { Registry } from '../../src/judges/registry';
import type { SlopJudge } from '../../src/shared/types';
import { installChromeMock, uninstallChromeMock } from '../helpers/chrome-mock';
import { makeHeuristics, makeItem } from '../helpers/judge-fixtures';
import { fakeCache } from './fakes';

describe('OpenRouter PKCE', () => {
  beforeEach(() => {
    resetMemoryStorage();
    installChromeMock();
  });
  afterEach(() => uninstallChromeMock());

  it('builds an S256 challenge from the verifier', async () => {
    const { verifier, challenge } = await pkcePair();
    expect(verifier).toMatch(/^[A-Za-z0-9_-]{64}$/);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    expect(challenge).toBe(base64url(digest));
    const u = new URL(authUrl('https://abc.chromiumapp.org/openrouter', challenge, 'st'));
    expect(u.origin + u.pathname).toBe('https://openrouter.ai/auth');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('callback_url')).toBe('https://abc.chromiumapp.org/openrouter');
  });

  function identity(redirect: (url: string) => string | undefined | Promise<string | undefined>) {
    return {
      getRedirectURL: vi.fn((p?: string) => `https://abc.chromiumapp.org/${p ?? ''}`),
      launchWebAuthFlow: vi.fn(async ({ url }: { url: string; interactive: boolean }) => redirect(url)),
    };
  }

  it('exchanges the code for a key and configures BYOK in one call', async () => {
    let sentChallenge = '';
    const id = identity((url) => {
      const u = new URL(url);
      sentChallenge = u.searchParams.get('code_challenge')!;
      return `https://abc.chromiumapp.org/openrouter?code=the-code&state=${u.searchParams.get('state')}`;
    });
    let body: any;
    const fetchImpl = vi.fn(async (url: any, init: any) => {
      expect(url).toBe(OPENROUTER_KEYS_URL);
      body = JSON.parse(init.body);
      return new Response(JSON.stringify({ key: 'sk-or-v1-abcdefghijkl' }), { status: 200 });
    });
    const r = await connectOpenRouter({ identity: id, fetchImpl: fetchImpl as any, getSettings, setSettings });
    expect(r).toEqual({ ok: true, model: OPENROUTER_DEFAULT_MODEL });
    expect(id.launchWebAuthFlow.mock.calls[0][0].interactive).toBe(true);
    expect(body.code).toBe('the-code');
    expect(body.code_challenge_method).toBe('S256');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.code_verifier)));
    expect(base64url(digest)).toBe(sentChallenge);
    const s = await getSettings();
    expect(s.engine).toBe('byok');
    expect(s.byok).toMatchObject({ baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-or-v1-abcdefghijkl', model: OPENROUTER_DEFAULT_MODEL, dailyBudgetUsd: 0.5 });
    expect(s.byok.inputPricePerMTok).toBeGreaterThan(0);
  });

  it('keeps an existing daily budget', async () => {
    await setSettings({ byok: { ...DEFAULT_SETTINGS.byok, dailyBudgetUsd: 2 } });
    const id = identity((url) => `https://abc.chromiumapp.org/openrouter?code=c&state=${new URL(url).searchParams.get('state')}`);
    const fetchImpl = async () => new Response(JSON.stringify({ key: 'sk-or-v1-abcdefghijkl' }));
    await connectOpenRouter({ identity: id, fetchImpl: fetchImpl as any, getSettings, setSettings });
    expect((await getSettings()).byok.dailyBudgetUsd).toBe(2);
  });

  it('reports cancellation, state mismatch, bad exchanges and missing identity', async () => {
    const base = { getSettings, setSettings };
    const cancelled = identity(() => Promise.reject(new Error('The user did not approve access.')));
    expect(await connectOpenRouter({ ...base, identity: cancelled })).toEqual({ ok: false, error: 'Sign-in was cancelled' });
    const forged = identity(() => 'https://abc.chromiumapp.org/openrouter?code=c&state=evil');
    expect((await connectOpenRouter({ ...base, identity: forged })).error).toMatch(/did not match/);
    const ok = identity((url) => `https://abc.chromiumapp.org/openrouter?code=c&state=${new URL(url).searchParams.get('state')}`);
    expect((await connectOpenRouter({ ...base, identity: ok, fetchImpl: (async () => new Response('', { status: 403 })) as any })).error).toMatch(/expired/);
    expect((await connectOpenRouter({ ...base, identity: null })).error).toMatch(/not supported/);
    expect((await getSettings()).byok.apiKey).toBe('');
    expect(identityApi({})).toBeNull();
    expect(identityApi({ browser: { identity: ok } })).toBe(ok);
  });

  it('router exposes detect-providers and openrouter-connect to extension pages only', async () => {
    const chrome = installChromeMock();
    const router = createRouter({
      registry: {} as Registry,
      queue: {} as JudgeQueue,
      cache: () => fakeCache(),
      rulesInfo: async () => ({ version: '', counts: {}, source: 'bundled' as const }),
      nanoDownload: async () => ({ state: 'ready' }),
      detectProviders: async () => ({ os: 'mac', options: [], checkedAt: 1 }),
      openRouterConnect: async () => ({ ok: true, model: 'm' }),
      extensionOrigin: 'chrome-extension://testextensionid/',
    });
    const page = { url: 'chrome-extension://testextensionid/onboarding.html' };
    expect(await router.handle({ type: 'detect-providers' }, page)).toEqual({ os: 'mac', options: [], checkedAt: 1 });
    expect(await router.handle({ type: 'openrouter-connect' }, page)).toEqual({ ok: true, model: 'm' });
    await expect(router.handle({ type: 'openrouter-connect' }, { url: 'https://x.com/', tab: { id: 1 } })).rejects.toThrow(/not allowed/);
    expect(chrome).toBeTruthy();
  });
});

describe('icon persistence and rendering', () => {
  it('restores tab hosts after a service worker restart so pausing repaints the tab', async () => {
    let saved: Record<string, string> = {};
    const calls: { tabId?: number; sig: string }[] = [];
    let settings = { enabled: true, pausedDomains: [] as string[] };
    const make = () =>
      createIconController({
        getSettings: async () => settings,
        setIcon: async (d) => void calls.push({ tabId: d.tabId, sig: (d.imageData as any)[16] }),
        images: (state, frame) => ({ 16: `${state}:${frame}`, 32: `${state}:${frame}` }) as any,
        loadHosts: async () => saved,
        saveHosts: async (h) => void (saved = h),
      });
    make().setHost(5, 'www.linkedin.com');
    await new Promise((r) => setTimeout(r, 0));
    expect(saved).toEqual({ 5: 'www.linkedin.com' });
    settings = { enabled: true, pausedDomains: ['linkedin.com'] };
    calls.length = 0;
    await make().refreshAll();
    expect(calls).toContainEqual({ tabId: 5, sig: 'paused:0' });
  });

  it('draws tile, helmet and visor in palette colours and clips the sheen to the visor only when scanning', () => {
    const log: string[] = [];
    class Ctx {
      fillStyle: unknown = '';
      globalCompositeOperation = '';
      scale() {}
      beginPath() {}
      moveTo() {}
      arcTo() {}
      closePath() {}
      save() {}
      restore() {}
      fill(p?: unknown) {
        log.push(`fill:${typeof this.fillStyle === 'string' ? this.fillStyle : 'gradient'}:${p ? (p as any).d.length : 'tile'}`);
      }
      clip(p: unknown) {
        log.push(`clip:${(p as any).d.length}`);
      }
      fillRect() {
        log.push('sheen');
      }
      createLinearGradient() {
        return { addColorStop: (_o: number, c: string) => log.push(`stop:${c}`) };
      }
      getImageData(_x: number, _y: number, w: number, h: number) {
        return { width: w, height: h };
      }
    }
    vi.stubGlobal('OffscreenCanvas', class { constructor(public w: number, public h: number) {} getContext() { return new Ctx(); } });
    vi.stubGlobal('Path2D', class { constructor(public d: string) {} });
    try {
      const img = renderIcon('normal', 32) as any;
      expect(img).toEqual({ width: 32, height: 32 });
      expect(log.filter((l) => l.startsWith('fill:'))).toEqual([`fill:${PALETTES.normal.tile}:tile`, `fill:${PALETTES.normal.helmet}:${HELMET_PATH.length}`, `fill:${PALETTES.normal.visor}:${VISOR_PATH.length}`]);
      expect(log.some((l) => l.startsWith('clip'))).toBe(false);
      log.length = 0;
      renderIcon('scanning', 16, 3);
      expect(log).toContain(`clip:${VISOR_PATH.length}`);
      expect(log).toContain('sheen');
      expect(log).toContain('stop:rgba(255,255,255,1)');
      log.length = 0;
      renderIcon('paused', 16);
      expect(log[0]).toBe(`fill:${PALETTES.paused.tile}:tile`);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(renderIcon('normal', 16)).toBeNull();
  });
});

describe('budget checked per item', () => {
  beforeEach(() => {
    resetMemoryStorage();
    installChromeMock();
  });
  afterEach(() => uninstallChromeMock());

  it('stops sending queued items once spend crosses the budget mid-batch', async () => {
    let spent = 0;
    const judge: SlopJudge = {
      id: 'byok',
      label: 'BYOK',
      remote: true,
      multimodal: false,
      status: async () => ({ state: 'ready' }),
      judge: vi.fn(async () => {
        spent += 1;
        return { isSlop: true, confidence: 0.9, reasonCode: 'model-judgement' as const, shortLabel: 'x', layer: 2 as const };
      }),
    };
    const q = new JudgeQueue({
      getSettings,
      cache: () => fakeCache(),
      resolveJudge: async () => judge,
      allowJudge: async () => spent < 4,
    });
    const items = Array.from({ length: 10 }, (_, i) => ({ item: makeItem({ hash: `b${i}` }), heuristics: makeHeuristics() }));
    const out = await q.judgeBatch(items);
    const calls = (judge.judge as any).mock.calls.length;
    expect(calls).toBeGreaterThanOrEqual(4);
    expect(calls).toBeLessThanOrEqual(4 + 2);
    expect(out.filter(Boolean)).toHaveLength(calls);
    expect(out.filter((v) => v === null).length).toBeGreaterThanOrEqual(4);
  });
});
