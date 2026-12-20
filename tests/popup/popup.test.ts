import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import type { HiddenEntry, Settings } from '../../src/shared/types';
import { flush, installDom } from './dom-env';

const MATCHES = ['https://www.youtube.com/*', 'https://www.reddit.com/*', 'https://www.google.com/search*', 'https://medium.com/*'];

const HIDDEN: HiddenEntry[] = [
  {
    hash: 'aaa', kind: 'video', domain: 'youtube.com', title: 'Private title', snippet: 'private snippet', authorId: 'UC1',
    verdict: { isSlop: true, confidence: 0.9, reasonCode: 'ai-voiceover', shortLabel: 'AI voiceover', layer: 1 },
    signals: ['ai-voiceover'], ts: 1, decision: 'slop',
  },
  {
    hash: 'bbb', kind: 'comment', domain: 'youtube.com', snippet: 'a human comment',
    verdict: { isSlop: true, confidence: 0.6, reasonCode: 'template-cadence', shortLabel: 'Cadence', layer: 1 },
    signals: ['template-cadence'], ts: 2,
  },
];

interface Stub {
  log: string[];
  settings: Settings;
  chrome: {
    runtime: { id: string; sendMessage: ReturnType<typeof vi.fn>; getManifest: () => unknown };
    storage: { onChanged: { addListener: ReturnType<typeof vi.fn> } };
    tabs: { query: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>; sendMessage: ReturnType<typeof vi.fn> };
    permissions: { contains: ReturnType<typeof vi.fn>; request: ReturnType<typeof vi.fn> };
  };
}

function makeChrome(tabUrl: string): Stub {
  const log: string[] = [];
  const settings: Settings = structuredClone(DEFAULT_SETTINGS);
  const handlers: Record<string, (m: Record<string, unknown>) => unknown> = {
    'get-settings': () => structuredClone(settings),
    'set-settings': (m) => { Object.assign(settings, m.patch); return structuredClone(settings); },
    'get-stats': () => ({ tab: 3, today: 10, allTime: 1234, day: '2026-12-20' }),
    'engine-status': () => ({ active: 'layer1', statuses: { nano: { state: 'unavailable', detail: 'no' } } }),
    'get-rules-info': () => ({ version: 'r-42', counts: { domains: 5, patterns: 2 } }),
    'hidden-log': () => ({ entries: structuredClone(HIDDEN) }),
    decide: () => ({ ok: true }),
    'enable-tab': () => ({ ok: true }),
  };
  const chrome: Stub['chrome'] = {
    runtime: {
      id: 'test-ext',
      sendMessage: vi.fn(async (m: Record<string, unknown>) => { log.push(`send:${m.type}`); return handlers[m.type as string]?.(m); }),
      getManifest: () => ({ version: '9.9.9', content_scripts: [{ matches: MATCHES, js: ['content.js'] }] }),
    },
    storage: { onChanged: { addListener: vi.fn() } },
    tabs: {
      query: vi.fn(async () => [{ id: 7, url: tabUrl }]),
      create: vi.fn(async () => ({})),
      sendMessage: vi.fn(async () => ({ ok: true })),
    },
    permissions: {
      contains: vi.fn(async () => false),
      request: vi.fn(async (p: { origins: string[] }) => { log.push(`perm:${p.origins.join(',')}`); return true; }),
    },
  };
  return { log, settings, chrome };
}

let stub: Stub;

async function boot(tabUrl = 'https://www.youtube.com/watch?v=1'): Promise<void> {
  installDom();
  stub = makeChrome(tabUrl);
  Object.defineProperty(globalThis, 'chrome', { value: stub.chrome, configurable: true, writable: true });
  vi.resetModules();
  const { mount } = await import('../../src/popup/app');
  await mount();
  await flush();
}

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const patches = () => stub.chrome.runtime.sendMessage.mock.calls
  .map((c) => c[0] as { type: string; patch?: Partial<Settings> })
  .filter((m) => m.type === 'set-settings')
  .map((m) => m.patch);
const click = (node: Element) => node.dispatchEvent(new MouseEvent('click', { bubbles: true }));

describe('popup', () => {
  beforeEach(() => { vi.useRealTimers(); });
  afterEach(() => { Reflect.deleteProperty(globalThis, 'chrome'); });

  it('switches tabs by click and arrow keys', async () => {
    await boot();
    expect(el('panel-shield').hidden).toBe(false);
    click(el('tab-engine'));
    expect(el('panel-engine').hidden).toBe(false);
    expect(el('panel-shield').hidden).toBe(true);
    expect(el('tab-engine').getAttribute('aria-selected')).toBe('true');
    expect(el('tab-engine').tabIndex).toBe(0);
    el('tab-engine').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(el('panel-contribute').hidden).toBe(false);
    expect(document.activeElement).toBe(el('tab-contribute'));
    el('tab-contribute').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(el('panel-shield').hidden).toBe(false);
    el('tab-shield').dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    expect(el('panel-contribute').hidden).toBe(false);
  });

  it('renders settings, stats and engine pill', async () => {
    await boot();
    expect(el<HTMLInputElement>('mode-collapse').checked).toBe(true);
    expect(el('stat-all').textContent).toBe('1,234');
    expect(el('stat-tab').textContent).toBe('3');
    expect(el('engine-pill-text').textContent).toBe('Layer 1 Only');
    expect(el('site-domain').textContent).toBe('youtube.com');
    expect(el('coverage').hidden).toBe(true);
    expect(el('version').textContent).toBe('v9.9.9');
    expect(stub.chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'get-stats', tabId: 7 });
  });

  it('sends mode and sensitivity patches', async () => {
    await boot();
    const hide = el<HTMLInputElement>('mode-hide');
    hide.checked = true;
    hide.dispatchEvent(new Event('change', { bubbles: true }));
    const sens = el<HTMLInputElement>('sens');
    sens.value = '2';
    sens.dispatchEvent(new Event('input', { bubbles: true }));
    expect(el('sens-out').textContent).toBe('Strict');
    sens.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    expect(patches()).toContainEqual({ mode: 'hide' });
    expect(patches()).toContainEqual({ sensitivity: 'strict' });
  });

  it('toggles global power', async () => {
    await boot();
    click(el('power'));
    await flush();
    expect(patches()).toContainEqual({ enabled: false });
    expect(el('power').getAttribute('aria-checked')).toBe('false');
  });

  it('pauses and resumes the current site', async () => {
    await boot('https://www.reddit.com/r/test');
    const toggle = el('site-toggle');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    click(toggle);
    await flush();
    expect(patches()).toContainEqual({ pausedDomains: ['reddit.com'] });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(el('paused-list').textContent).toContain('reddit.com');
    click(toggle);
    await flush();
    expect(patches().at(-1)).toEqual({ pausedDomains: [] });
  });

  it('offers protection on uncovered sites and requests <all_urls> inside the gesture', async () => {
    await boot('https://example.com/post');
    expect(el('coverage').hidden).toBe(false);
    click(el('protect-all'));
    expect(stub.chrome.permissions.request).toHaveBeenCalledWith({ origins: ['<all_urls>'] });
    await flush();
    expect(stub.chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'enable-tab', tabId: 7 });
    expect(el('coverage').hidden).toBe(true);
  });

  it('protects a single tab', async () => {
    await boot('https://example.com/post');
    click(el('protect-tab'));
    await flush();
    expect(stub.chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'enable-tab', tabId: 7 });
    expect(el('coverage-title').textContent).toBe('Protecting this tab');
  });

  it('explains restricted browser pages', async () => {
    await boot('chrome://extensions');
    expect(el('restricted').hidden).toBe(false);
    expect(el('coverage').hidden).toBe(true);
    expect(el<HTMLButtonElement>('site-toggle').disabled).toBe(true);
  });

  it('saves BYOK after requesting the exact origin permission first', async () => {
    await boot();
    const byok = el<HTMLInputElement>('eng-byok');
    byok.checked = true;
    byok.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    el<HTMLInputElement>('byok-base').value = 'https://api.groq.com/openai/v1/';
    el<HTMLInputElement>('byok-key').value = 'gsk_secret';
    el<HTMLInputElement>('byok-model').value = 'llama-3.1-8b-instant';
    stub.log.length = 0;
    click(el('byok-save'));
    expect(stub.chrome.permissions.request).toHaveBeenCalledWith({ origins: ['https://api.groq.com/*'] });
    expect(stub.log[0]).toBe('perm:https://api.groq.com/*');
    await flush();
    expect(patches()).toContainEqual({
      byok: { baseUrl: 'https://api.groq.com/openai/v1', apiKey: 'gsk_secret', model: 'llama-3.1-8b-instant' },
      engine: 'byok',
    });
    expect(stub.settings.byok.apiKey).toBe('gsk_secret');
  });

  it('keeps preset values through a live storage refresh', async () => {
    await boot();
    const preset = [...document.querySelectorAll<HTMLButtonElement>('.presets button')].find((b) => b.textContent === 'OpenRouter')!;
    click(preset);
    expect(el<HTMLInputElement>('byok-base').value).toBe('https://openrouter.ai/api/v1');
    expect(el<HTMLInputElement>('byok-model').value).not.toBe('');
    const onChanged = stub.chrome.storage.onChanged.addListener.mock.calls[0][0] as () => void;
    onChanged();
    await new Promise((r) => setTimeout(r, 300));
    await flush();
    expect(stub.chrome.runtime.sendMessage.mock.calls.filter((c) => c[0].type === 'get-settings').length).toBeGreaterThan(1);
    expect(el<HTMLInputElement>('byok-base').value).toBe('https://openrouter.ai/api/v1');
    el<HTMLInputElement>('byok-key').value = 'k';
    click(el('byok-save'));
    expect(stub.chrome.permissions.request).toHaveBeenCalledWith({ origins: ['https://openrouter.ai/*'] });
  });

  it('rejects an invalid BYOK base URL without prompting', async () => {
    await boot();
    el<HTMLInputElement>('byok-base').value = 'not a url';
    el<HTMLInputElement>('byok-model').value = 'm';
    click(el('byok-save'));
    expect(stub.chrome.permissions.request).not.toHaveBeenCalled();
    expect(el('byok-msg').textContent).toContain('valid');
  });

  it('reveals the API key on demand', async () => {
    await boot();
    const key = el<HTMLInputElement>('byok-key');
    expect(key.type).toBe('password');
    click(document.querySelector('.reveal')!);
    expect(key.type).toBe('text');
  });

  it('lists hidden items, peeks and records decisions', async () => {
    await boot();
    expect(el('review-count').textContent).toBe('2');
    const rows = el('review-list').querySelectorAll('.entry');
    expect(rows).toHaveLength(2);
    const peek = [...rows[1].querySelectorAll('button')].find((b) => b.textContent === 'Peek')!;
    click(peek);
    await flush();
    expect(stub.chrome.tabs.sendMessage).toHaveBeenCalledWith(7, { type: 'reveal', hash: 'bbb' });
    const notSlop = [...rows[1].querySelectorAll('button')].find((b) => b.textContent === 'Not Slop')!;
    click(notSlop);
    await flush();
    expect(stub.chrome.runtime.sendMessage).toHaveBeenCalledWith({ type: 'decide', hash: 'bbb', tabId: 7, decision: 'not-slop' });
    click(el('open-review'));
    await flush();
    expect(stub.chrome.tabs.sendMessage).toHaveBeenCalledWith(7, { type: 'open-review' });
  });

  it('shares decided items as a privacy-safe GitHub issue', async () => {
    await boot();
    const boxes = el('review-list').querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
    expect(boxes[0].checked).toBe(true);
    expect(boxes[1].checked).toBe(false);
    click(el('share-go'));
    const url = stub.chrome.tabs.create.mock.calls[0][0].url as string;
    const u = new URL(url);
    expect(u.searchParams.get('template')).toBe('feedback-batch.yml');
    const body = u.searchParams.get('report')!;
    expect(body).toContain('"hash":"aaa"');
    expect(body).not.toContain('"hash":"bbb"');
    expect(body).not.toContain('Private title');
    expect(body).not.toContain('private snippet');
  });

  it('toggles the in-page review pill', async () => {
    await boot();
    click(el('pill-toggle'));
    await flush();
    expect(patches()).toContainEqual({ showPill: false });
  });

  it('opens a prefilled report from the Contribute form', async () => {
    await boot('https://www.reddit.com/r/x?a=1&b=2');
    expect(el<HTMLInputElement>('report-target').value).toBe('https://www.reddit.com/r/x?a=1&b=2');
    el<HTMLSelectElement>('report-kind').value = 'slop-domain';
    el('report-kind').dispatchEvent(new Event('change', { bubbles: true }));
    expect(el<HTMLInputElement>('report-target').value).toBe('reddit.com');
    el<HTMLTextAreaElement>('report-note').value = 'AI reprints & spam';
    el('report').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const u = new URL(stub.chrome.tabs.create.mock.calls[0][0].url as string);
    expect(u.searchParams.get('template')).toBe('slop-domain.yml');
    expect(u.searchParams.get('title')).toBe('[Slop domain] reddit.com');
    expect(u.searchParams.get('details')).toBe('AI reprints & spam');
    expect(el('rules-version').textContent).toBe('r-42');
  });

  it('links star, sponsor and privacy via chrome.tabs.create', async () => {
    await boot();
    click(el('star'));
    click(el('sponsor'));
    const urls = stub.chrome.tabs.create.mock.calls.map((c) => c[0].url);
    expect(urls).toEqual(['https://github.com/wweverma1/bravest', 'https://github.com/sponsors/wweverma1']);
    expect(el<HTMLAnchorElement>('privacy').href).toBe('https://github.com/wweverma1/bravest/blob/main/PRIVACY.md');
  });

  it('applies the theme setting', async () => {
    await boot();
    const light = el<HTMLInputElement>('theme-light');
    light.checked = true;
    light.dispatchEvent(new Event('change', { bubbles: true }));
    expect(document.documentElement.dataset.theme).toBe('light');
    await flush();
    expect(patches()).toContainEqual({ theme: 'light' });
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
    expect(el('stat-all').querySelector('.skel')).not.toBeNull();
    expect(el('site-domain').textContent).toBe('youtube.com');
  });

  it('runs a realistic demo when chrome is absent', async () => {
    installDom('http://localhost/popup.html?url=https://example.org/');
    Reflect.deleteProperty(globalThis, 'chrome');
    vi.resetModules();
    const { mount } = await import('../../src/popup/app');
    await mount();
    await flush();
    expect(el('stat-all').textContent).toBe('12,873');
    expect(el('site-domain').textContent).toBe('example.org');
    expect(el('coverage').hidden).toBe(false);
    expect(el('review-list').querySelectorAll('.entry').length).toBeGreaterThan(0);
  });
});
