import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImpactReport, ProviderOption } from '../../src/shared/types';
import { CUSTOM_PROMPT_MAX_CHARS } from '../../src/shared/types';
import { click, makeChrome, patches, sent, type Handler, type Stub } from '../popup/chrome-stub';
import { DASHBOARD_HTML, flush, installDom } from '../popup/dom-env';

const IMPACT: ImpactReport = {
  days: [{ day: '2026-12-20', total: 7, byPlatform: { youtube: 4, reddit: 3 }, byReason: { 'template-opener': 7 }, byLayer: { 1: 7, 2: 0 } }],
  totals: { allTime: 1234, today: 7, byPlatform: { reddit: 120, youtube: 800, linkedin: 300, x: 10, twitter: 5, medium: 2, google: 1 }, byReason: { 'template-opener': 900 } },
  reviewed: { confirmed: 8, rejected: 2, unreviewed: 100 },
  audit: { sampled: 10, correct: 9 },
  spend: { todayUsd: 0.0123, monthUsd: 0.28, allTimeUsd: 0.9, inputTokens: 1000, outputTokens: 100, estimated: true, cloudCalls: 40, keptLocal: 1194, budgetHitToday: false },
  timeSavedSeconds: 5400,
  milestones: [{ at: 100, reachedAt: 1 }, { at: 1000, reachedAt: 2 }, { at: 10000 }],
};

const AUDIT = Array.from({ length: 5 }, (_, i) => ({
  hash: `h${i}`, domain: 'linkedin.com', kind: 'post', snippet: `<b>snippet ${i}</b>`, ts: i,
  verdict: { isSlop: true, confidence: 0.9, reasonCode: 'template-opener', shortLabel: 'x', layer: 1 },
}));

const opt = (o: Partial<ProviderOption>): ProviderOption => ({ provider: 'ollama', engine: 'ollama', state: 'ready', title: 'Ollama is ready', detail: 'Running on this computer.', action: 'use', ...o });
const OLLAMA = opt({ url: 'http://localhost:11434' });
const NANO = opt({ provider: 'nano', engine: 'nano', title: "Chrome's built-in AI is ready" });
const OPENROUTER = opt({ provider: 'openrouter', engine: 'byok', title: 'Sign in with OpenRouter', action: 'openrouter-connect' });
const LMSTUDIO = opt({ provider: 'lmstudio', engine: 'lmstudio', state: 'fixable', title: 'LM Studio is almost ready', fix: 'In LM Studio: Developer → Settings → Enable CORS', action: 'retry' });
const INSTALL = opt({ state: 'install', title: 'Get a free AI for this computer', action: 'copy-command', command: 'curl -fsSL https://x/setup-mac.sh | bash' });
const report = (...options: ProviderOption[]) => () => ({ os: 'mac', options, checkedAt: 1 });

let stub: Stub;

async function boot(extra: Record<string, Handler> = {}): Promise<void> {
  installDom('http://localhost/dashboard.html', DASHBOARD_HTML);
  try { localStorage.clear(); } catch { void 0; }
  stub = makeChrome('https://www.youtube.com/', {
    'get-impact': () => structuredClone(IMPACT),
    'audit-sample': () => ({ items: structuredClone(AUDIT) }),
    'audit-answer': () => ({ ok: true }),
    'engine-models': () => ['qwen3:1.7b'],
    'detect-providers': report(OLLAMA, OPENROUTER),
    ...extra,
  });
  Object.defineProperty(globalThis, 'chrome', { value: stub.chrome, configurable: true, writable: true });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(async () => undefined) }, configurable: true });
  vi.resetModules();
  const { mount } = await import('../../src/dashboard/app');
  await mount();
  await flush(10);
}

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const pick = (name: string, value: string) => {
  const r = document.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`)!;
  r.checked = true;
  r.dispatchEvent(new Event('change', { bubbles: true }));
};

describe('settings page', () => {
  beforeEach(() => { vi.useRealTimers(); });
  afterEach(() => { Reflect.deleteProperty(globalThis, 'chrome'); });

  it('renders the impact hero with formatted totals and labelled estimates', async () => {
    await boot();
    expect(el('imp-total').textContent).toBe('1,234');
    const facts = el('imp-facts').textContent!;
    expect(facts).toContain('7today');
    expect(facts).toContain('≈ 1.5 hours');
    expect(facts).toContain('(a guess)');
  });

  it('sorts platforms, merges aliases and folds the tail', async () => {
    await boot();
    const rows = [...el('plat-bars').querySelectorAll('.bar-row')].map((r) => [r.querySelector('.bar-label')!.textContent, r.querySelector('.bar-n')!.textContent]);
    expect(rows).toEqual([['YouTube', '800'], ['LinkedIn', '300'], ['Reddit', '120'], ['X', '15'], ['Everything else', '3']]);
    expect(el('plat-say').textContent).toBe('Most came from YouTube.');
  });

  it('never shows accuracy without its n, and hides it below 5 audits', async () => {
    await boot();
    expect(el('acc-say').textContent).toBe('Bravest was right 9 out of 10 times you checked (90%).');
    expect(el('acc-note').textContent).toContain('self-reported');
    await boot({ 'get-impact': () => ({ ...structuredClone(IMPACT), audit: { sampled: 3, correct: 3 } }) });
    expect(el('acc-say').textContent).not.toMatch(/%/);
    expect(el('acc-meter').hidden).toBe(true);
  });

  it('shows cloud spend as an estimate only when a key is used, and the daily limit', async () => {
    await boot();
    expect(el('spend-card').hidden).toBe(false);
    expect(el('spend-say').textContent).toBe('Your own key cost about $0.28 this month.');
    expect(el('spend-note').textContent).toContain('estimates');
    await boot({ 'get-impact': () => ({ ...structuredClone(IMPACT), spend: { ...IMPACT.spend, budgetHitToday: true } }) });
    expect(el('spend-note').textContent).toContain('Daily limit reached, using rules until tomorrow');
    await boot({ 'get-impact': () => ({ ...structuredClone(IMPACT), spend: { ...IMPACT.spend, cloudCalls: 0, allTimeUsd: 0, todayUsd: 0, monthUsd: 0 } }) });
    expect(el('spend-card').hidden).toBe(true);
  });

  it('runs the audit flow one item at a time and celebrates at the end', async () => {
    await boot();
    click(el('audit-start'));
    await flush();
    expect(sent(stub)).toContainEqual({ type: 'audit-sample', n: 5 });
    expect(el('audit').hidden).toBe(false);
    expect(el('audit-step').textContent).toBe('1 of 5');
    expect(el('audit-snippet').textContent).toBe('<b>snippet 0</b>');
    expect(el('audit-snippet').querySelector('b')).toBeNull();
    for (const b of ['audit-yes', 'audit-no', 'audit-yes', 'audit-yes', 'audit-yes']) click(el(b));
    await flush();
    expect(sent(stub).filter((m) => m.type === 'audit-answer')).toEqual([
      { type: 'audit-answer', hash: 'h0', correct: true },
      { type: 'audit-answer', hash: 'h1', correct: false },
      { type: 'audit-answer', hash: 'h2', correct: true },
      { type: 'audit-answer', hash: 'h3', correct: true },
      { type: 'audit-answer', hash: 'h4', correct: true },
    ]);
    expect(el('audit-done').hidden).toBe(false);
    expect(el('done-say').textContent).toContain('right 4 of 5');
    expect(el('done-say').textContent).toContain("You've trained Bravest");
    expect(el('acc-say').textContent).toContain('13 out of 15');
  });

  it('marks reached badges and dims locked ones', async () => {
    await boot();
    const medals = [...el('medals').querySelectorAll('.medal')];
    expect(medals.map((m) => m.classList.contains('got'))).toEqual([true, true, false]);
    expect(medals[2].textContent).toContain('8,766 to go');
    expect(medals.filter((m) => m.classList.contains('celebrate'))).toHaveLength(2);
    expect(medals[0].querySelector('img')!.getAttribute('src')).toBe('assets/illustrations/medal-100.svg');
  });

  it('switches theme from the picture cards and swaps illustrations', async () => {
    await boot();
    expect(document.documentElement.dataset.theme).toBe('vellum');
    pick('theme', 'spartan');
    expect(document.documentElement.dataset.theme).toBe('spartan');
    expect(el('medals').querySelector('img')!.getAttribute('src')).toBe('assets/illustrations/medal-100-spartan.svg');
    await flush();
    expect(patches(stub)).toContainEqual({ theme: 'spartan' });
  });

  it('saves mode, pickiness and cover style with safe defaults preselected', async () => {
    await boot();
    expect(document.querySelector<HTMLInputElement>('input[name="mode"][value="collapse"]')!.checked).toBe(true);
    expect(document.querySelector<HTMLInputElement>('input[name="pick"][value="balanced"]')!.checked).toBe(true);
    expect(document.querySelector<HTMLInputElement>('input[name="cover"][value="mix"]')!.checked).toBe(true);
    pick('mode', 'dim');
    pick('pick', 'strict');
    pick('cover', 'stack');
    await flush();
    expect(patches(stub)).toEqual(expect.arrayContaining([{ mode: 'dim' }, { sensitivity: 'strict' }, { placeholderStyle: 'stack' }]));
  });

  it('renders options[0] as the one big card and applies it in one click', async () => {
    await boot();
    expect(el('ai-title').textContent).toBe('Ollama is ready');
    expect(el('ai-go').textContent).toBe('Use it');
    expect(el('other-list').textContent).toContain('Sign in with OpenRouter');
    click(el('ai-go'));
    await flush();
    expect(patches(stub)).toContainEqual({ engine: 'ollama' });
  });

  it('respects the background order and shows plain fix text when close', async () => {
    await boot({ 'detect-providers': report(NANO, OLLAMA) });
    expect(el('ai-title').textContent).toBe("Chrome's built-in AI is ready");
    await boot({ 'detect-providers': report(LMSTUDIO, INSTALL) });
    expect(el('ai-fix').hidden).toBe(false);
    expect(el('ai-fix').textContent).toBe('In LM Studio: Developer → Settings → Enable CORS');
    expect(el('ai-go').textContent).toBe('Check again');
  });

  it('signs in with OpenRouter after requesting access inside the click', async () => {
    await boot({ 'detect-providers': report(OPENROUTER), 'openrouter-connect': () => ({ ok: true, model: 'x' }) });
    expect(el('ai-go').textContent).toBe('Sign in with OpenRouter');
    stub.log.length = 0;
    click(el('ai-go'));
    expect(stub.log[0]).toBe('perm:https://openrouter.ai/*');
    await flush();
    expect(sent(stub).some((m) => m.type === 'openrouter-connect')).toBe(true);
  });

  it('copies the install command, polls every 3s and switches on by itself', async () => {
    vi.useFakeTimers({ toFake: ['setInterval'] });
    let n = 0;
    await boot({ 'detect-providers': () => ({ os: 'mac', checkedAt: 1, options: ++n > 1 ? [OLLAMA] : [INSTALL] }) });
    expect(el('install').hidden).toBe(false);
    expect(el('setup-cmd').textContent).toBe(INSTALL.command);
    click(el('ai-go'));
    await flush();
    expect(el('install-watch').hidden).toBe(false);
    vi.advanceTimersByTime(3000);
    await flush(12);
    expect(patches(stub)).toContainEqual({ engine: 'ollama' });
    vi.useRealTimers();
  });

  it('saves your own key with prices and a daily limit, asking for access first', async () => {
    await boot();
    el<HTMLInputElement>('byok-base').value = 'https://api.groq.com/openai/v1/';
    el<HTMLInputElement>('byok-key').value = 'gsk_secret';
    el<HTMLInputElement>('byok-model').value = 'llama-3.1-8b-instant';
    el<HTMLInputElement>('byok-in-price').value = '0.05';
    el<HTMLInputElement>('byok-out-price').value = '$0.08';
    el<HTMLInputElement>('byok-budget').value = '0.5';
    stub.log.length = 0;
    click(el('byok-save'));
    expect(stub.log[0]).toBe('perm:https://api.groq.com/*');
    await flush();
    expect(patches(stub)).toContainEqual({
      byok: { baseUrl: 'https://api.groq.com/openai/v1', apiKey: 'gsk_secret', model: 'llama-3.1-8b-instant', inputPricePerMTok: 0.05, outputPricePerMTok: 0.08, dailyBudgetUsd: 0.5 },
      engine: 'byok',
    });
  });

  it('rejects a bad daily limit without prompting', async () => {
    await boot();
    el<HTMLInputElement>('byok-base').value = 'https://api.groq.com/openai/v1';
    el<HTMLInputElement>('byok-model').value = 'm';
    el<HTMLInputElement>('byok-budget').value = '-3';
    click(el('byok-save'));
    expect(stub.chrome.permissions.request).not.toHaveBeenCalled();
    expect(el('byok-msg').textContent).toContain('Daily limit');
  });

  it('counts custom instructions, caps them and tests on a sample', async () => {
    await boot({ 'test-prompt': () => ({ verdict: { isSlop: false, confidence: 0.8, reasonCode: 'clean', shortLabel: 'Kept', layer: 2 }, engine: 'ollama' }) });
    const ta = el<HTMLTextAreaElement>('prompt');
    expect(ta.maxLength).toBe(CUSTOM_PROMPT_MAX_CHARS);
    const chip = [...document.querySelectorAll<HTMLButtonElement>('#prompt-chips button')].find((b) => b.textContent?.includes('crypto'))!;
    click(chip);
    expect(ta.value).toBe("I like crypto news, don't hide it.");
    expect(el('prompt-count').textContent).toBe(`${ta.value.length} / ${CUSTOM_PROMPT_MAX_CHARS}`);
    ta.value = 'x'.repeat(CUSTOM_PROMPT_MAX_CHARS);
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    expect(el('prompt-count').dataset.tone).toBe('full');
    ta.value = 'crypto ok';
    click(el('prompt-test'));
    await flush();
    const call = sent(stub).find((m) => m.type === 'test-prompt')!;
    expect(call.customPrompt).toBe('crypto ok');
    expect(typeof call.sample).toBe('string');
    expect(el('prompt-out').textContent).toContain('would keep');
    click(el('prompt-save'));
    await flush();
    expect(patches(stub)).toContainEqual({ customPrompt: 'crypto ok' });
    click(el('prompt-reset'));
    await flush();
    expect(patches(stub).at(-1)).toEqual({ customPrompt: '' });
  });

  it('keeps primary copy free of jargon', async () => {
    await boot();
    const visible = [...document.querySelectorAll('.masthead, .snav, #impact, #strict, #look, #ai > h2, #ai > .lead, #ai-main')].map((n) => n.textContent ?? '').join(' ').toLowerCase();
    for (const w of ['engine', 'model', 'api', 'sensitivity', 'heuristic', 'token', 'byok']) expect(visible).not.toContain(w);
  });

  it('shows a realistic demo when chrome is absent', async () => {
    installDom('http://localhost/dashboard.html', DASHBOARD_HTML);
    Reflect.deleteProperty(globalThis, 'chrome');
    vi.resetModules();
    const { mount } = await import('../../src/dashboard/app');
    await mount();
    await flush();
    expect(el('imp-total').textContent).toBe('12,873');
    expect(el('plat-bars').children.length).toBeGreaterThan(3);
  });
});

describe('provider adapter', () => {
  it('keeps only well-formed options in background order', async () => {
    const { adaptReport, isOneClick, actionLabel } = await import('../../src/ui/providers');
    const r = adaptReport({ os: 'mac', checkedAt: 1, options: [INSTALL, { nonsense: true }, OPENROUTER] });
    expect(r.os).toBe('mac');
    expect(r.options).toEqual([INSTALL, OPENROUTER]);
    expect(isOneClick(INSTALL)).toBe(false);
    expect(isOneClick(OPENROUTER)).toBe(true);
    expect(isOneClick(NANO)).toBe(true);
    expect(actionLabel(INSTALL)).toBe('Copy command');
    expect(adaptReport(undefined).options).toEqual([]);
  });
});
