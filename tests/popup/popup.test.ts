import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HiddenEntry } from '../../src/shared/types';
import { dayKey } from '../../src/dashboard/demo-data';
import { click, makeChrome, patches, sent, type Handler, type Stub } from './chrome-stub';
import { flush, installDom } from './dom-env';

const HIDDEN: HiddenEntry[] = [
  {
    hash: 'aaa', kind: 'video', domain: 'youtube.com', title: 't', snippet: 's',
    verdict: { isSlop: true, confidence: 0.9, reasonCode: 'ai-voiceover', shortLabel: 'AI voiceover', layer: 1 },
    signals: ['ai-voiceover'], ts: 1,
  },
];

const NANO = { provider: 'nano', engine: 'nano', state: 'ready', title: "Chrome's built-in AI is ready", detail: 'd', action: 'use' };
const OPENROUTER = { provider: 'openrouter', engine: 'byok', state: 'ready', title: 'Sign in with OpenRouter', detail: 'd', action: 'openrouter-connect' };
const INSTALL = { provider: 'ollama', engine: 'ollama', state: 'install', title: 'Get free AI', detail: 'd', action: 'copy-command', command: 'curl x | bash' };

let stub: Stub;

async function boot(tabUrl = 'https://www.youtube.com/watch?v=1', extra: Record<string, Handler> = {}): Promise<void> {
  installDom();
  stub = makeChrome(tabUrl, extra);
  Object.defineProperty(globalThis, 'chrome', { value: stub.chrome, configurable: true, writable: true });
  vi.resetModules();
  const { mount } = await import('../../src/popup/app');
  await mount();
  await flush();
}

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

describe('popup: one calm screen', () => {
  beforeEach(() => { vi.useRealTimers(); });
  afterEach(() => { Reflect.deleteProperty(globalThis, 'chrome'); });

  it('has no tabs, mode or sensitivity controls', async () => {
    await boot();
    expect(document.querySelector('[role="tablist"]')).toBeNull();
    expect(document.querySelector('input[name="mode"]')).toBeNull();
    expect(document.getElementById('sens')).toBeNull();
    expect(document.querySelector('#logo svg.helmet')).not.toBeNull();
  });

  it('shows one hero number with plain words', async () => {
    await boot();
    expect(el('hero-num').textContent).toBe('10');
    expect(el('hero-words').textContent).toBe('kept out today');
  });

  it('formats large hero numbers with separators', async () => {
    await boot(undefined, { 'get-stats': () => ({ tab: 0, today: 12873, allTime: 99999, day: 'd' }) });
    expect(el('hero-num').textContent).toBe('12,873');
  });

  it('says all clear when nothing was kept out today', async () => {
    await boot(undefined, { 'get-stats': () => ({ tab: 0, today: 0, allTime: 50, day: 'd' }) });
    expect(el('hero-num').textContent).toBe('');
    expect(el('hero-words').textContent).toBe('All clear on this page');
    expect(el('hero').dataset.clear).toBe('true');
  });

  it('pauses and resumes the current site with one switch', async () => {
    await boot('https://www.reddit.com/r/test');
    const toggle = el('site-toggle');
    expect(el('site-label').textContent).toBe('On for reddit.com');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    click(toggle);
    await flush();
    expect(patches(stub)).toContainEqual({ pausedDomains: ['reddit.com'] });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(el('site-label').textContent).toBe('Paused on reddit.com');
    click(toggle);
    await flush();
    expect(patches(stub).at(-1)).toEqual({ pausedDomains: [] });
  });

  it('shows what pausing costs, honestly, from this week only', async () => {
    const days = Array.from({ length: 10 }, (_, i) => ({ day: dayKey(new Date(Date.now() - (9 - i) * 86400000)), total: 5, byPlatform: { reddit: 2, youtube: 3 }, byReason: {}, byLayer: { 1: 5, 2: 0 } }));
    await boot('https://www.reddit.com/r/test', {
      'get-impact': () => ({ days, totals: { allTime: 50, today: 5, byPlatform: {}, byReason: {} }, reviewed: { confirmed: 0, rejected: 0, unreviewed: 0 }, audit: { sampled: 0, correct: 0 }, spend: { todayUsd: 0, monthUsd: 0, allTimeUsd: 0, inputTokens: 0, outputTokens: 0, estimated: false, cloudCalls: 0, keptLocal: 0, budgetHitToday: false }, timeSavedSeconds: 0, milestones: [] }),
    });
    expect(el('site-note').hidden).toBe(true);
    click(el('site-toggle'));
    await flush();
    expect(el('site-note').hidden).toBe(false);
    expect(el('site-note').textContent).toContain('14 things');
  });

  it('turns the shield back on when it is off everywhere', async () => {
    await boot(undefined, { 'get-settings': () => ({ ...stub.settings, enabled: false }) });
    expect(el('site-label').textContent).toBe('Off everywhere');
    click(el('site-toggle'));
    await flush();
    expect(patches(stub)).toContainEqual({ enabled: true });
  });

  it('offers one Protect button on uncovered sites and asks for just that site', async () => {
    await boot('https://example.com/post');
    expect(el('protect-wrap').hidden).toBe(false);
    expect(el('site-toggle').hidden).toBe(true);
    click(el('protect'));
    expect(stub.chrome.permissions.request).toHaveBeenCalledWith({ origins: ['https://example.com/*'] });
    await flush();
    expect(sent(stub)).toContainEqual({ type: 'enable-tab', tabId: 7 });
    expect(el('protect-wrap').hidden).toBe(true);
    expect(el('site-label').textContent).toBe('On for example.com');
  });

  it('rests on browser pages', async () => {
    await boot('chrome://extensions');
    expect(el<HTMLButtonElement>('site-toggle').disabled).toBe(true);
    expect(el('site-label').textContent).toBe('Resting on this page');
    expect(el('protect-wrap').hidden).toBe(true);
  });

  it('offers the single best AI option as one click when on rules only', async () => {
    await boot(undefined, { 'detect-providers': () => ({ os: 'mac', checkedAt: 1, options: [NANO, OPENROUTER] }) });
    expect(el('engine-text').textContent).toBe('Basic shield');
    expect(el('engine-cta').textContent).toBe('Use Chrome AI →');
    click(el('engine-line'));
    await flush();
    expect(patches(stub)).toContainEqual({ engine: 'nano' });
    expect(stub.chrome.tabs.create).not.toHaveBeenCalled();
  });

  it('requests OpenRouter access inside the click before connecting', async () => {
    await boot(undefined, { 'detect-providers': () => ({ os: 'mac', checkedAt: 1, options: [OPENROUTER] }), 'openrouter-connect': () => ({ ok: true }) });
    expect(el('engine-cta').textContent).toBe('Use OpenRouter →');
    stub.log.length = 0;
    click(el('engine-line'));
    expect(stub.chrome.permissions.request).toHaveBeenCalledWith({ origins: ['https://openrouter.ai/*'] });
    expect(stub.log[0]).toBe('perm:https://openrouter.ai/*');
    await flush();
    expect(sent(stub).some((m) => m.type === 'openrouter-connect')).toBe(true);
  });

  it('sends install-only cases to Settings', async () => {
    await boot(undefined, { 'detect-providers': () => ({ os: 'mac', checkedAt: 1, options: [INSTALL] }) });
    expect(el('engine-cta').textContent).toBe('Add AI helper →');
    click(el('engine-line'));
    expect(stub.chrome.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://test-ext/dashboard.html#ai' });
  });

  it('says the AI helper is on when one is active', async () => {
    await boot(undefined, { 'engine-status': () => ({ active: 'ollama', statuses: { ollama: { state: 'ready' } } }) });
    expect(el('engine-text').textContent).toBe('AI helper is on');
    expect(el('engine-cta').textContent).toBe('');
  });

  it('shows Review only when this tab has hidden items', async () => {
    await boot();
    expect(el('review-link').hidden).toBe(true);
    await boot(undefined, { 'hidden-log': () => ({ entries: HIDDEN }) });
    expect(el('review-link').hidden).toBe(false);
    expect(el('review-count').textContent).toBe('1');
    click(el('review-link'));
    await flush();
    expect(stub.chrome.tabs.sendMessage).toHaveBeenCalledWith(7, { type: 'open-review' });
  });

  it('opens Settings in a tab', async () => {
    await boot();
    click(el('open-settings'));
    expect(stub.chrome.tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://test-ext/dashboard.html' });
  });

  it('applies the saved theme', async () => {
    await boot(undefined, { 'get-settings': () => ({ ...stub.settings, theme: 'spartan' }) });
    expect(document.documentElement.dataset.theme).toBe('spartan');
  });

  it('survives a silent background', async () => {
    installDom();
    stub = makeChrome('https://www.youtube.com/');
    stub.chrome.runtime.sendMessage.mockImplementation(async () => undefined);
    Object.defineProperty(globalThis, 'chrome', { value: stub.chrome, configurable: true, writable: true });
    vi.resetModules();
    const { mount } = await import('../../src/popup/app');
    await mount();
    await flush();
    expect(el('hero-num').querySelector('.skel')).not.toBeNull();
    expect(el<HTMLButtonElement>('site-toggle').disabled).toBe(true);
  });

  it('runs a realistic demo when chrome is absent', async () => {
    installDom('http://localhost/popup.html?url=https://example.org/');
    Reflect.deleteProperty(globalThis, 'chrome');
    vi.resetModules();
    const { mount } = await import('../../src/popup/app');
    await mount();
    await new Promise((r) => setTimeout(r, 900));
    expect(el('hero-num').textContent).toBe('184');
    expect(el('protect-wrap').hidden).toBe(false);
  });
});
