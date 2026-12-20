import type { EngineId, EnginePref, Settings } from '../shared/types';
import { $, h, isEditing, setText } from './dom';
import { ENGINE_LABEL, statusText, statusTone } from './format';
import { detectOS, setupFor, type OS } from './os';
import { call, callRaw, copyText, requestOrigins } from './platform';
import { loadEngine, patchSettings, state, subscribe, type AnyStatus } from './state';

interface Card { id: EnginePref; title: string; sub: string; tag?: string; statusOf: EngineId | 'active' }

const CARDS: Card[] = [
  { id: 'auto', title: 'Auto', sub: 'Chrome Nano first, then your local engines, then rules', statusOf: 'active' },
  { id: 'llamacpp', title: 'Local llama.cpp', sub: 'llama-server on this computer', statusOf: 'llamacpp' },
  { id: 'ollama', title: 'Local Ollama', sub: 'Small model on this computer', statusOf: 'ollama' },
  { id: 'transformers', title: 'Transformers.js', sub: 'Runs inside the browser on WebGPU', tag: 'experimental', statusOf: 'transformers' },
  { id: 'byok', title: 'BYOK Cloud', sub: 'Any OpenAI-compatible API with your own key', statusOf: 'byok' },
  { id: 'layer1', title: 'Rules only', sub: 'No AI model. Fastest, fully offline', statusOf: 'layer1' },
];

export const BYOK_PRESETS: { name: string; baseUrl: string; model: string }[] = [
  { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.1-8b-instruct' },
  { name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.1-8b-instant' },
  { name: 'DeepInfra', baseUrl: 'https://api.deepinfra.com/v1/openai', model: 'meta-llama/Meta-Llama-3.1-8B-Instruct' },
  { name: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash-lite' },
  { name: 'LM Studio', baseUrl: 'http://localhost:1234/v1', model: 'local-model' },
  { name: 'Together', baseUrl: 'https://api.together.xyz/v1', model: 'meta-llama/Llama-3.2-3B-Instruct-Turbo' },
];

const DECLARED_ORIGINS = ['http://localhost:11434', 'http://127.0.0.1:11434', 'http://localhost:8080', 'http://127.0.0.1:8080'];

const testResults = new Map<EnginePref, AnyStatus | 'testing'>();
let os: OS = detectOS();

export function originPattern(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return `${u.origin}/*`;
  } catch {
    return null;
  }
}

function msg(el: HTMLElement, text: string, bad = false): void {
  el.className = 'fine toast';
  if (bad) el.dataset.tone = 'bad'; else delete el.dataset.tone;
  setText(el, text);
}

export function saveByok(form: { baseUrl: string; apiKey: string; model: string }, out: HTMLElement): Promise<void> | null {
  const origin = originPattern(form.baseUrl);
  if (!origin) { msg(out, 'Enter a valid http(s) Base URL, e.g. https://openrouter.ai/api/v1', true); return null; }
  if (!form.model.trim()) { msg(out, 'Enter a model name.', true); return null; }
  const granted = requestOrigins([origin]);
  const byok: Settings['byok'] = { ...state.settings?.byok, inputPricePerMTok: state.settings?.byok.inputPricePerMTok ?? 0, outputPricePerMTok: state.settings?.byok.outputPricePerMTok ?? 0, dailyBudgetUsd: state.settings?.byok.dailyBudgetUsd ?? 0, baseUrl: form.baseUrl.trim().replace(/\/+$/, ''), apiKey: form.apiKey.trim(), model: form.model.trim() };
  const saved = patchSettings({ byok, engine: 'byok' });
  return Promise.all([granted, saved]).then(([ok]) => {
    msg(out, ok ? 'Saved. Bravest can now reach this endpoint.' : `Saved, but access to ${new URL(origin.slice(0, -2)).host} was declined. BYOK won't work until you allow it.`, !ok);
    void loadEngine();
  });
}

function nanoDownload(out: HTMLElement): void {
  const LM = (globalThis as unknown as { LanguageModel?: { create(o: unknown): Promise<{ destroy?: () => void }> } }).LanguageModel;
  if (LM) {
    try {
      const p = LM.create({
        monitor(m: EventTarget) {
          m.addEventListener('downloadprogress', (e) => {
            const loaded = (e as Event & { loaded?: number }).loaded ?? 0;
            msg(out, `Downloading Gemini Nano… ${Math.round(loaded * 100)}%`);
          });
        },
      });
      msg(out, 'Starting download…');
      void p.then((s) => { s.destroy?.(); msg(out, 'Gemini Nano is ready.'); void loadEngine(); }, () => void fallback());
      return;
    } catch { void 0; }
  }
  void fallback();
  async function fallback() {
    const r = await callRaw<{ ok?: boolean }>({ type: 'nano-download' }, 10000);
    if (r?.ok) { msg(out, 'Download started. This can take a few minutes.'); void loadEngine(); }
    else msg(out, "Couldn't start the download here. Open chrome://on-device-internals to check Nano support.", true);
  }
}

function field(label: string, input: HTMLElement): HTMLElement[] {
  return [h('label', { class: 'label-sm', for: input.id, text: label }), input];
}

function configFor(id: EnginePref): HTMLElement | null {
  if (id === 'auto') {
    const out = h('p', { class: 'fine', id: 'nano-msg', role: 'status' });
    return h('div', { class: 'ecard-config', id: 'cfg-auto', hidden: true },
      h('button', { type: 'button', class: 'btn sm primary', id: 'nano-download', onclick: () => nanoDownload(out) }, 'Download Gemini Nano'),
      out);
  }
  if (id === 'ollama') {
    const input = h('input', { class: 'input mono', id: 'ollama-model', list: 'ollama-models', autocomplete: 'off', spellcheck: 'false', placeholder: 'qwen3:1.7b' });
    input.addEventListener('change', () => {
      const s = state.settings;
      const model = input.value.trim();
      if (s && model && model !== s.ollama.model) void patchSettings({ ollama: { ...s.ollama, model } });
    });
    return h('div', { class: 'ecard-config' }, ...field('Model', input), h('datalist', { id: 'ollama-models' }));
  }
  if (id === 'llamacpp') {
    const input = h('input', { class: 'input mono', id: 'llama-url', type: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: 'http://localhost:8080' });
    const out = h('p', { class: 'fine', role: 'status' });
    const save = h('button', {
      type: 'button', class: 'btn sm', onclick: () => {
        const origin = originPattern(input.value);
        if (!origin) { msg(out, 'Enter a valid URL like http://localhost:8080', true); return; }
        const needs = !DECLARED_ORIGINS.some((o) => origin === `${o}/*`);
        const granted = needs ? requestOrigins([origin]) : Promise.resolve(true);
        const s = state.settings;
        if (s) void patchSettings({ llamacpp: { ...s.llamacpp, baseUrl: input.value.trim().replace(/\/+$/, '') } });
        void granted.then((ok) => { msg(out, ok ? 'Saved.' : 'Saved, but access was declined.', !ok); void loadEngine(); });
      },
    }, 'Save');
    return h('div', { class: 'ecard-config' }, ...field('Server URL', input), h('div', { class: 'row gap' }, save), out);
  }
  if (id === 'byok') {
    const base = h('input', { class: 'input mono', id: 'byok-base', type: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: 'https://openrouter.ai/api/v1' });
    const key = h('input', { class: 'input mono', id: 'byok-key', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'sk-…' });
    const model = h('input', { class: 'input mono', id: 'byok-model', autocomplete: 'off', spellcheck: 'false', placeholder: 'model name' });
    const reveal = h('button', {
      type: 'button', class: 'btn xs ghost reveal', 'aria-pressed': 'false', 'aria-label': 'Show API key',
      onclick: () => {
        const show = key.type === 'password';
        key.type = show ? 'text' : 'password';
        reveal.setAttribute('aria-pressed', String(show));
        reveal.setAttribute('aria-label', show ? 'Hide API key' : 'Show API key');
        setText(reveal, show ? 'Hide' : 'Show');
      },
    }, 'Show');
    const out = h('p', { class: 'fine', id: 'byok-msg', role: 'status' });
    const presets = h('div', { class: 'presets', role: 'group', 'aria-label': 'Provider presets' },
      ...BYOK_PRESETS.map((p) => h('button', {
        type: 'button', text: p.name,
        onclick: () => {
          base.value = p.baseUrl;
          base.dataset.touched = '1';
          model.placeholder = p.model;
          if (!model.value.trim()) { model.value = p.model; model.dataset.touched = '1'; }
          key.focus();
        },
      })));
    const save = h('button', {
      type: 'button', class: 'btn sm primary', id: 'byok-save',
      onclick: () => void saveByok({ baseUrl: base.value, apiKey: key.value, model: model.value }, out),
    }, 'Save & allow access');
    return h('div', { class: 'ecard-config' },
      presets,
      ...field('Base URL', base),
      h('label', { class: 'label-sm', for: 'byok-key', text: 'API key' }),
      h('div', { class: 'input-wrap' }, key, reveal),
      ...field('Model', model),
      h('div', { class: 'row gap' }, save),
      out,
      h('p', { class: 'fine', text: 'Your key is stored only on this device (chrome.storage.local). Bravest has no servers. Private sites like email and chat are never sent.' }));
  }
  return null;
}

function statusFor(c: Card): AnyStatus | null {
  const eng = state.engine;
  if (!eng) return null;
  if (c.statusOf === 'active') return eng.statuses[eng.active] ?? (eng.active === 'layer1' ? { state: 'ready', detail: 'Rules only' } : null);
  return eng.statuses[c.statusOf] ?? (c.statusOf === 'layer1' ? { state: 'ready', detail: 'Always on' } : null);
}

async function runTest(c: Card): Promise<void> {
  const engine: EngineId = c.statusOf === 'active' ? state.engine?.active ?? 'nano' : c.statusOf;
  testResults.set(c.id, 'testing');
  renderEngine();
  const r = await call({ type: 'engine-test', engine }, 20000);
  testResults.set(c.id, r && typeof r.state === 'string' ? r : { state: 'error', detail: 'No response from engine' });
  renderEngine();
}

function buildCards(): void {
  const root = $('engines');
  for (const c of CARDS) {
    const radioId = `eng-${c.id}`;
    const card = h('div', { class: 'ecard', 'data-engine': c.id },
      h('div', { class: 'ecard-head' },
        h('input', { type: 'radio', name: 'engine', id: radioId, value: c.id }),
        h('label', { class: 'ecard-label', for: radioId },
          h('span', { class: 'ecard-title' }, c.title, c.tag ? h('span', { class: 'tag', text: c.tag }) : null),
          h('span', { class: 'ecard-sub', text: c.sub })),
        h('button', { type: 'button', class: 'btn xs', 'aria-label': `Test ${c.title}`, onclick: () => void runTest(c) }, 'Test'),
        h('div', { class: 'estatus', role: 'status' },
          h('span', { class: 'dot', 'data-tone': 'wait', 'aria-hidden': 'true' }),
          h('span', { class: 'estatus-text', text: 'Checking…' }))),
      configFor(c.id));
    root.append(card);
  }
  root.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name !== 'engine') return;
    const v = t.value as EnginePref;
    if (state.settings && state.settings.engine !== v) void patchSettings({ engine: v }).then(() => loadEngine());
  });
}

function renderSetup(): void {
  const info = setupFor(os);
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="os"]')) r.checked = r.value === os;
  setText($('setup-cmd'), info.command);
  const a = $<HTMLAnchorElement>('setup-download');
  a.href = info.downloadUrl;
  setText(a, `Download ${info.script}`);
  setText($('setup-text'), os === 'windows'
    ? 'Double-click the downloaded file, or paste this into PowerShell. It installs a small local model, lets Bravest talk to it, and prints READY.'
    : `Paste this into ${info.shell}. It installs a small local model, lets Bravest talk to it, and prints READY.`);
}

export function renderEngine(): void {
  const s = state.settings;
  for (const c of CARDS) {
    const card = document.querySelector<HTMLElement>(`.ecard[data-engine="${c.id}"]`);
    if (!card) continue;
    const selected = s?.engine === c.id;
    card.dataset.selected = String(selected);
    card.querySelector<HTMLInputElement>('input[name="engine"]')!.checked = selected;
    const cfg = card.querySelector<HTMLElement>('.ecard-config');
    if (cfg && c.id !== 'auto') cfg.hidden = !selected;
    const test = testResults.get(c.id);
    const st = test === 'testing' ? null : test ?? statusFor(c);
    let text = test === 'testing' ? 'Testing…' : statusText(st);
    if (c.id === 'auto' && state.engine && test !== 'testing') text = `Using ${ENGINE_LABEL[state.engine.active] ?? state.engine.active} · ${text}`;
    card.querySelector('.dot')!.setAttribute('data-tone', test === 'testing' ? 'wait' : statusTone(st));
    setText(card.querySelector('.estatus-text')!, text);
  }
  const nano = state.engine?.statuses.nano as AnyStatus | undefined;
  const autoCfg = document.getElementById('cfg-auto');
  if (autoCfg) autoCfg.hidden = !(nano && (nano.state === 'downloadable' || nano.state === 'downloading') && (s?.engine ?? 'auto') === 'auto');
  if (s) {
    const set = (id: string, v: string) => { const el = document.getElementById(id) as HTMLInputElement | null; if (el && !isEditing(el) && !el.dataset.touched) el.value = v; };
    set('ollama-model', s.ollama.model);
    set('llama-url', s.llamacpp.baseUrl);
    set('byok-base', s.byok.baseUrl);
    set('byok-key', s.byok.apiKey);
    set('byok-model', s.byok.model);
  }
}

export async function loadModels(): Promise<void> {
  const r = await callRaw<{ models?: unknown } | unknown[]>({ type: 'engine-models', engine: 'ollama' }, 4000);
  const list = Array.isArray(r) ? r : Array.isArray((r as { models?: unknown })?.models) ? (r as { models: unknown[] }).models : [];
  const names = list.map((m) => (typeof m === 'string' ? m : (m as { name?: string })?.name)).filter((x): x is string => !!x);
  const dl = document.getElementById('ollama-models');
  if (dl && names.length) dl.replaceChildren(...names.map((n) => h('option', { value: n })));
}

export function mountEngine(): void {
  buildCards();
  for (const id of ['byok-base', 'byok-key', 'byok-model', 'llama-url', 'ollama-model']) {
    document.getElementById(id)?.addEventListener('input', (e) => { (e.target as HTMLElement).dataset.touched = '1'; });
  }
  $('os-seg').addEventListener('change', (e) => { os = (e.target as HTMLInputElement).value as OS; renderSetup(); });
  $('setup-copy').addEventListener('click', async () => {
    const ok = await copyText(setupFor(os).command);
    const b = $('setup-copy');
    setText(b, ok ? 'Copied' : 'Failed');
    setTimeout(() => setText(b, 'Copy'), 1400);
  });
  renderSetup();
  subscribe(renderEngine);
  renderEngine();
}
