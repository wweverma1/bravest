import type { EngineId, ProviderOption, Settings } from '../shared/types';
import { detectProviders, type Deps } from './bridge';
import { h, icon } from './dom';
import { checkKeyForm, isLocal, isReadyLocal, isSetup, KEY_PRESETS, keyPatch, OPENROUTER_ORIGIN, setupCommand, usePatch, watches, WINDOWS_SETUP_URL, type KeyForm } from './engine';

export type Choice = 'rules' | 'nano' | 'local' | 'openrouter' | 'byok';

export interface ChoiceCtx {
  deps: Deps;
  settings(): Settings | null;
  patch(p: Partial<Settings>): Promise<Settings | null>;
}

export interface ChoiceBlock {
  el: HTMLElement;
  load(): Promise<void>;
  start(): void;
  stop(): void;
  choice(): Choice;
  main(): ProviderOption | null;
  pending(): EngineId | null;
  options(): ProviderOption[];
}

const POLL_MS = 3000;
const POLL_MAX = 200;

const NAME: Record<string, string> = { ollama: 'Ollama', lmstudio: 'LM Studio', llamacpp: 'llama.cpp', nano: 'Chrome’s built-in AI', openrouter: 'OpenRouter' };

const STEPS: Record<string, [string[], string][]> = {
  mac: [[['⌘', 'Space'], 'Type Terminal, press Enter'], [['⌘', 'V'], 'Paste, press Enter'], [['✓'], 'Done']],
  linux: [[['Ctrl', 'Alt', 'T'], 'Open Terminal'], [['Ctrl', '⇧', 'V'], 'Paste, press Enter'], [['✓'], 'Done']],
  windows: [[['↓'], 'Download'], [['2×'], 'Double-click'], [['✓'], 'Done']],
};

function otherLabel(o: ProviderOption): [string, string] {
  if (o.provider === 'nano') return ['Chrome’s built-in AI', 'Free'];
  if (o.provider === 'openrouter') return ['Sign in with OpenRouter', 'Cloud'];
  if (o.state === 'install') return [o.title, 'Free'];
  return [`${NAME[o.provider] ?? o.title} on this computer`, o.state === 'fixable' ? 'Needs a fix' : 'Ready'];
}

const same = (a: ProviderOption | null, b: ProviderOption | null) => !!a && !!b && a.provider === b.provider;

export function choiceBlock(ctx: ChoiceCtx): ChoiceBlock {
  const { deps } = ctx;
  let list: ProviderOption[] = [];
  let main: ProviderOption | null = null;
  let choice: Choice = 'rules';
  let formOpen = deps.params.get('form') === '1';
  let othersOpen = deps.params.get('others') === '1';
  let interacted = false;
  let keyCard = false;
  let active = false;
  let pollId = 0;
  let polls = 0;

  const slot = h('div', { class: 'ob-choice-slot' });
  const status = h('p', { class: 'ob-status', role: 'status', 'aria-live': 'polite' });
  const rulesBtn = h('button', { type: 'button', class: 'ob-rules', id: 'rules-only', 'aria-pressed': 'true', onclick: () => chooseRules() },
    h('span', { class: 'ob-tick', 'aria-hidden': 'true' }, icon('check', 12)), 'Skip — rules only is fine');
  const moreBtn = h('button', { type: 'button', class: 'link quiet ob-morelink', id: 'more', 'aria-expanded': 'false', 'aria-controls': 'others', onclick: () => { othersOpen = !othersOpen; if (othersOpen) formOpen = false; render(); } },
    'Other options', icon('chevron', 14));
  const others = h('ul', { class: 'ob-others', id: 'others' });
  const wrap = h('div', { class: 'ob-choice' }, slot, status,
    h('div', { class: 'ob-links' }, rulesBtn, h('span', { class: 'ob-sep', 'aria-hidden': 'true' }), moreBtn),
    others);

  wrap.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && othersOpen) { e.preventDefault(); othersOpen = false; render(); moreBtn.focus(); }
    else if (e.key === 'Escape' && formOpen) { e.preventDefault(); formOpen = false; render(); moreBtn.focus(); }
  });
  wrap.ownerDocument.addEventListener('click', (e) => {
    if (othersOpen && !others.contains(e.target as Node) && !moreBtn.contains(e.target as Node)) { othersOpen = false; render(); }
  });

  const say = (t: string, tone: 'ok' | 'bad' | '' = '') => {
    status.textContent = t;
    if (tone) status.dataset.tone = tone; else delete status.dataset.tone;
  };

  function setChoice(c: Choice) {
    choice = c;
    rulesBtn.setAttribute('aria-pressed', String(c === 'rules'));
    wrap.dataset.choice = c;
    const card = slot.querySelector<HTMLElement>('.ob-option');
    if (card) {
      const on = c !== 'rules' && card.dataset.choice === c;
      if (card.tagName === 'BUTTON') card.setAttribute('aria-pressed', String(on));
      card.classList.toggle('connected', on);
    }
  }

  function chooseRules() {
    stopPoll();
    interacted = false;
    setChoice('rules');
    say('');
    void ctx.patch({ engine: 'layer1' });
  }

  function progress(card: HTMLElement, p: number | null) {
    card.classList.toggle('loading', p != null);
    const bar = card.querySelector<HTMLElement>('.ob-progress i');
    if (bar) bar.style.transform = `scaleX(${p == null ? 0 : Math.max(0.04, Math.min(1, p))})`;
  }

  function bigCard(c: Choice, title: string, sub: string, go: string, onTap: (card: HTMLButtonElement) => void): HTMLButtonElement {
    const card: HTMLButtonElement = h('button', { type: 'button', class: 'ob-option', id: 'ai-card', 'data-choice': c, 'aria-pressed': 'false', onclick: () => { if (card.getAttribute('aria-pressed') !== 'true') onTap(card); } },
      h('span', { class: 'ob-option-mark', 'aria-hidden': 'true' }, icon('spark', 22)),
      h('span', { class: 'ob-option-text' }, h('span', { class: 'ob-option-title', text: title }), h('span', { class: 'ob-option-sub', text: sub })),
      h('span', { class: 'ob-option-state', 'aria-hidden': 'true' },
        h('span', { class: 'ob-option-on' }, icon('check', 14), 'On'),
        h('span', { class: 'ob-option-go' }, go, icon('arrow', 14))),
      h('span', { class: 'ob-progress', 'aria-hidden': 'true' }, h('i')));
    return card;
  }

  function useOption(o: ProviderOption, c: Choice, msg: string) {
    stopPoll();
    main = o;
    void ctx.patch(usePatch(o, ctx.settings()));
    render();
    setChoice(c);
    say(msg, 'ok');
  }

  function tapNanoDownload(card: HTMLElement) {
    const lm = deps.languageModel;
    let started: Promise<{ destroy?: () => void }> | null = null;
    if (lm) {
      try {
        started = lm.create({
          monitor(m: EventTarget) {
            m.addEventListener('downloadprogress', (e) => {
              const loaded = (e as Event & { loaded?: number }).loaded ?? 0;
              progress(card, loaded);
              say(`Downloading… ${Math.round(loaded * 100)}%`);
            });
          },
        });
      } catch {
        started = null;
      }
    }
    setChoice('nano');
    progress(card, 0);
    say('Downloading. You can keep going.');
    void ctx.patch({ engine: 'nano' });
    const fail = () => {
      progress(card, null);
      setChoice('rules');
      void ctx.patch({ engine: 'layer1' });
      say('Chrome can’t start it right now. Rules still work.', 'bad');
    };
    const bg = deps.send({ type: 'nano-download' }).catch(() => null).then((r) => !!r && (r.state === 'ready' || r.state === 'downloading'));
    if (!started) { void bg.then((ok) => { if (!ok) fail(); }); return; }
    started.then((s) => {
      try { s.destroy?.(); } catch { void 0; }
      progress(card, null);
      say('Chrome’s AI is on.', 'ok');
    }, () => { void bg.then((ok) => { if (!ok) fail(); }); });
  }

  function tapOpenRouter(card: HTMLButtonElement) {
    const granted = deps.requestOrigins([OPENROUTER_ORIGIN]);
    card.disabled = true;
    say('Opening OpenRouter…');
    void granted.then(async (ok) => {
      if (!ok) { card.disabled = false; say('Bravest needs your OK to reach OpenRouter.', 'bad'); return; }
      const r = await deps.send({ type: 'openrouter-connect' }).catch(() => null);
      card.disabled = false;
      if (r?.ok) {
        stopPoll();
        setChoice('openrouter');
        say('Signed in. Safe limit: $0.50 a day, change anytime.', 'ok');
      } else {
        say('Sign-in didn’t finish. Try again anytime.', 'bad');
      }
    });
  }

  function copyRow(cmd: string, label: string): HTMLElement {
    const btn = h('button', { type: 'button', class: 'btn primary ob-copy-big', id: 'copy-cmd', onclick: () => {
      interacted = true;
      void deps.copy(cmd).then((ok) => {
        btn.replaceChildren(icon('check', 16), ok ? 'Copied' : 'Copy it below');
        say(ok ? 'Now paste it. This turns on by itself.' : 'Select the line and copy it.', ok ? 'ok' : '');
        deps.later(() => btn.replaceChildren(icon('copy', 16), label), 2400);
      });
      startPoll();
    } }, icon('copy', 16), label);
    return h('div', { class: 'ob-setup-row' }, btn, h('div', { class: 'ob-cmd' }, h('code', { class: 'mono', title: cmd, text: cmd })));
  }

  function linkRow(url: string, label: string, ico: 'download' | 'arrow'): HTMLElement {
    return h('div', { class: 'ob-setup-row' }, h('a', { class: 'btn primary ob-copy-big', id: 'open-url', href: url, target: '_blank', rel: 'noopener', onclick: () => { interacted = true; say('We’ll notice when it’s ready.'); startPoll(); } }, icon(ico, 16), label));
  }

  function stepsStrip(): HTMLElement {
    return h('ol', { class: 'ob-steps', 'aria-label': 'Three steps' },
      ...(STEPS[deps.os] ?? STEPS.linux).map(([keys, text]) => h('li', {},
        h('span', { class: 'ob-keys', 'aria-hidden': 'true' }, ...keys.map((k) => h('span', { class: `ob-key${k === '✓' ? ' ok' : ''}`, text: k }))),
        h('span', { text }))));
  }

  function waitLine(): HTMLElement {
    return h('p', { class: 'ob-wait' }, h('span', { class: 'dot', 'data-tone': 'wait', 'aria-hidden': 'true' }), 'Waiting… this turns on by itself.');
  }

  function panel(kind: 'setup' | 'fix', title: string, sub: string, body: (HTMLElement | null)[]): HTMLElement {
    return h('div', { class: 'ob-option ob-setup', id: 'ai-card', 'data-kind': kind, 'data-choice': 'local' },
      h('span', { class: 'ob-option-mark', 'aria-hidden': 'true' }, icon('spark', 22)),
      h('span', { class: 'ob-option-text' }, h('span', { class: 'ob-option-title', text: title }), h('span', { class: 'ob-option-sub', text: sub })),
      h('span', { class: 'ob-option-on', 'aria-hidden': 'true' }, icon('check', 14), 'Connected'),
      h('div', { class: 'ob-setup-body' }, ...body));
  }

  function setupCard(): HTMLElement {
    const cmd = setupCommand(deps.os);
    const title = deps.os === 'mac' ? 'Free AI on your Mac' : deps.os === 'windows' ? 'Free AI on your PC' : 'Free AI on this computer';
    return panel('setup', title, cmd ? 'Copy, paste, done. Stays private.' : 'Download, double-click, done. Stays private.',
      [stepsStrip(), cmd ? copyRow(cmd, 'Copy') : linkRow(WINDOWS_SETUP_URL, 'Download setup', 'download'), interacted ? waitLine() : null]);
  }

  function installCard(o: ProviderOption): HTMLElement {
    return panel('setup', o.title, o.detail, [
      o.command ? copyRow(o.command, 'Copy') : o.url ? linkRow(o.url, 'Download', 'download') : null,
      o.fix ? h('p', { class: 'ob-fixnote', text: o.fix }) : null,
      interacted ? waitLine() : null]);
  }

  function fixCard(o: ProviderOption): HTMLElement {
    const retry = h('button', { type: 'button', class: 'btn sm', id: 'retry', onclick: () => { interacted = true; void tick(true); } }, 'Check now');
    return panel('fix', 'Almost there', o.fix ?? o.detail, [
      o.command ? copyRow(o.command, 'Copy') : o.url ? linkRow(o.url, 'Open', 'arrow') : null,
      h('div', { class: 'ob-setup-row' }, waitLine(), o.command ? null : retry)]);
  }

  function field(id: keyof KeyForm, label: string, input: HTMLInputElement): HTMLElement {
    input.id = `key-${id}`;
    input.name = id;
    input.className = 'input ob-input';
    input.setAttribute('aria-describedby', 'key-msg');
    return h('div', { class: 'ob-field' }, h('label', { for: input.id, text: label }), input);
  }

  function keyForm(): HTMLElement {
    const cur = ctx.settings()?.byok;
    const base = h('input', { type: 'url', inputmode: 'url', autocomplete: 'off', spellcheck: 'false', placeholder: 'https://openrouter.ai/api/v1', value: cur?.baseUrl ?? '' });
    const key = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'Paste your key' });
    const model = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: 'Model name', value: cur?.model ?? '' });
    const msg = h('p', { class: 'ob-form-msg', id: 'key-msg', role: 'alert' });
    const inputs: Record<keyof KeyForm, HTMLInputElement> = { baseUrl: base, apiKey: key, model };
    const chips = h('div', { class: 'ob-chips', role: 'group', 'aria-label': 'Providers' },
      ...KEY_PRESETS.map((p) => h('button', { type: 'button', class: 'ob-chip', onclick: (e: Event) => {
        base.value = p.baseUrl;
        model.value = p.model;
        for (const c of chips.querySelectorAll('.ob-chip')) c.removeAttribute('aria-pressed');
        (e.currentTarget as HTMLElement).setAttribute('aria-pressed', 'true');
        key.focus();
      } }, p.name)));
    const form = h('form', { class: 'ob-form', id: 'key-form', novalidate: true },
      h('div', { class: 'ob-form-head' }, h('span', { class: 'ob-form-title', text: 'Your own key' }), h('span', { class: 'ob-form-note', text: 'Sent only to this address.' })),
      chips,
      field('baseUrl', 'Address', base),
      field('apiKey', 'Key', key),
      field('model', 'Model', model),
      msg,
      h('div', { class: 'ob-form-row' },
        h('button', { type: 'button', class: 'btn sm ghost', id: 'key-cancel', onclick: () => { formOpen = false; render(); moreBtn.focus(); } }, 'Cancel'),
        h('button', { type: 'submit', class: 'btn sm primary', id: 'key-save' }, 'Save key')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      for (const i of Object.values(inputs)) i.removeAttribute('aria-invalid');
      const r = checkKeyForm({ baseUrl: base.value, apiKey: key.value, model: model.value });
      if (!r.ok) {
        msg.textContent = r.message;
        inputs[r.field].setAttribute('aria-invalid', 'true');
        inputs[r.field].focus();
        return;
      }
      const granted = deps.requestOrigins([r.origin]);
      msg.textContent = '';
      void granted.then(async (ok) => {
        if (!ok) { msg.textContent = 'Bravest needs your OK to reach that address.'; return; }
        await ctx.patch(keyPatch(ctx.settings()?.byok, r.value));
        formOpen = false;
        keyCard = true;
        stopPoll();
        render();
        setChoice('byok');
        say('Key saved. Only unsure posts are sent.', 'ok');
      });
    });
    return form;
  }

  function renderOthers() {
    const rest = list.filter((o) => !same(o, main));
    others.replaceChildren(
      ...rest.map((o) => {
        const [label, hint] = otherLabel(o);
        return h('li', {}, h('button', { type: 'button', class: 'ob-other', 'data-provider': o.provider, onclick: () => {
          main = o;
          othersOpen = false;
          formOpen = false;
          keyCard = false;
          render();
          slot.querySelector<HTMLElement>('button, a')?.focus();
        } }, h('span', { text: label }), h('span', { text: hint })));
      }),
      h('li', {}, h('button', { type: 'button', class: 'ob-other', id: 'key-link', onclick: () => {
        othersOpen = false;
        formOpen = true;
        render();
        slot.querySelector<HTMLInputElement>('input')?.focus();
      } }, h('span', { text: 'I have a key' }), h('span', { text: 'Any provider' }))));
  }

  function cardFor(o: ProviderOption): HTMLElement {
    if (o.provider === 'openrouter') return bigCard('openrouter', 'Sign in with OpenRouter', 'Cloud AI. One click, no key to copy.', 'Sign in', tapOpenRouter);
    if (o.provider === 'nano') {
      if (o.action === 'nano-download') return bigCard('nano', 'Use Chrome’s built-in AI', 'Free. Stays on your computer. One download.', 'Turn on', tapNanoDownload);
      const downloading = o.state !== 'ready';
      return bigCard('nano', 'Use Chrome’s built-in AI', downloading ? 'Free. Downloading now.' : 'Free. Stays on your computer.', 'Turn on', () => useOption(o, 'nano', downloading ? 'It turns on when the download ends.' : 'Chrome’s AI is on.'));
    }
    if (isReadyLocal(o)) return bigCard('local', 'Use the AI on this computer', `${NAME[o.provider] ?? o.title} is ready. Free and private.`, 'Use it', () => useOption(o, 'local', `Connected to ${NAME[o.provider] ?? o.title}.`));
    if (isSetup(o)) return setupCard();
    if (o.state === 'install') return installCard(o);
    return fixCard(o);
  }

  function render() {
    others.hidden = !othersOpen;
    moreBtn.setAttribute('aria-expanded', String(othersOpen));
    if (othersOpen) {
      renderOthers();
      others.classList.remove('up');
      const r = others.getBoundingClientRect();
      const vh = others.ownerDocument.defaultView?.innerHeight ?? 0;
      if (r.height && vh && r.bottom > vh - 12) others.classList.add('up');
    }
    if (formOpen) { slot.replaceChildren(keyForm()); return; }
    if (!main) { slot.replaceChildren(h('div', { class: 'ob-option ob-skeleton', 'aria-hidden': 'true' })); return; }
    let card: HTMLElement;
    if (choice === 'byok' && keyCard) {
      const host = (() => { try { return new URL(ctx.settings()?.byok.baseUrl ?? '').host; } catch { return 'your provider'; } })();
      card = bigCard('byok', 'Using your own key', host, 'Change', () => { formOpen = true; render(); });
    } else {
      card = cardFor(main);
    }
    if (!deps.still) card.classList.add('in');
    slot.replaceChildren(card);
    setChoice(choice);
    if (watches(main) && choice === 'rules') startPoll();
  }

  function stopPoll() { if (pollId) { deps.cancel(pollId); pollId = 0; } }

  function startPoll() {
    if (pollId || !active) return;
    pollId = deps.later(() => void tick(false), POLL_MS);
  }

  async function tick(manual: boolean) {
    stopPoll();
    if (!active || (!manual && ++polls > POLL_MAX)) return;
    const fresh = await detectProviders(deps);
    if (!active || choice !== 'rules') return;
    list = fresh;
    const ready = fresh.find(isReadyLocal);
    if (ready && main && isLocal(main)) {
      if (interacted) { useOption(ready, 'local', `Connected to ${NAME[ready.provider] ?? ready.title}.`); return; }
      main = ready;
      render();
      say('Found it. One tap to turn it on.', 'ok');
      return;
    }
    const next = fresh.find((o) => same(o, main));
    const fix = fresh.find((o) => isLocal(o) && o.state === 'fixable');
    if (main && isSetup(main) && fix) { main = fix; render(); return; }
    if (next && main && (next.state !== main.state || next.action !== main.action)) { main = next; render(); return; }
    if (manual) say('Not yet. Try once more after the fix.');
    if (watches(main)) startPoll();
  }

  async function load() {
    list = await detectProviders(deps);
    main = list[0] ?? null;
    render();
  }

  render();
  return {
    el: wrap,
    load,
    start() { active = true; if (watches(main) && choice === 'rules') startPoll(); },
    stop() { active = false; stopPoll(); },
    choice: () => choice,
    main: () => main,
    pending: () => (interacted && choice === 'rules' && watches(main) && main ? main.engine : null),
    options: () => list,
  };
}
