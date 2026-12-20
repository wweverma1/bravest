import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import html from '../../src/onboarding/onboarding.html?raw';
import { mount, type Controller } from '../../src/onboarding/app';
import type { Deps, LanguageModelLike } from '../../src/onboarding/bridge';
import { checkKeyForm, keyPatch, OLLAMA_INSTALL, OPENROUTER_OPTION, optionsFromStatuses, pickOptions } from '../../src/onboarding/engine';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import type { ProviderOption, Settings } from '../../src/shared/types';

const GLOBALS = ['window', 'document', 'navigator', 'location', 'localStorage', 'Event', 'KeyboardEvent', 'MouseEvent', 'HTMLElement', 'HTMLInputElement', 'Node'] as const;

const flush = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

const OLLAMA_READY: ProviderOption = { provider: 'ollama', engine: 'ollama', state: 'ready', title: 'Ollama', detail: 'Ready.', action: 'use', model: 'qwen3:1.7b' };
const NANO_DL: ProviderOption = { provider: 'nano', engine: 'nano', state: 'fixable', title: 'Chrome built-in AI', detail: 'One download.', action: 'nano-download' };

interface Harness {
  dom: JSDOM;
  doc: Document;
  ctl: Controller;
  deps: Deps;
  log: { type: string; [k: string]: unknown }[];
  settings: Settings;
  timers: Map<number, () => void>;
  runTimers(): void;
  setOptions(o: ProviderOption[]): void;
}

function setup(opts: { query?: string; options?: ProviderOption[] | null; still?: boolean; os?: Deps['os']; lm?: LanguageModelLike; grant?: boolean; nanoFails?: boolean } = {}): Harness {
  const dom = new JSDOM(html, { url: `http://localhost/onboarding.html${opts.query ?? ''}`, pretendToBeVisual: true });
  const w = dom.window as unknown as Record<string, unknown>;
  for (const k of GLOBALS) Object.defineProperty(globalThis, k, { value: w[k], configurable: true, writable: true });
  const settings: Settings = structuredClone(DEFAULT_SETTINGS);
  settings.byok = { ...settings.byok, dailyBudgetUsd: 0.5 };
  const log: Harness['log'] = [];
  let options = opts.options === undefined ? [NANO_DL, OLLAMA_INSTALL, OPENROUTER_OPTION] : opts.options;
  const timers = new Map<number, () => void>();
  let seq = 0;
  const send = vi.fn(async (m: { type: string; patch?: Partial<Settings> }) => {
    log.push(m);
    switch (m.type) {
      case 'get-settings': return structuredClone(settings);
      case 'set-settings': Object.assign(settings, m.patch); return structuredClone(settings);
      case 'engine-status': return { active: 'layer1', statuses: {} };
      case 'detect-providers': return options ? { os: 'mac', options, checkedAt: 1 } : null;
      case 'openrouter-connect': return { ok: true };
      case 'nano-download': return opts.nanoFails ? { state: 'unavailable', detail: 'no' } : { state: 'downloading', progress: 0 };
      default: return null;
    }
  });
  const deps: Deps = {
    send: send as unknown as Deps['send'],
    demo: false,
    still: opts.still ?? true,
    params: new URLSearchParams(opts.query ?? ''),
    os: opts.os ?? 'mac',
    languageModel: opts.lm,
    requestOrigins: vi.fn((origins: string[]) => { log.push({ type: 'perm', origins }); return Promise.resolve(opts.grant ?? true); }),
    copy: vi.fn(async () => true),
    open: vi.fn(),
    close: vi.fn(),
    later: (fn, _ms) => { const id = ++seq; timers.set(id, fn); return id; },
    cancel: (id) => { timers.delete(id); },
  };
  const ctl = mount(dom.window.document, deps);
  return {
    dom, doc: dom.window.document, ctl, deps, log, settings, timers,
    runTimers() { const fns = [...timers.values()]; timers.clear(); for (const f of fns) f(); },
    setOptions(o) { options = o; },
  };
}

const key = (doc: Document, k: string, target?: Element) => {
  const e = new (doc.defaultView as unknown as typeof globalThis).KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  (target ?? doc.body).dispatchEvent(e);
};
const click = (el: Element | null) => (el as HTMLElement).click();
const patches = (h: Harness) => h.log.filter((m) => m.type === 'set-settings').map((m) => m.patch as Partial<Settings>);

describe('onboarding navigation', () => {
  let h: Harness;
  beforeEach(async () => { h = setup(); await h.ctl.ready; await flush(); });
  afterEach(() => h.dom.window.close());

  it('starts on welcome with the headline focused and walks with buttons', () => {
    expect(h.ctl.step()).toBe(1);
    expect(h.doc.activeElement?.tagName).toBe('H1');
    expect(h.doc.querySelector('#back')!.hasAttribute('hidden')).toBe(true);
    click(h.doc.getElementById('show-me'));
    expect(h.ctl.step()).toBe(2);
    expect(h.doc.activeElement?.textContent).toContain('Rules catch the obvious');
    click(h.doc.getElementById('next'));
    expect(h.ctl.step()).toBe(3);
    click(h.doc.getElementById('back'));
    expect(h.ctl.step()).toBe(2);
    expect(h.doc.getElementById('announce')!.textContent).toBe('Step 2 of 5: Rules catch the obvious');
  });

  it('supports arrow keys and Enter but ignores Enter on buttons and keys in inputs', () => {
    key(h.doc, 'ArrowRight');
    expect(h.ctl.step()).toBe(2);
    key(h.doc, 'ArrowLeft');
    expect(h.ctl.step()).toBe(1);
    key(h.doc, 'Enter');
    expect(h.ctl.step()).toBe(2);
    key(h.doc, 'Enter', h.doc.getElementById('back')!);
    expect(h.ctl.step()).toBe(2);
    h.ctl.go(3);
    click(h.doc.getElementById('more'));
    click(h.doc.getElementById('key-link'));
    const input = h.doc.getElementById('key-baseUrl')!;
    key(h.doc, 'ArrowRight', input);
    key(h.doc, 'Enter', input);
    expect(h.ctl.step()).toBe(3);
  });

  it('Skip and Escape mark onboarding done and land on the final screen', async () => {
    click(h.doc.getElementById('skip'));
    await flush();
    expect(patches(h)).toContainEqual({ onboardingDone: true });
    expect(h.ctl.step()).toBe(5);
    const h2 = setup();
    key(h2.doc, 'Escape');
    await flush();
    expect(patches(h2)).toContainEqual({ onboardingDone: true });
    expect(h2.ctl.step()).toBe(5);
  });

  it('Start browsing saves onboardingDone then closes the tab, with a fallback message', async () => {
    h.ctl.go(5);
    expect(h.doc.getElementById('next-label')!.textContent).toBe('Start browsing');
    expect(h.doc.querySelector('.ob-pin')).not.toBeNull();
    click(h.doc.getElementById('next'));
    await flush();
    expect(patches(h)).toContainEqual({ onboardingDone: true });
    expect(h.deps.close).toHaveBeenCalled();
    h.runTimers();
    expect(h.doc.getElementById('done-sub')!.textContent).toBe('All set. You can close this tab.');
  });

  it('leaving the AI step with rules only selected saves the rules-only engine', async () => {
    h.ctl.go(3);
    expect(h.doc.getElementById('rules-only')!.getAttribute('aria-pressed')).toBe('true');
    h.ctl.next();
    await flush();
    expect(patches(h)).toContainEqual({ engine: 'layer1' });
  });

  it('never shows jargon on any screen', () => {
    for (let s = 1; s <= 5; s++) {
      h.ctl.go(s);
      const text = h.doc.body.textContent ?? '';
      expect(text).not.toMatch(/layer\s*\d|heuristic|byok/i);
    }
  });

  it('applies and saves the theme from the look picker', async () => {
    h.ctl.go(4);
    click(h.doc.querySelector('[data-theme-pick="spartan"]'));
    await flush();
    expect(h.doc.documentElement.dataset.theme).toBe('spartan');
    expect(h.doc.querySelector('[data-theme-pick="spartan"]')!.getAttribute('aria-checked')).toBe('true');
    expect(patches(h)).toContainEqual({ theme: 'spartan' });
  });

  it('lets the user try Show and Not slop on the demo card', () => {
    h.ctl.go(4);
    const card = h.doc.querySelector('[data-screen="you"] [data-id="daily"]')!;
    expect(card.classList.contains('folded')).toBe(true);
    expect(h.doc.querySelector('.ob-folded #demo-not-slop')).toBeNull();
    expect(h.doc.getElementById('demo-not-slop')!.closest('[inert]')).not.toBeNull();
    click(h.doc.getElementById('demo-show'));
    expect(card.classList.contains('peek')).toBe(true);
    expect(h.doc.getElementById('demo-not-slop')!.closest('[inert]')).toBeNull();
    expect(h.doc.activeElement?.id).toBe('demo-not-slop');
    expect(card.textContent).toContain('You can only say Not slop after you’ve seen it.');
    click(h.doc.getElementById('demo-hide'));
    expect(card.classList.contains('peek')).toBe(false);
    expect(card.classList.contains('folded')).toBe(true);
    click(h.doc.getElementById('demo-show'));
    click(h.doc.getElementById('demo-not-slop'));
    expect(card.classList.contains('folded')).toBe(false);
    expect(card.classList.contains('kept')).toBe(true);
    expect(h.log.some((m) => m.type === 'feedback' || m.type === 'decide')).toBe(false);
  });
});

describe('engine choice ordering', () => {
  it('keeps the background order when detect-providers answers', () => {
    const opts = [OLLAMA_READY, OPENROUTER_OPTION];
    expect(pickOptions({ os: 'mac', options: opts, checkedAt: 1 }, null)).toEqual(opts);
  });

  it('falls back to engine status: a downloadable Chrome AI comes first', () => {
    const list = optionsFromStatuses({ nano: { state: 'unavailable', detail: 'downloadable: Gemini Nano can be downloaded' }, ollama: { state: 'ready', model: 'm' } });
    expect(list.map((o) => [o.provider, o.action])).toEqual([['nano', 'nano-download'], ['ollama', 'use'], ['openrouter', 'openrouter-connect']]);
  });

  it('falls back to a ready local AI, then install, then cloud', () => {
    expect(optionsFromStatuses({ nano: { state: 'unavailable', detail: 'not supported' }, llamacpp: { state: 'ready' } })[0]).toMatchObject({ provider: 'llamacpp', state: 'ready' });
    expect(optionsFromStatuses({}).map((o) => o.provider)).toEqual(['ollama', 'openrouter']);
    expect(optionsFromStatuses({})[0].state).toBe('install');
    expect(optionsFromStatuses({ nano: { state: 'ready' }, ollama: { state: 'ready' } })[0].provider).toBe('nano');
  });

  it('uses engine-status when detect-providers is unavailable', async () => {
    const h = setup({ options: null });
    await h.ctl.ready;
    expect(h.ctl.provider()?.provider).toBe('ollama');
    expect(h.ctl.provider()?.state).toBe('install');
    h.dom.window.close();
  });
});

describe('AI step actions', () => {
  it('shows the best option as one card and the rest under Other options', async () => {
    const h = setup({ options: [OLLAMA_READY, OLLAMA_INSTALL, OPENROUTER_OPTION] });
    await h.ctl.ready;
    h.ctl.go(3);
    expect(h.doc.querySelectorAll('.ob-choice-slot .ob-option')).toHaveLength(1);
    expect(h.doc.getElementById('ai-card')!.textContent).toContain('Use it');
    expect(h.doc.getElementById('others')!.hidden).toBe(true);
    click(h.doc.getElementById('more'));
    const rows = [...h.doc.querySelectorAll('#others .ob-other')].map((b) => b.textContent);
    expect(rows.at(-1)).toContain('I have a key');
    expect(rows.some((r) => r?.includes('Sign in with OpenRouter'))).toBe(true);
    key(h.doc, 'Escape', h.doc.querySelector('#others .ob-other')!);
    expect(h.doc.getElementById('others')!.hidden).toBe(true);
    expect(h.ctl.step()).toBe(3);
    click(h.doc.getElementById('more'));
    click(h.doc.querySelector('#others [data-provider="openrouter"]'));
    expect(h.doc.getElementById('ai-card')!.textContent).toContain('Sign in with OpenRouter');
    h.dom.window.close();
  });

  it('Use it sets the engine for a ready local AI', async () => {
    const h = setup({ options: [OLLAMA_READY, OPENROUTER_OPTION] });
    await h.ctl.ready;
    h.ctl.go(3);
    click(h.doc.getElementById('ai-card'));
    await flush();
    expect(patches(h).at(-1)).toMatchObject({ engine: 'ollama', ollama: { model: 'qwen3:1.7b' } });
    expect(h.ctl.choice()).toBe('local');
    expect(h.doc.getElementById('ai-card')!.getAttribute('aria-pressed')).toBe('true');
    h.dom.window.close();
  });

  it('Chrome AI download calls LanguageModel.create inside the click, before any await', async () => {
    const order: string[] = [];
    const lm: LanguageModelLike = { create: vi.fn(() => { order.push('create'); return new Promise<{ destroy?: () => void }>(() => undefined); }) };
    const h = setup({ lm });
    await h.ctl.ready;
    h.ctl.go(3);
    const before = h.log.length;
    click(h.doc.getElementById('ai-card'));
    expect(lm.create).toHaveBeenCalledTimes(1);
    await flush();
    expect(h.log.slice(before).map((m) => m.type)).toContain('nano-download');
    expect(patches(h)).toContainEqual({ engine: 'nano' });
    h.dom.window.close();
  });

  it('OpenRouter asks for permission in the click, then connects and mentions the safe limit', async () => {
    const h = setup({ options: [OPENROUTER_OPTION] });
    await h.ctl.ready;
    h.ctl.go(3);
    click(h.doc.getElementById('ai-card'));
    expect(h.deps.requestOrigins).toHaveBeenCalledWith(['https://openrouter.ai/*']);
    await flush();
    const types = h.log.map((m) => m.type);
    expect(types.indexOf('perm')).toBeLessThan(types.indexOf('openrouter-connect'));
    expect(h.ctl.choice()).toBe('openrouter');
    expect(h.doc.querySelector('.ob-status')!.textContent).toContain('$0.50 a day');
    h.dom.window.close();
  });

  it('Mac setup copies the one-line command, polls, and connects by itself', async () => {
    const h = setup({ options: [OLLAMA_INSTALL, OPENROUTER_OPTION], os: 'mac' });
    await h.ctl.ready;
    h.ctl.go(3);
    expect(h.doc.getElementById('ai-card')!.textContent).toContain('Free AI on your Mac');
    expect(h.doc.querySelectorAll('.ob-steps li')).toHaveLength(3);
    click(h.doc.getElementById('copy-cmd'));
    expect(h.deps.copy).toHaveBeenCalledWith('curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-mac.sh | bash');
    h.runTimers();
    await flush();
    expect(h.ctl.choice()).toBe('rules');
    h.setOptions([OLLAMA_READY, OPENROUTER_OPTION]);
    h.runTimers();
    await flush();
    expect(h.ctl.choice()).toBe('local');
    expect(patches(h).at(-1)).toMatchObject({ engine: 'ollama' });
    expect(h.doc.getElementById('ai-card')!.classList.contains('connected')).toBe(true);
    h.dom.window.close();
  });

  it('Windows setup offers the download and a fix card shows the command', async () => {
    const h = setup({ options: [OLLAMA_INSTALL, OPENROUTER_OPTION], os: 'windows' });
    await h.ctl.ready;
    h.ctl.go(3);
    expect(h.doc.getElementById('open-url')!.getAttribute('href')).toBe('https://github.com/wweverma1/bravest/releases/latest/download/Bravest-LocalAI-Setup.bat');
    expect(h.doc.getElementById('open-url')!.textContent).toBe('Download setup');
    expect([...h.doc.querySelectorAll('.ob-steps li > span:last-child')].map((l) => l.textContent)).toEqual(['Download', 'Double-click', 'Done']);
    h.dom.window.close();
    const fix: ProviderOption = { provider: 'ollama', engine: 'ollama', state: 'fixable', title: 'Ollama', detail: 'blocked', fix: 'Run this once.', action: 'copy-command', command: 'launchctl setenv OLLAMA_ORIGINS x' };
    const h2 = setup({ options: [fix, OPENROUTER_OPTION] });
    await h2.ctl.ready;
    h2.ctl.go(3);
    expect(h2.doc.getElementById('ai-card')!.textContent).toContain('Almost there');
    expect(h2.doc.querySelector('.ob-cmd code')!.textContent).toBe('launchctl setenv OLLAMA_ORIGINS x');
    expect(h2.timers.size).toBeGreaterThan(0);
    h2.dom.window.close();
  });

  it('keeps a started setup alive when the user moves on before it finishes', async () => {
    const h = setup({ options: [OLLAMA_INSTALL, OPENROUTER_OPTION], os: 'mac' });
    await h.ctl.ready;
    h.ctl.go(3);
    click(h.doc.getElementById('copy-cmd'));
    h.ctl.next();
    await flush();
    expect(patches(h).at(-1)).toEqual({ engine: 'ollama' });
    expect(patches(h).some((p) => p.engine === 'layer1')).toBe(false);
    h.dom.window.close();
  });

  it('reverts to rules when Chrome cannot download its AI', async () => {
    const lm: LanguageModelLike = { create: vi.fn(() => Promise.reject(new Error('no'))) };
    const h = setup({ lm, nanoFails: true });
    await h.ctl.ready;
    h.ctl.go(3);
    click(h.doc.getElementById('ai-card'));
    await flush();
    expect(h.ctl.choice()).toBe('rules');
    expect(h.doc.querySelector('.ob-status')!.textContent).toContain('Rules still work');
    h.dom.window.close();
  });

  it('Escape closes the key form instead of skipping', async () => {
    const h = setup({ query: '?form=1' });
    await h.ctl.ready;
    h.ctl.go(3);
    key(h.doc, 'Escape', h.doc.getElementById('key-cancel')!);
    expect(h.doc.getElementById('key-form')).toBeNull();
    expect(h.ctl.step()).toBe(3);
    h.dom.window.close();
  });

  it('stops polling when leaving the AI step', async () => {
    const h = setup({ options: [OLLAMA_INSTALL, OPENROUTER_OPTION] });
    await h.ctl.ready;
    h.ctl.go(3);
    expect(h.timers.size).toBe(1);
    h.ctl.go(4);
    expect(h.timers.size).toBe(0);
    h.dom.window.close();
  });
});

describe('own key form', () => {
  it('validates the three fields', () => {
    expect(checkKeyForm({ baseUrl: 'nope', apiKey: 'k', model: 'm' })).toMatchObject({ ok: false, field: 'baseUrl' });
    expect(checkKeyForm({ baseUrl: 'http://api.example.com/v1', apiKey: 'k', model: 'm' })).toMatchObject({ ok: false, field: 'baseUrl' });
    expect(checkKeyForm({ baseUrl: 'https://api.groq.com/openai/v1', apiKey: '', model: 'm' })).toMatchObject({ ok: false, field: 'apiKey' });
    expect(checkKeyForm({ baseUrl: 'https://api.groq.com/openai/v1', apiKey: 'a b', model: 'm' })).toMatchObject({ ok: false, field: 'apiKey' });
    expect(checkKeyForm({ baseUrl: 'https://api.groq.com/openai/v1', apiKey: 'k', model: ' ' })).toMatchObject({ ok: false, field: 'model' });
    expect(checkKeyForm({ baseUrl: 'http://localhost:1234/v1/', apiKey: '', model: 'm' })).toEqual({ ok: true, origin: 'http://localhost:1234/*', value: { baseUrl: 'http://localhost:1234/v1', apiKey: '', model: 'm' } });
    expect(keyPatch({ ...DEFAULT_SETTINGS.byok, dailyBudgetUsd: 2 }, { baseUrl: 'b', apiKey: 'k', model: 'm' })).toEqual({ engine: 'byok', byok: { ...DEFAULT_SETTINGS.byok, dailyBudgetUsd: 2, baseUrl: 'b', apiKey: 'k', model: 'm' } });
  });

  it('shows errors inline and saves a merged key after permission', async () => {
    const h = setup({ query: '?form=1' });
    await h.ctl.ready;
    h.ctl.go(3);
    const form = h.doc.getElementById('key-form') as HTMLFormElement;
    form.requestSubmit();
    expect(h.doc.getElementById('key-baseUrl')!.getAttribute('aria-invalid')).toBe('true');
    expect(h.doc.getElementById('key-msg')!.textContent).not.toBe('');
    expect(h.deps.requestOrigins).not.toHaveBeenCalled();
    click(h.doc.querySelector('.ob-chip'));
    (h.doc.getElementById('key-apiKey') as HTMLInputElement).value = 'sk-test';
    form.requestSubmit();
    expect(h.deps.requestOrigins).toHaveBeenCalledWith(['https://openrouter.ai/*']);
    await flush();
    const last = patches(h).at(-1)!;
    expect(last.engine).toBe('byok');
    expect(last.byok).toMatchObject({ baseUrl: 'https://openrouter.ai/api/v1', apiKey: 'sk-test', dailyBudgetUsd: 0.5 });
    expect(h.ctl.choice()).toBe('byok');
    h.dom.window.close();
  });

  it('does not save when permission is declined', async () => {
    const h = setup({ query: '?form=1', grant: false });
    await h.ctl.ready;
    h.ctl.go(3);
    (h.doc.getElementById('key-baseUrl') as HTMLInputElement).value = 'https://api.groq.com/openai/v1';
    (h.doc.getElementById('key-apiKey') as HTMLInputElement).value = 'gsk';
    (h.doc.getElementById('key-model') as HTMLInputElement).value = 'llama';
    (h.doc.getElementById('key-form') as HTMLFormElement).requestSubmit();
    await flush();
    expect(patches(h).some((p) => p.engine === 'byok')).toBe(false);
    expect(h.doc.getElementById('key-msg')!.textContent).toContain('OK');
    h.dom.window.close();
  });
});

describe('motion', () => {
  it('reduced motion swaps screens instantly and shows final story states', async () => {
    const h = setup({ still: true });
    expect(h.doc.documentElement.classList.contains('still')).toBe(true);
    h.ctl.go(2);
    expect(h.doc.querySelectorAll('#stage > .screen')).toHaveLength(1);
    expect(h.doc.querySelectorAll('[data-screen="rules"] .ob-post.folded')).toHaveLength(2);
    expect(h.timers.size).toBe(0);
    h.dom.window.close();
  });

  it('full motion animates the change and removes the old screen afterwards', () => {
    const h = setup({ still: false });
    expect(h.doc.documentElement.classList.contains('still')).toBe(false);
    h.ctl.go(2);
    expect(h.doc.querySelectorAll('#stage > .screen')).toHaveLength(2);
    expect(h.doc.querySelector('[data-screen="rules"]')!.classList.contains('enter-fwd')).toBe(true);
    expect(h.doc.querySelectorAll('[data-screen="rules"] .ob-post.folded')).toHaveLength(0);
    h.runTimers();
    h.runTimers();
    expect(h.doc.querySelectorAll('#stage > .screen')).toHaveLength(1);
    expect(h.doc.querySelectorAll('[data-screen="rules"] .ob-post.folded')).toHaveLength(2);
    h.dom.window.close();
  });
});
