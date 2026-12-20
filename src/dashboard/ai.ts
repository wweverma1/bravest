import type { Settings } from '../shared/types';
import { CUSTOM_PROMPT_MAX_CHARS } from '../shared/types';
import { originPattern } from '../popup/coverage';
import { $, h, isEditing, setText } from '../popup/dom';
import { pct } from '../popup/format';
import { detectOS, setupFor, type OS } from '../popup/os';
import { call, callRaw, copyText, openUrl, requestOrigins } from '../popup/platform';
import { loadEngine, patchSettings, state, subscribe } from '../popup/state';
import { helmet } from '../ui/helmet';
import { actionLabel, adaptReport, applyProvider, isUsing, needsPermission, SHORT_NAME, type ProviderOption } from '../ui/providers';
import { aiPic } from './choices';
import { illus } from './illus';
import { toast } from './toast';

export const BYOK_PRESETS: { name: string; baseUrl: string; model: string }[] = [
  { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.1-8b-instruct' },
  { name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.1-8b-instant' },
  { name: 'DeepInfra', baseUrl: 'https://api.deepinfra.com/v1/openai', model: 'meta-llama/Meta-Llama-3.1-8B-Instruct' },
  { name: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash-lite' },
  { name: 'LM Studio', baseUrl: 'http://localhost:1234/v1', model: 'local-model' },
];

export const PROMPT_EXAMPLES = ["I like crypto news, don't hide it", 'Be stricter on LinkedIn', 'Never hide small creators'];

const DECLARED = ['http://localhost:11434', 'http://127.0.0.1:11434', 'http://localhost:8080', 'http://127.0.0.1:8080'];
let os: OS = detectOS();

export function parseMoney(raw: string | number | undefined): number | null {
  if (raw == null || raw === '') return 0;
  const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n >= 0 && n < 1e6 ? Math.round(n * 10000) / 10000 : null;
}

export interface ByokForm { baseUrl: string; apiKey: string; model: string; inputPrice?: string; outputPrice?: string; budget?: string }

function say(el: HTMLElement, text: string, bad = false): void {
  if (bad) el.dataset.tone = 'bad'; else delete el.dataset.tone;
  setText(el, text);
}

export function saveByok(form: ByokForm, out: HTMLElement): Promise<void> | null {
  const origin = originPattern(form.baseUrl);
  if (!origin) { say(out, 'Enter a valid address, like https://openrouter.ai/api/v1', true); return null; }
  if (!form.model.trim()) { say(out, 'Enter which AI to use.', true); return null; }
  const inP = parseMoney(form.inputPrice);
  const outP = parseMoney(form.outputPrice);
  const budget = parseMoney(form.budget);
  if (inP == null || outP == null) { say(out, 'Prices must be numbers, like 0.05', true); return null; }
  if (budget == null) { say(out, 'Daily limit must be a number, like 0.50', true); return null; }
  const granted = requestOrigins([origin]);
  const byok: Settings['byok'] = { baseUrl: form.baseUrl.trim().replace(/\/+$/, ''), apiKey: form.apiKey.trim(), model: form.model.trim(), inputPricePerMTok: inP, outputPricePerMTok: outP, dailyBudgetUsd: budget };
  const saved = patchSettings({ byok, engine: 'byok' });
  return Promise.all([granted, saved]).then(([ok]) => {
    say(out, ok ? 'Saved. Your key is now in use.' : 'Saved, but access was declined. It will not work until you allow it.', !ok);
    void loadEngine();
  });
}

function input(id: string, ph: string, type = 'text', extra: Record<string, string> = {}): HTMLInputElement {
  return h('input', { class: 'input mono', id, type, placeholder: ph, autocomplete: 'off', spellcheck: 'false', ...extra });
}
const fieldEl = (label: string, el: HTMLElement) => h('label', { class: 'fld', for: el.id }, h('span', { class: 'lbl', text: label }), el);

function byokBlock(): HTMLElement {
  const base = input('byok-base', 'https://openrouter.ai/api/v1', 'url');
  const key = input('byok-key', 'sk-…', 'password');
  const model = input('byok-model', 'model name');
  const inP = input('byok-in-price', '0.05', 'text', { inputmode: 'decimal' });
  const outP = input('byok-out-price', '0.08', 'text', { inputmode: 'decimal' });
  const budget = input('byok-budget', '0.50', 'text', { inputmode: 'decimal' });
  const out = h('p', { class: 'fine msg', id: 'byok-msg', role: 'status' });
  const reveal = h('button', {
    type: 'button', class: 'btn ghost sm reveal', 'aria-pressed': 'false', 'aria-label': 'Show key',
    onclick: () => {
      const show = key.type === 'password';
      key.type = show ? 'text' : 'password';
      reveal.setAttribute('aria-pressed', String(show));
      setText(reveal, show ? 'Hide' : 'Show');
    },
  }, 'Show');
  const presets = h('div', { class: 'chipset presets', role: 'group', 'aria-label': 'Providers' },
    ...BYOK_PRESETS.map((p) => h('button', {
      type: 'button', class: 'chip-btn', text: p.name,
      onclick: () => { base.value = p.baseUrl; base.dataset.touched = '1'; if (!model.value.trim()) { model.value = p.model; model.dataset.touched = '1'; } key.focus(); },
    })));
  for (const el of [base, key, model, inP, outP, budget]) el.addEventListener('input', () => { el.dataset.touched = '1'; });
  return h('div', { class: 'adv-block' },
    h('h4', { text: 'I have a key' }),
    h('p', { class: 'muted', text: 'Any OpenAI-compatible service. Your key stays on this device.' }),
    presets,
    h('div', { class: 'grid-fields' },
      fieldEl('Address', base),
      h('label', { class: 'fld', for: 'byok-key' }, h('span', { class: 'lbl', text: 'API key' }), h('span', { class: 'input-wrap' }, key, reveal)),
      fieldEl('Model', model)),
    h('div', { class: 'grid3' },
      fieldEl('Input $ per 1M tokens', inP),
      fieldEl('Output $ per 1M tokens', outP),
      fieldEl('Daily limit $', budget)),
    h('p', { class: 'fine muted', text: "Check your provider's pricing page. Bravest estimates spend from these and stops using the key for the day once it reaches your limit (0 = no limit)." }),
    h('div', { class: 'row-end' }, h('button', {
      type: 'button', class: 'btn primary sm', id: 'byok-save',
      onclick: () => void saveByok({ baseUrl: base.value, apiKey: key.value, model: model.value, inputPrice: inP.value, outputPrice: outP.value, budget: budget.value }, out),
    }, 'Save & allow')),
    out);
}

function localBlock(): HTMLElement {
  const model = input('ollama-model', 'qwen3:1.7b', 'text', { list: 'ollama-models' });
  model.addEventListener('change', () => {
    const s = state.settings;
    const v = model.value.trim();
    if (s && v && v !== s.ollama.model) void patchSettings({ ollama: { ...s.ollama, model: v } });
  });
  const url = input('llama-url', 'http://localhost:8080', 'url');
  const out = h('p', { class: 'fine msg', role: 'status' });
  const save = h('button', {
    type: 'button', class: 'btn sm', onclick: () => {
      const origin = originPattern(url.value);
      if (!origin) { say(out, 'Enter an address like http://localhost:8080', true); return; }
      const granted = DECLARED.some((o) => origin === `${o}/*`) ? Promise.resolve(true) : requestOrigins([origin]);
      const s = state.settings;
      if (s) void patchSettings({ llamacpp: { ...s.llamacpp, baseUrl: url.value.trim().replace(/\/+$/, '') } });
      void granted.then((ok) => { say(out, ok ? 'Saved.' : 'Saved, but access was declined.', !ok); void loadEngine(); });
    },
  }, 'Save');
  return h('div', { class: 'adv-block' },
    h('h4', { text: 'Local AI details' }),
    h('div', { class: 'grid-fields two' }, fieldEl('Ollama model', model), h('div', { class: 'fld' }, fieldEl('llama.cpp address', url))),
    h('datalist', { id: 'ollama-models' }),
    h('div', { class: 'row-end' }, save), out);
}

function renderCount(): void {
  const len = $<HTMLTextAreaElement>('prompt').value.length;
  const c = $('prompt-count');
  setText(c, `${len} / ${CUSTOM_PROMPT_MAX_CHARS}`);
  c.dataset.tone = len >= CUSTOM_PROMPT_MAX_CHARS ? 'full' : len > CUSTOM_PROMPT_MAX_CHARS * 0.9 ? 'near' : '';
}

let promptDirty = false;

export async function testPrompt(): Promise<void> {
  const out = $('prompt-out');
  const btn = $<HTMLButtonElement>('prompt-test');
  out.hidden = false;
  out.dataset.state = 'wait';
  out.replaceChildren(h('b', { text: 'Thinking…' }));
  btn.disabled = true;
  const r = await call({ type: 'test-prompt', customPrompt: $<HTMLTextAreaElement>('prompt').value.slice(0, CUSTOM_PROMPT_MAX_CHARS), sample: $<HTMLTextAreaElement>('prompt-sample').value.slice(0, 2000) }, 30000);
  btn.disabled = false;
  if (!r || r.error || !r.verdict) {
    out.dataset.state = 'err';
    out.replaceChildren(h('b', { text: 'No answer' }), h('span', { class: 'muted', text: r?.error || 'Turn on an AI helper first. Rules alone ignore these notes.' }));
    return;
  }
  const v = r.verdict;
  out.dataset.state = v.isSlop ? 'slop' : 'keep';
  out.replaceChildren(h('b', { text: v.isSlop ? 'Bravest would fold this' : 'Bravest would keep this' }),
    h('span', { class: 'muted', text: `${v.shortLabel || v.reasonCode} · ${pct(v.confidence)} sure` }));
}

function mountPrompt(): void {
  const ta = $<HTMLTextAreaElement>('prompt');
  ta.maxLength = CUSTOM_PROMPT_MAX_CHARS;
  $('prompt-chips').replaceChildren(...PROMPT_EXAMPLES.map((ex) => h('button', {
    type: 'button', class: 'chip-btn', text: ex,
    onclick: () => { const cur = ta.value.trim(); ta.value = (cur ? `${cur}\n${ex}.` : `${ex}.`).slice(0, CUSTOM_PROMPT_MAX_CHARS); promptDirty = true; renderCount(); ta.focus(); },
  })));
  ta.addEventListener('input', () => { promptDirty = true; renderCount(); });
  $('prompt-save').addEventListener('click', () => {
    const v = ta.value.trim().slice(0, CUSTOM_PROMPT_MAX_CHARS);
    ta.value = v; promptDirty = false; renderCount();
    void patchSettings({ customPrompt: v });
    toast('Saved');
  });
  $('prompt-reset').addEventListener('click', () => { ta.value = ''; promptDirty = false; renderCount(); void patchSettings({ customPrompt: '' }); });
  $('prompt-test').addEventListener('click', () => void testPrompt());
  renderCount();
}

export async function loadModels(): Promise<void> {
  const r = await callRaw<{ models?: unknown } | unknown[]>({ type: 'engine-models' }, 4000);
  const list = Array.isArray(r) ? r : Array.isArray((r as { models?: unknown })?.models) ? (r as { models: unknown[] }).models : [];
  const names = list.map((m) => (typeof m === 'string' ? m : (m as { name?: string })?.name)).filter((x): x is string => !!x);
  const dl = document.getElementById('ollama-models');
  if (dl && names.length) dl.replaceChildren(...names.map((n) => h('option', { value: n })));
}


let options: ProviderOption[] = [];
let detected = false;
let reportOs: OS | null = null;
let engaged = false;
let busy = false;
let pollTimer: ReturnType<typeof setInterval> | undefined;
let lastKey = '';

export async function detectProviders(): Promise<ProviderOption[]> {
  const raw = await callRaw({ type: 'detect-providers' }, 8000);
  const rep = adaptReport(raw);
  options = rep.options;
  detected = true;
  if (rep.os === 'windows' || rep.os === 'mac' || rep.os === 'linux') { if (!reportOs) os = rep.os; reportOs = rep.os; }
  renderAi();
  return options;
}

const deps = {
  requestOrigins, patchSettings, openUrl,
  send: (m: { type: string; [k: string]: unknown }, ms?: number) => callRaw(m, ms),
  copy: (t: string) => copyText(t),
};

export function useProvider(o: ProviderOption): void {
  const msg = $('ai-msg');
  delete msg.dataset.tone;
  setText(msg, '');
  busy = true;
  const go = $<HTMLButtonElement>('ai-go');
  go.disabled = true;
  if (o.action === 'copy-command' && os !== reportOs) o = { ...o, command: setupFor(os).command };
  void applyProvider(o, deps).then((r) => {
    busy = false;
    go.disabled = false;
    if (r.waiting) engaged = true;
    if (r.ok) toast(r.message); else { msg.dataset.tone = 'bad'; setText(msg, r.message); }
    void loadEngine().then(() => detectProviders());
  });
}

function pictureFor(o: ProviderOption | null, done: boolean): Node {
  if (done) return helmet({ size: 56, scan: 'once' });
  if (!o) return illus('engine-off', 88, '', aiPic.auto);
  if (o.provider === 'nano') return aiPic.auto();
  if (o.provider === 'openrouter') return aiPic.cloud();
  return aiPic.local();
}

function commandFor(o: ProviderOption): string {
  return o.command && os === reportOs ? o.command : setupFor(os).command;
}

function poll(on: boolean): void {
  if (!on) { clearInterval(pollTimer); pollTimer = undefined; return; }
  if (!pollTimer) pollTimer = setInterval(() => { if (document.visibilityState !== 'hidden' && !busy) void detectProviders(); }, 3000);
}

function titleFor(o: ProviderOption, done: boolean): string {
  if (done) return `${SHORT_NAME[o.provider] ?? o.title} is on ✓`;
  return o.title;
}

export function renderAi(): void {
  const s = state.settings;
  const active = state.engine?.active;
  const current = options.find((o) => isUsing(o, s, active));
  const budgetHit = !!state.impact?.spend.budgetHitToday;
  const nowText = !s || !state.engine ? 'Checking…'
    : budgetHit && s.engine === 'byok' ? 'Daily limit reached, using rules until tomorrow'
    : current ? `Now using ${SHORT_NAME[current.provider] ?? current.title}`
    : s.engine === 'byok' ? 'Now using your own key'
    : active && active !== 'layer1' ? 'AI helper is on'
    : 'Now using rules only';
  setText($('ai-now-text'), nowText);
  $('ai-now-dot').dataset.tone = !state.engine ? 'wait' : budgetHit && s?.engine === 'byok' ? 'warn' : nowText === 'Now using rules only' ? 'off' : 'ok';

  const main = $('ai-main');
  const best = current ?? options[0] ?? null;
  const done = !!current;
  main.dataset.done = String(done);
  const key = `${best?.provider}:${best?.state}:${done}`;
  if (key !== lastKey) { $('ai-pic').replaceChildren(pictureFor(best, done)); lastKey = key; }
  const go = $<HTMLButtonElement>('ai-go');
  if (!best) {
    setText($('ai-title'), detected ? 'No AI helper found yet' : 'Looking for the best AI helper…');
    setText($('ai-say'), detected ? 'Rules still catch the obvious junk.' : '');
    go.hidden = !detected;
    go.disabled = false;
    setText(go, 'Check again');
    go.onclick = () => void detectProviders();
    $('ai-fix').hidden = true;
    $('install').hidden = true;
    $('setup-download').hidden = true;
    poll(false);
    return;
  }
  go.onclick = null;
  setText($('ai-title'), titleFor(best, done));
  setText($('ai-say'), done ? 'Bravest double-checks tricky posts with it. Nothing else to do.' : best.detail);
  const fix = $('ai-fix');
  fix.hidden = done || best.state !== 'fixable' || !best.fix;
  if (!fix.hidden) setText(fix, best.fix!);
  const installing = !done && best.state === 'install' && (best.action === 'copy-command' || !!best.command);
  $('install').hidden = !installing;
  const dl = $<HTMLAnchorElement>('setup-download');
  dl.hidden = !installing;
  if (installing) {
    for (const r of document.querySelectorAll<HTMLInputElement>('input[name="os"]')) r.checked = r.value === os;
    setText($('setup-cmd'), commandFor(best));
    setText($('install-how'), os === 'windows' ? 'Paste this into PowerShell and press Enter:' : 'Paste this into Terminal and press Return:');
    dl.href = best.action === 'open-url' && best.url ? best.url : setupFor(os).downloadUrl;
    $('install-watch').hidden = !engaged;
  }
  go.hidden = done;
  go.disabled = busy;
  setText(go, actionLabel(best));
  poll(!done && best.state !== 'ready');
  if (engaged && !done && best.state === 'ready' && best.action === 'use' && !needsPermission(best) && !busy) { engaged = false; useProvider(best); }

  const others = options.filter((o) => o !== best);
  $('other-list').replaceChildren(
    ...others.map((o) => {
      const using = isUsing(o, s, active);
      return h('div', { class: 'opt-row' },
        h('span', {}, h('b', { text: o.title }), h('span', { class: 'muted', text: o.state === 'fixable' && o.fix ? o.fix : o.detail })),
        h('button', { type: 'button', class: 'btn sm', disabled: using, onclick: () => useProvider(o) }, using ? 'In use' : actionLabel(o)));
    }),
    h('div', { class: 'opt-row' },
      h('span', {}, h('b', { text: 'Rules only' }), h('span', { class: 'muted', text: 'No AI. Still catches the obvious junk.' })),
      h('button', { type: 'button', class: 'btn sm', disabled: s?.engine === 'layer1', onclick: () => void patchSettings({ engine: 'layer1' }).then(() => loadEngine()) }, s?.engine === 'layer1' ? 'In use' : 'Use it')),
    h('div', { class: 'opt-row' },
      h('span', {}, h('b', { text: 'Automatic' }), h('span', { class: 'muted', text: 'Let Bravest pick whatever works.' })),
      h('button', { type: 'button', class: 'btn sm', disabled: s?.engine === 'auto', onclick: () => void patchSettings({ engine: 'auto' }).then(() => loadEngine()) }, s?.engine === 'auto' ? 'In use' : 'Use it')));

  if (s) {
    const set = (id: string, v: string) => { const el = document.getElementById(id) as HTMLInputElement | null; if (el && !isEditing(el) && !el.dataset.touched) el.value = v; };
    set('byok-base', s.byok.baseUrl);
    set('byok-key', s.byok.apiKey);
    set('byok-model', s.byok.model);
    const money = (n: number | undefined) => (n ? String(n) : '');
    set('byok-in-price', money(s.byok.inputPricePerMTok));
    set('byok-out-price', money(s.byok.outputPricePerMTok));
    set('byok-budget', money(s.byok.dailyBudgetUsd));
    set('ollama-model', s.ollama.model);
    set('llama-url', s.llamacpp.baseUrl);
    const ta = $<HTMLTextAreaElement>('prompt');
    if (!promptDirty && !isEditing(ta) && ta.value !== (s.customPrompt ?? '')) { ta.value = s.customPrompt ?? ''; renderCount(); }
  }
}

export function mountAi(): void {
  const stack = h('div', { class: 'adv-stack', id: 'advanced-engines' },
    h('div', { class: 'adv-block' }, h('h4', { text: 'Other helpers' }), h('div', { id: 'other-list', class: 'opt-list' })),
    byokBlock(), localBlock());
  $('advanced-engines').remove();
  $('adv-body').prepend(stack);
  $('ai-go').addEventListener('click', () => {
    if ($('ai-go').onclick) return;
    const s = state.settings;
    const best = options.find((o) => isUsing(o, s, state.engine?.active)) ?? options[0];
    if (best) useProvider(best);
  });
  $('os-seg').addEventListener('change', (e) => { os = (e.target as HTMLInputElement).value as OS; renderAi(); });
  $('setup-copy').addEventListener('click', async () => {
    engaged = true;
    const best = options[0];
    const ok = await copyText(best ? commandFor(best) : setupFor(os).command);
    toast(ok ? 'Copied! Paste it and press Return.' : "Couldn't copy.");
    renderAi();
  });
  $('setup-download').addEventListener('click', () => { engaged = true; renderAi(); });
  mountPrompt();
  subscribe(renderAi);
  renderAi();
}
