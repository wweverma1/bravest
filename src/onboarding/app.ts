import { setScan, helmet } from '../ui/helmet';
import type { Settings, ThemeId } from '../shared/types';
import type { Deps } from './bridge';
import { h, icon } from './dom';
import { choiceBlock, type Choice } from './choice';
import type { ProviderOption } from '../shared/types';
import { feed, POSTS } from './feed';

interface Screen {
  id: string;
  title: string;
  next: string;
  el: HTMLElement;
  heading: HTMLElement;
  enter(): void;
  leave(): void;
}

export interface Controller {
  step(): number;
  go(n: number): void;
  next(): void;
  back(): void;
  skip(): Promise<void>;
  finish(): Promise<void>;
  choice(): Choice;
  provider(): ProviderOption | null;
  ready: Promise<void>;
}

const TOTAL = 5;

function timeline(deps: Deps) {
  let ids: number[] = [];
  return {
    at(ms: number, fn: () => void) { ids.push(deps.later(fn, ms)); },
    clear() { for (const id of ids) deps.cancel(id); ids = []; },
  };
}

function headline(eyebrow: string | null, text: string, cls = ''): HTMLElement {
  const el = h('h1', { class: `ob-h ${cls}`.trim(), tabindex: '-1' });
  if (eyebrow) {
    el.append(h('span', { class: 'ob-eyebrow' }, h('span', { class: 'ob-eyebrow-dot', 'aria-hidden': 'true' }), eyebrow), h('span', { class: 'sr-only', text: ' · ' }));
  }
  el.append(h('span', { class: 'ob-h-text', text }));
  return el;
}

export function mount(doc: Document, deps: Deps): Controller {
  const $ = <T extends HTMLElement = HTMLElement>(id: string) => doc.getElementById(id) as T;
  const root = doc.documentElement;
  const stage = $('stage');
  const backBtn = $<HTMLButtonElement>('back');
  const nextBtn = $<HTMLButtonElement>('next');
  const nextLabel = $('next-label');
  const skipBtn = $<HTMLButtonElement>('skip');
  const dots = $('dots');
  const announce = $('announce');
  const brand = $('brand-mark');

  if (deps.still) root.classList.add('still');
  root.classList.add('ob-boot');
  const raf = doc.defaultView?.requestAnimationFrame?.bind(doc.defaultView);
  if (raf) raf(() => raf(() => root.classList.remove('ob-boot'))); else root.classList.remove('ob-boot');
  brand.replaceChildren(helmet({ size: 28 }));

  let settings: Settings | null = null;
  let index = -1;
  let current: Screen | null = null;
  let leaving: HTMLElement | null = null;
  let done = false;

  const params = deps.params;
  const themeParam = params.get('theme');
  const pinnedTheme = themeParam === 'vellum' || themeParam === 'spartan';

  function applyTheme(t: ThemeId) {
    root.dataset.theme = t;
    try { localStorage.setItem('bravest-theme', t); } catch { void 0; }
    for (const b of doc.querySelectorAll<HTMLElement>('[data-theme-pick]')) b.setAttribute('aria-checked', String(b.dataset.themePick === t));
  }
  if (pinnedTheme) applyTheme(themeParam as ThemeId);
  else {
    let cached: string | null = null;
    try { cached = localStorage.getItem('bravest-theme'); } catch { cached = null; }
    applyTheme(cached === 'spartan' ? 'spartan' : 'vellum');
  }

  const patch = (p: Partial<Settings>) => deps.send({ type: 'set-settings', patch: p }).then((s) => { if (s) settings = s; return s; });

  const block = choiceBlock({ deps, settings: () => settings, patch });

  const ready = (async () => {
    const s = await deps.send({ type: 'get-settings' });
    if (s) {
      settings = s;
      if (!pinnedTheme) applyTheme(s.theme === 'spartan' ? 'spartan' : 'vellum');
    }
    await block.load();
  })();

  for (let i = 0; i < TOTAL; i++) dots.append(h('span', { class: 'ob-dot' }));

  function welcome(): Screen {
    const mark = helmet({ size: 120 });
    const go = h('button', { type: 'button', class: 'btn crimson ob-cta', id: 'show-me', onclick: () => next() }, 'Show me', icon('arrow', 18));
    const heading = headline(null, '', 'ob-h-hero');
    heading.querySelector('.ob-h-text')!.replaceChildren('Brave blocks ads.', h('br'), h('span', { class: 'ob-ink', text: 'Bravest blocks the slop.' }));
    const el = h('section', { class: 'screen ob-hero', 'data-screen': 'welcome' },
      h('div', { class: 'ob-mark' }, h('span', { class: 'ob-mark-glow', 'aria-hidden': 'true' }), mark),
      heading,
      h('p', { class: 'ob-sub', text: 'Let’s see how. 30 seconds.' }),
      go);
    return {
      id: 'welcome', title: 'Welcome', next: 'Show me', el, heading,
      enter() { if (!deps.still) setScan(mark, 'once'); },
      leave() { setScan(mark, false); },
    };
  }

  function story(id: string, eyebrow: string, title: string, sub: string, left: HTMLElement[], art: HTMLElement): { el: HTMLElement; heading: HTMLElement } {
    const heading = headline(eyebrow, title);
    const el = h('section', { class: 'screen ob-story', 'data-screen': id },
      h('div', { class: 'ob-copy' }, heading, h('p', { class: 'ob-sub', text: sub }), ...left),
      h('div', { class: 'ob-art' }, art));
    return { el, heading };
  }

  function rules(): Screen {
    const f = feed([POSTS.maya, POSTS.guru, POSTS.daily, POSTS.farm, POSTS.sam]);
    const tl = timeline(deps);
    const { el, heading } = story('rules', 'Stage 1', 'Rules catch the obvious', 'Already on. Free. Stays on your computer.', [
      h('p', { class: 'ob-badge' }, icon('check', 16), 'Nothing to set up'),
    ], f.el);
    const final = () => { f.flag('guru', 'crimson'); f.flag('farm', 'crimson'); f.fold('guru'); f.fold('farm'); };
    return {
      id: 'rules', title: 'Rules catch the obvious', next: 'Next', el, heading,
      enter() {
        if (deps.still) { final(); return; }
        tl.at(500, () => f.sweep());
        tl.at(820, () => f.flag('guru', 'crimson'));
        tl.at(1340, () => f.flag('farm', 'crimson'));
        tl.at(2300, () => f.fold('guru'));
        tl.at(2460, () => f.fold('farm'));
      },
      leave() { tl.clear(); },
    };
  }

  function ai(): Screen {
    const f = feed([POSTS.maya, POSTS.guru, POSTS.daily, POSTS.farm, POSTS.sam], { judge: true });
    f.fold('guru'); f.fold('farm');
    f.flag('guru', 'crimson'); f.flag('farm', 'crimson');
    const tl = timeline(deps);
    const { el, heading } = story('ai', 'Stage 2', 'An AI double-checks the unsure ones', 'Optional. Stays on your computer unless you pick cloud.', [block.el], f.el);
    const final = () => { f.flag('daily', 'bronze'); f.fold('daily'); };
    return {
      id: 'ai', title: 'An AI double-checks the unsure ones', next: 'Next', el, heading,
      enter() {
        seenAi = true;
        block.start();
        if (deps.still) { final(); return; }
        tl.at(500, () => f.flag('daily', 'bronze'));
        tl.at(1100, () => f.travel('daily', (fn, ms) => { tl.at(ms, fn); return 0; }));
        tl.at(3200, () => f.fold('daily'));
      },
      leave() { tl.clear(); block.stop(); },
    };
  }

  function you(): Screen {
    const note = h('span', { class: 'ob-learned', role: 'status' });
    const setPeek = (open: boolean) => {
      const c = f.card('daily');
      c.classList.toggle('peek', open);
      const strip = c.querySelector('.ob-folded');
      strip?.toggleAttribute('inert', open);
      peek.toggleAttribute('inert', !open);
      peek.setAttribute('aria-hidden', String(!open));
      (open ? notSlop : show).focus({ preventScroll: true });
    };
    const show = h('button', { type: 'button', class: 'ob-mini-btn', id: 'demo-show', onclick: () => setPeek(true) }, 'Show');
    const hide = h('button', { type: 'button', class: 'ob-mini-btn', id: 'demo-hide', onclick: () => setPeek(false) }, 'Hide again');
    const notSlop = h('button', { type: 'button', class: 'ob-mini-btn strong', id: 'demo-not-slop', onclick: () => {
      const c = f.card('daily');
      c.classList.remove('peek');
      peek.setAttribute('inert', '');
      peek.setAttribute('aria-hidden', 'true');
      f.unfold('daily');
      c.classList.add('kept');
      note.textContent = 'Got it. Bravest learns.';
      c.focus({ preventScroll: true });
    } }, 'Not slop');
    const peek = h('div', { class: 'ob-peek', inert: true, 'aria-hidden': 'true' },
      h('div', { class: 'ob-peek-row' }, hide, notSlop),
      h('p', { class: 'ob-peek-cap', text: 'You can only say Not slop after you’ve seen it.' }));
    const actions = h('span', { class: 'ob-folded-actions' }, show);
    const f = feed([POSTS.maya, POSTS.daily, POSTS.sam], { actions: { daily: actions } });
    f.flag('daily', 'bronze');
    f.fold('daily');
    f.card('daily').setAttribute('tabindex', '-1');
    f.card('daily').append(peek, note);
    f.el.removeAttribute('aria-hidden');
    f.el.setAttribute('aria-label', 'Try it');
    for (const c of f.el.querySelectorAll('.ob-post:not([data-id="daily"])')) c.setAttribute('aria-hidden', 'true');
    const swatch = (t: ThemeId, name: string, sub: string) => h('button', { type: 'button', role: 'radio', class: `ob-swatch sw-${t}`, 'data-theme-pick': t, 'aria-checked': String(root.dataset.theme === t), onclick: () => {
      applyTheme(t);
      void patch({ theme: t });
    } },
      h('span', { class: 'ob-swatch-art', 'aria-hidden': 'true' }, h('span', { class: 'sw-tile' }), h('span', { class: 'sw-line' }), h('span', { class: 'sw-line short' })),
      h('span', { class: 'ob-swatch-name', text: name }),
      h('span', { class: 'ob-swatch-sub', text: sub }));
    const themes = h('div', { class: 'ob-themes', role: 'radiogroup', 'aria-label': 'Look' },
      swatch('vellum', 'Vellum', 'Light'),
      swatch('spartan', 'Spartan', 'Dark'));
    const { el, heading } = story('you', 'Stage 3', 'You have the last word', 'Peek anytime. Tap “Not slop” to teach it.', [h('p', { class: 'ob-label', text: 'Pick a look' }), themes], f.el);
    return { id: 'you', title: 'You have the last word', next: 'Next', el, heading, enter() { void 0; }, leave() { void 0; } };
  }

  function finale(): Screen {
    const mark = helmet({ size: 112 });
    const heading = headline(null, 'You’re protected.', 'ob-h-hero');
    const sub = h('p', { class: 'ob-sub', id: 'done-sub', text: 'Bravest is on. Go enjoy the good stuff.' });
    const pin = h('aside', { class: 'ob-pin' },
      h('span', { class: 'ob-pin-arrow', 'aria-hidden': 'true' }),
      h('div', { class: 'ob-pin-bar', 'aria-hidden': 'true' },
        h('span', { class: 'ob-pin-key k1' }, icon('puzzle', 18)),
        h('span', { class: 'ob-pin-key k2' }, icon('pin', 18))),
      h('p', { class: 'ob-pin-text' }, 'Pin Bravest: click the ', h('b', { text: 'puzzle piece' }), ', then the ', h('b', { text: 'pin' }), '.'));
    const el = h('section', { class: 'screen ob-hero ob-done', 'data-screen': 'done' },
      h('div', { class: 'ob-mark' }, h('span', { class: 'ob-mark-glow', 'aria-hidden': 'true' }), h('span', { class: 'ob-ring', 'aria-hidden': 'true' }), mark),
      heading, sub);
    return {
      id: 'done', title: 'You’re protected', next: 'Start browsing', el, heading,
      enter() {
        doc.body.append(pin);
        if (!deps.still) setScan(mark, 'once');
      },
      leave() { pin.remove(); setScan(mark, false); },
    };
  }

  const builders = [welcome, rules, ai, you, finale];
  const cache: (Screen | null)[] = builders.map(() => null);

  function render(n: number, dir: 1 | -1) {
    const prev = current;
    if (prev) {
      prev.leave();
      if (leaving) leaving.remove();
      const old = prev.el;
      old.setAttribute('aria-hidden', 'true');
      old.setAttribute('inert', '');
      if (deps.still) old.remove();
      else {
        old.classList.remove('enter-fwd', 'enter-back');
        old.classList.add(dir > 0 ? 'leave-fwd' : 'leave-back');
        leaving = old;
        deps.later(() => { if (leaving === old) { old.remove(); leaving = null; } }, 240);
      }
    }
    const s = cache[n] ?? (cache[n] = builders[n]());
    s.el.removeAttribute('aria-hidden');
    s.el.removeAttribute('inert');
    s.el.classList.remove('leave-fwd', 'leave-back', 'enter-fwd', 'enter-back');
    if (!deps.still && prev) s.el.classList.add(dir > 0 ? 'enter-fwd' : 'enter-back');
    stage.append(s.el);
    current = s;
    index = n;
    root.dataset.step = String(n + 1);
    backBtn.hidden = n === 0;
    nextBtn.hidden = n === 0;
    skipBtn.hidden = n === TOTAL - 1;
    nextLabel.textContent = s.next;
    nextBtn.classList.toggle('finish', n === TOTAL - 1);
    dots.querySelectorAll('.ob-dot').forEach((d, i) => { d.classList.toggle('on', i === n); d.classList.toggle('past', i < n); });
    dots.setAttribute('aria-label', `Step ${n + 1} of ${TOTAL}`);
    announce.textContent = `Step ${n + 1} of ${TOTAL}: ${s.title}`;
    s.enter();
    s.heading.focus({ preventScroll: true });
  }

  function go(n: number) {
    const t = Math.max(0, Math.min(TOTAL - 1, n));
    if (t === index || done) return;
    const dir = t > index ? 1 : -1;
    if (index === 2 && dir > 0) settle();
    render(t, dir);
  }

  function next() { if (index === TOTAL - 1) void finish(); else go(index + 1); }
  function back() { go(index - 1); }

  let seenAi = false;
  function settle() {
    const pending = block.pending();
    if (pending) void patch({ engine: pending });
    else if (seenAi && block.choice() === 'rules') void patch({ engine: 'layer1' });
  }

  async function skip() {
    if (index === 2) settle();
    await patch({ onboardingDone: true });
    go(TOTAL - 1);
  }

  async function finish() {
    if (done) return;
    done = true;
    nextBtn.disabled = true;
    await patch({ onboardingDone: true });
    deps.close();
    deps.later(() => {
      const sub = doc.getElementById('done-sub');
      if (sub) sub.textContent = 'All set. You can close this tab.';
      nextLabel.textContent = 'All set';
    }, 350);
  }

  nextBtn.addEventListener('click', () => next());
  backBtn.addEventListener('click', () => back());
  skipBtn.addEventListener('click', () => void skip());

  doc.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement | null;
    const tag = t?.tagName ?? '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t?.isContentEditable) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); if (index < TOTAL - 1) next(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    else if (e.key === 'Escape') { if (index < TOTAL - 1) { e.preventDefault(); void skip(); } }
    else if (e.key === 'Enter') {
      if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY' || t?.getAttribute('role') === 'radio') return;
      e.preventDefault();
      next();
    }
  });

  const startParam = Number(params.get('step'));
  render(Number.isInteger(startParam) && startParam >= 1 && startParam <= TOTAL ? startParam - 1 : 0, 1);

  return { step: () => index + 1, go: (n) => go(n - 1), next, back, skip, finish, choice: () => block.choice(), provider: () => block.main(), ready };
}
