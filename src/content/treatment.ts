import type { ContentItem, Mode, PlaceholderStyle, ReasonCode, ThemeId, Verdict } from '../shared/types';
import { QuipBook, hash32 } from './quips';
import { PIECE, STACK_FOOTER, StackMotion, buildStack, stackHeight } from './stack';
import { TOKENS, applyTheme, button, canAnimate, el, helmet, makeHost, prefersReducedMotion, shadowOf, themeFor, visorScan } from './ui';

export type Decision = 'slop' | 'not-slop';
export type VisualState = 'hidden' | 'shown' | 'peek';
export type Motion = 'fold' | 'unfold' | 'none';
export type Placeholder = 'stack' | 'quip';

export interface TreatedRecord {
  el: Element;
  target: Element;
  hash: string;
  item: ContentItem;
  verdict: Verdict;
  signals: string[];
  ruleIds: string[];
  ts: number;
  page: boolean;
  state: VisualState;
  decision?: Decision;
  stub?: HTMLElement;
  pref?: 'ai-overview';
  quip?: string;
  quipFallback?: boolean;
  seen?: boolean;
  quiet?: boolean;
}

export interface TreatmentHooks {
  onDecision(rec: TreatedRecord, decision: Decision): void;
  onChange(): void;
}

export interface Appearance {
  theme: ThemeId;
  quipsInStubs: boolean;
  placeholder: PlaceholderStyle;
}

type SavedProp = { value: string; priority: string };
interface Applied {
  saved: Map<string, SavedProp>;
  listeners: [string, EventListener][];
  attr: string | null;
  anim?: Animation;
}

export const TREAT_ATTR = 'data-bravest-treat';
export const OK_ATTR = 'data-bravest-ok';
export const VARIANT_ATTR = 'data-variant';
export const DIM_OPACITY = '0.35';
const DIM_FILTER = 'grayscale(.65) saturate(.6)';
export const HIGHLIGHT_MS = 1600;
export const FOLD_MS = 220;
const PEEK_OUTLINE = '2px solid #C42531';
const EASE = 'cubic-bezier(.2,.8,.2,1)';

export const PLAIN_REASON: Record<ReasonCode, string> = {
  'rule-domain': 'from a known junk site',
  'rule-author': 'from a known spam account',
  'rule-pattern': 'full of AI filler words',
  'rule-template': 'looks copy-pasted from AI',
  'ai-label': 'labelled as made with AI',
  'template-opener': 'reads like a chatbot wrote it',
  'template-cadence': 'reads like a chatbot wrote it',
  'engagement-bait': 'just begging for likes',
  'low-density': 'lots of words, nothing said',
  'ai-voiceover': 'robot-voiced video',
  'model-judgement': 'looks made by AI',
  'user-override': 'you asked to hide this',
  'template-cluster': 'same post copy-pasted around',
  'ungrounded-reply': 'a generic reply, off topic',
  'author-history': 'this account posts lots of AI stuff',
  'lm-likelihood': 'reads like a machine wrote it',
  provenance: 'pasted straight from a chatbot',
  'paste-artifact': 'pasted straight from a chatbot',
  'crowd-callout': 'people here say it is AI',
  clean: 'looks made by AI',
};

export function plainReason(rec: Pick<TreatedRecord, 'verdict' | 'pref'>): string {
  if (rec.pref === 'ai-overview') return "Google's AI answer";
  return PLAIN_REASON[rec.verdict.reasonCode] ?? 'looks made by AI';
}

const themeCache = new Map<Element, 'dark' | 'light'>();
let themeCacheQueued = false;

function cachedTheme(node: Element): 'dark' | 'light' {
  const hit = themeCache.get(node);
  if (hit) return hit;
  const t = themeFor(node);
  themeCache.set(node, t);
  if (!themeCacheQueued) {
    themeCacheQueued = true;
    setTimeout(() => {
      themeCache.clear();
      themeCacheQueued = false;
    }, 0);
  }
  return t;
}

export const STUB_CSS = `${TOKENS}
:host { display: block !important; margin: 6px 0 !important; position: relative; z-index: 1; container-type: inline-size; }
.bar {
  position: relative; display: flex; align-items: center; gap: 10px;
  min-height: 40px; padding: 4px 4px 4px 10px;
  background: var(--bv-surface); background-image: var(--bv-sheen);
  border: 1px solid var(--bv-line); border-radius: 12px;
  box-shadow: var(--bv-highlight), var(--bv-shadow);
  font-size: 13px; line-height: 1.3; color: var(--bv-ink);
}
.markwrap { position: relative; display: inline-flex; flex: none; border-radius: 6px; }
.markwrap::after { content: ""; position: absolute; inset: -3px; border-radius: 8px; opacity: 0; pointer-events: none; }
.text { flex: 1 1 auto; min-width: 0; display: flex; align-items: baseline; gap: 6px; overflow: hidden; white-space: nowrap; }
.lead { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
.lead.quip { font-style: oblique 7deg; font-weight: 500; letter-spacing: -.003em; }
.sep { flex: none; color: var(--bv-muted); opacity: .6; }
.reason { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--bv-signal); font-weight: 550; }
.lead.quip ~ .reason { color: var(--bv-muted); font-weight: 450; }
.conf { flex: none; font-size: 11px; color: var(--bv-muted); opacity: 0; }
:host(:hover) .conf, :host(:focus-within) .conf { opacity: .85; }
.actions { display: inline-flex; align-items: center; gap: 2px; flex: none; margin-left: auto; }
button.primary { height: 32px; padding: 0 16px; }
@container (max-width: 380px) { .reason, .sep { display: none; } }

:host([data-variant="shown"]) { margin: 6px 0 0 !important; }
:host([data-variant="shown"]) .bar {
  min-height: 34px; padding: 2px 3px 2px 10px; border-radius: 10px 10px 4px 4px; border-bottom-color: transparent;
  background: var(--bv-raised); box-shadow: var(--bv-highlight); font-size: 12px; color: var(--bv-muted);
}
:host([data-variant="shown"]) .lead { color: var(--bv-muted); font-weight: 500; }
:host([data-variant="shown"]) .reason { color: var(--bv-ink); font-weight: 500; }
:host([data-variant="shown"]) button { height: 28px; }
:host([data-variant="shown"]) button.primary { padding: 0 12px; }

.card {
  position: relative; border: 1px solid var(--bv-line); border-radius: 14px; overflow: hidden;
  background: var(--bv-surface); box-shadow: var(--bv-highlight), var(--bv-shadow);
}
.stage { position: relative; overflow: hidden; background: linear-gradient(180deg, var(--bv-paper), var(--bv-surface)); }
:host([data-palette="night"]) .stage { background: radial-gradient(70% 55% at 50% 118%, rgba(201, 161, 91, .16), transparent 70%), linear-gradient(180deg, var(--bv-paper), var(--bv-surface)); }
.stage::after { content: ""; position: absolute; left: 12%; right: 12%; bottom: 7px; height: 1px; background: linear-gradient(90deg, transparent, var(--bv-line) 25%, var(--bv-line) 75%, transparent); }
.p { position: absolute; width: ${PIECE}px; height: ${PIECE}px; opacity: .85; filter: drop-shadow(0 1px 1.5px rgba(64, 20, 16, .16)); }
.live .p { opacity: 0; }
.p svg { display: block; }
.live { position: absolute; inset: 0; display: none; }
:host([data-live]) .live { display: block; }
:host([data-live]) .pile { display: none; }
.sweep { position: absolute; left: 50%; width: 40px; height: ${PIECE + 6}px; opacity: 0; pointer-events: none; background: linear-gradient(90deg, transparent, rgba(255, 246, 229, .85), transparent); }
:host([data-palette="night"]) .sweep { background: linear-gradient(90deg, transparent, rgba(232, 190, 120, .55), transparent); mix-blend-mode: screen; }
.card .bar { border: 0; border-radius: 0; box-shadow: none; background: transparent; min-height: ${STACK_FOOTER}px; }

:host([data-variant="seam"]) { margin: 2px 0 !important; }
.seam { position: relative; height: 6px; display: flex; align-items: center; cursor: pointer; }
.seam::before { content: ""; position: absolute; left: 14px; right: 0; top: 50%; height: 1px; background: linear-gradient(90deg, var(--bv-line), transparent 85%); }
.dot { position: relative; width: 6px; height: 6px; margin-left: 4px; border-radius: 2px; background: var(--bv-signal-fill); box-shadow: 0 0 0 2px var(--bv-surface), 0 0 8px var(--bv-halo); }
.drawer { display: grid; grid-template-rows: 0fr; }
.drawer > .inner { overflow: hidden; min-height: 0; padding: 0 2px; }
.drawer .bar { margin: 4px 0; }
:host([data-open]) .drawer { grid-template-rows: 1fr; }
:host([data-open]) .seam { opacity: 0; height: 0; }

:host([data-variant="badge"]) { display: contents !important; }
button.badge {
  position: absolute; z-index: 3; margin: 8px 0 0 8px; height: 30px; padding: 0 12px 0 4px; gap: 7px;
  display: inline-flex; align-items: center; border-radius: 999px;
  background: var(--bv-surface); border: 1px solid var(--bv-line); color: var(--bv-ink);
  box-shadow: var(--bv-highlight), var(--bv-shadow); font-size: 12px; font-weight: 600;
}
button.badge::before { inset: -8px; }

@media (prefers-reduced-motion: no-preference) {
  .conf { transition: opacity .18s var(--bv-ease); }
  :host([data-land]) .bar, :host([data-land]) .card { animation: bv-land ${FOLD_MS}ms var(--bv-ease) both; }
  :host([data-land]) .markwrap::after { animation: bv-halo 900ms var(--bv-ease) 120ms both; }
  :host([data-variant="shown"][data-land]) .bar { animation: bv-attach .2s var(--bv-ease) both; }
  .drawer { transition: grid-template-rows .2s var(--bv-ease); }
  .seam { transition: opacity .16s var(--bv-ease), height .2s var(--bv-ease); }
  button.badge { animation: bv-pop .22s var(--bv-ease) both; }
  @keyframes bv-land { from { opacity: 0; transform: translateY(6px) scale(.985); } to { opacity: 1; transform: none; } }
  @keyframes bv-attach { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
  @keyframes bv-halo { 0% { opacity: 0; box-shadow: 0 0 0 0 var(--bv-halo); } 35% { opacity: 1; box-shadow: 0 0 0 4px var(--bv-halo); } 100% { opacity: 0; box-shadow: 0 0 0 8px transparent; } }
  @keyframes bv-pop { from { opacity: 0; transform: scale(.9); } to { opacity: 1; transform: none; } }
}
`;

export const BANNER_CSS = `${TOKENS}
:host { position: fixed !important; top: 14px; left: 50%; transform: translateX(-50%); z-index: 2147483646; display: block; width: max-content; max-width: min(560px, calc(100vw - 24px)); }
.card {
  position: relative; display: flex; align-items: center; gap: 12px; padding: 8px 8px 8px 10px;
  background: var(--bv-surface); background-image: var(--bv-sheen); color: var(--bv-ink);
  border: 1px solid var(--bv-line); border-radius: 16px; box-shadow: var(--bv-highlight), var(--bv-shadow-lg);
}
.card::before { content: ""; position: absolute; left: 18px; right: 18px; top: -1px; height: 1px; background: linear-gradient(90deg, transparent, var(--bv-signal), transparent); opacity: .55; }
.text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1 1 auto; }
.title { font-size: 13.5px; font-weight: 650; letter-spacing: -.005em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sub { display: flex; gap: 6px; align-items: baseline; min-width: 0; font-size: 12px; white-space: nowrap; overflow: hidden; }
.reason { color: var(--bv-signal); font-weight: 550; overflow: hidden; text-overflow: ellipsis; }
.conf { color: var(--bv-muted); font-size: 11px; opacity: 0; }
:host(:hover) .conf, :host(:focus-within) .conf { opacity: .85; }
.actions { display: inline-flex; gap: 2px; flex: none; }
button { height: 36px; padding: 0 16px; }
.sep { color: var(--bv-muted); opacity: .6; }
.lead { color: var(--bv-muted); font-weight: 500; }
:host([data-variant="slim"]) { top: 10px; }
:host([data-variant="slim"]) .card { gap: 8px; padding: 4px 4px 4px 8px; border-radius: 12px; box-shadow: var(--bv-highlight), var(--bv-shadow); }
:host([data-variant="slim"]) .card::before { display: none; }
:host([data-variant="slim"]) button { height: 30px; padding: 0 12px; }
:host([data-variant="slim"]) button.x { width: 30px; padding: 0; font-size: 16px; font-weight: 400; }
@media (prefers-reduced-motion: no-preference) {
  :host([data-variant="slim"]) .card { animation: bv-drop .2s var(--bv-ease) both; }
}
@media (prefers-reduced-motion: no-preference) {
  .conf { transition: opacity .18s var(--bv-ease); }
  .card { animation: bv-drop .26s var(--bv-ease) both; }
  @keyframes bv-drop { from { opacity: 0; transform: translateY(-10px) scale(.98); } to { opacity: 1; transform: none; } }
}
`;

export function pct(conf: number): string {
  return `${Math.round(Math.max(0, Math.min(1, conf)) * 100)}%`;
}

export function whyText(rec: Pick<TreatedRecord, 'verdict' | 'signals'>): string {
  const top = rec.signals.slice(0, 4).join(', ');
  return `Why: ${rec.verdict.shortLabel || rec.verdict.reasonCode} · ${pct(rec.verdict.confidence)} sure${top ? ` · signals: ${top}` : ''}`;
}

function inView(r: { top: number; bottom: number; height: number }): boolean {
  const vh = window.innerHeight || document.documentElement.clientHeight || 0;
  return r.height > 0 && r.bottom > 0 && r.top < vh && r.height < vh * 2;
}

function rectOf(t: Element): DOMRect | null {
  try {
    return t.getBoundingClientRect();
  } catch {
    return null;
  }
}

export class Treatments {
  private records = new Map<Element, TreatedRecord>();
  private applied = new Map<TreatedRecord, Applied>();
  private rects = new WeakMap<Element, DOMRect>();
  private revealAllOn = false;
  private look: Appearance;
  private motion = new StackMotion();
  readonly quips: QuipBook;

  constructor(private hooks: TreatmentHooks, private mode: Mode, look: Partial<Appearance> = {}, quips?: QuipBook) {
    this.look = { theme: look.theme ?? 'vellum', quipsInStubs: look.quipsInStubs ?? true, placeholder: look.placeholder ?? 'mix' };
    this.quips = quips ?? new QuipBook();
    this.quips.onLoad(() => this.refreshQuips());
  }

  get currentMode(): Mode {
    return this.mode;
  }

  get appearance(): Appearance {
    return { ...this.look };
  }

  get revealAll(): boolean {
    return this.revealAllOn;
  }

  list(): TreatedRecord[] {
    return [...this.records.values()];
  }

  active(): TreatedRecord[] {
    return this.list().filter((r) => r.decision !== 'not-slop');
  }

  byHash(hash: string): TreatedRecord[] {
    return this.list().filter((r) => r.hash === hash);
  }

  forElement(e: Element): TreatedRecord | undefined {
    return this.records.get(e);
  }

  prime(targets: Element[]): void {
    if (this.mode !== 'collapse') return;
    for (const t of targets) {
      if (this.rects.has(t)) continue;
      const r = rectOf(t);
      if (r) this.rects.set(t, r);
    }
  }

  add(rec: TreatedRecord): boolean {
    const prev = this.records.get(rec.el);
    if (prev) {
      if (prev.hash === rec.hash) return false;
      this.remove(rec.el);
    }
    this.records.set(rec.el, rec);
    this.render(rec, 'fold');
    this.hooks.onChange();
    return true;
  }

  pruneDisconnected(): void {
    let changed = false;
    for (const [e, rec] of this.records) {
      if (e.isConnected || (rec.page && rec.stub?.isConnected)) continue;
      this.clear(rec);
      this.records.delete(e);
      changed = true;
    }
    if (changed) this.hooks.onChange();
  }

  remove(e: Element): void {
    const rec = this.records.get(e);
    if (!rec) return;
    this.clear(rec);
    this.records.delete(e);
    this.hooks.onChange();
  }

  show(rec: TreatedRecord): void {
    rec.state = 'shown';
    rec.seen = true;
    this.render(rec, 'unfold');
    this.hooks.onChange();
  }

  hide(rec: TreatedRecord): void {
    if (rec.decision === 'not-slop') return;
    rec.state = 'hidden';
    this.render(rec, 'fold');
    this.hooks.onChange();
  }

  peek(rec: TreatedRecord): void {
    rec.state = 'peek';
    rec.seen = true;
    this.render(rec, 'none');
    const target = rec.page ? rec.el : rec.target;
    if (!rec.page) {
      setTimeout(() => {
        const ap = this.applied.get(rec);
        if (rec.state !== 'peek' || !ap) return;
        this.restoreProps(rec.target as HTMLElement, ap, ['outline', 'outline-offset']);
      }, HIGHLIGHT_MS);
    }
    try {
      (target as HTMLElement).scrollIntoView?.({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    } catch {
      (target as HTMLElement).scrollIntoView?.();
    }
    this.hooks.onChange();
  }

  decide(rec: TreatedRecord, decision: Decision): void {
    rec.decision = decision;
    if (decision === 'not-slop') {
      this.clear(rec);
      rec.state = 'shown';
      rec.el.setAttribute(OK_ATTR, rec.hash);
    }
    this.hooks.onDecision(rec, decision);
    this.hooks.onChange();
  }

  setMode(mode: Mode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    for (const r of this.records.values()) this.render(r, 'none');
    this.hooks.onChange();
  }

  setAppearance(next: Partial<Appearance>): void {
    const merged: Appearance = { ...this.look, ...next };
    if (merged.theme === this.look.theme && merged.quipsInStubs === this.look.quipsInStubs && merged.placeholder === this.look.placeholder) return;
    this.look = merged;
    for (const r of this.records.values()) if (r.stub) this.render(r, 'none');
  }

  setRevealAll(on: boolean): void {
    this.revealAllOn = on;
    for (const r of this.records.values()) {
      if (on) r.seen = true;
      if (!on && r.state === 'peek') r.state = 'hidden';
      this.render(r, 'none');
    }
    this.hooks.onChange();
  }

  revertAll(): void {
    for (const r of this.records.values()) this.clear(r);
    this.records.clear();
    this.applied.clear();
    this.revealAllOn = false;
    this.hooks.onChange();
  }

  placeholderFor(rec: TreatedRecord, contentHeight: number): Placeholder {
    const style = this.look.placeholder;
    if (style === 'quip') return 'quip';
    if (style === 'mix' && hash32(rec.hash) % 4 === 0) return 'quip';
    return stackHeight(contentHeight) ? 'stack' : 'quip';
  }

  quipFor(rec: TreatedRecord): string | null {
    if (!this.look.quipsInStubs) return null;
    if (!rec.quip || (rec.quipFallback && this.quips.loaded)) {
      rec.quip = this.quips.pick(rec.hash);
      rec.quipFallback = !this.quips.loaded;
    }
    return rec.quip;
  }

  isAnimating(rec: TreatedRecord): boolean {
    return !!rec.stub && this.motion.isPlaying(rec.stub);
  }

  private refreshQuips(): void {
    for (const rec of this.records.values()) {
      if (!rec.quipFallback || !rec.stub) continue;
      const span = shadowOf(rec.stub)?.querySelector('[data-quip]');
      if (!span) continue;
      const q = this.quipFor(rec);
      if (q) span.textContent = q;
    }
  }

  private render(rec: TreatedRecord, motion: Motion): void {
    const target = rec.target as HTMLElement;
    const primed = this.rects.get(target) ?? null;
    if (primed) this.rects.delete(target);
    const wasHidden = rec.stub?.getAttribute('data-state') === 'hidden';
    const wasHeight = wasHidden ? Number(rec.stub?.getAttribute('data-h') ?? 0) : 0;
    this.clear(rec);
    if (rec.decision === 'not-slop' || this.mode === 'off') return;
    if (rec.page) {
      if (rec.state === 'hidden' && !this.revealAllOn) this.mountBanner(rec);
      else if (!rec.quiet) this.mountPageBar(rec);
      return;
    }
    const ap: Applied = { saved: new Map(), listeners: [], attr: target.getAttribute(TREAT_ATTR) };
    this.applied.set(rec, ap);
    const visible = rec.state !== 'hidden' || this.revealAllOn;
    if (visible) {
      if (rec.state === 'peek') {
        this.setStyle(target, ap, 'outline', PEEK_OUTLINE);
        this.setStyle(target, ap, 'outline-offset', '3px');
      }
      target.setAttribute(TREAT_ATTR, rec.state === 'peek' ? 'peek' : 'shown');
      this.mountShown(rec, motion === 'unfold');
      if (motion === 'unfold') this.unfold(target, ap);
      return;
    }
    target.setAttribute(TREAT_ATTR, this.mode);
    if (this.mode === 'dim') {
      this.setStyle(target, ap, 'opacity', DIM_OPACITY);
      this.setStyle(target, ap, 'filter', DIM_FILTER);
      if (!prefersReducedMotion()) this.setStyle(target, ap, 'transition', `opacity .2s ${EASE}, filter .2s ${EASE}`);
      const on = () => {
        target.style.setProperty('opacity', '1', 'important');
        target.style.setProperty('filter', 'none', 'important');
      };
      const off = () => {
        target.style.setProperty('opacity', DIM_OPACITY, 'important');
        target.style.setProperty('filter', DIM_FILTER, 'important');
      };
      for (const [ev, fn] of [['mouseenter', on], ['focusin', on], ['mouseleave', off], ['focusout', off]] as const) {
        target.addEventListener(ev, fn);
        ap.listeners.push([ev, fn]);
      }
      this.mountBadge(rec);
      return;
    }
    const rect = this.mode === 'collapse' && !wasHeight ? primed ?? rectOf(target) : primed;
    const height = wasHeight || rect?.height || 0;
    const animated = motion === 'fold' && this.fold(target, ap, rect);
    if (!animated) this.setStyle(target, ap, 'display', 'none');
    if (this.mode === 'collapse') this.mountPlaceholder(rec, height, animated);
    else this.mountSeam(rec);
  }

  private fold(target: HTMLElement, ap: Applied, rect: DOMRect | null): boolean {
    if (!rect || !canAnimate(target) || !inView(rect)) return false;
    const cs = getComputedStyle(target);
    try {
      const anim = target.animate(
        [
          {
            height: `${rect.height}px`, opacity: 1, overflow: 'hidden', boxSizing: 'border-box',
            paddingTop: cs.paddingTop, paddingBottom: cs.paddingBottom, marginTop: cs.marginTop, marginBottom: cs.marginBottom, transform: 'none',
          },
          { opacity: 0.25, offset: 0.6 },
          {
            height: '0px', opacity: 0, overflow: 'hidden', boxSizing: 'border-box',
            paddingTop: '0px', paddingBottom: '0px', marginTop: '0px', marginBottom: '0px', transform: 'translateY(-6px) scale(.99)',
          },
        ],
        { duration: FOLD_MS, easing: EASE, fill: 'forwards' },
      );
      ap.anim = anim;
      anim.onfinish = () => {
        if (ap.anim !== anim) return;
        this.setStyle(target, ap, 'display', 'none');
        ap.anim = undefined;
        anim.cancel();
      };
      return true;
    } catch {
      return false;
    }
  }

  private unfold(target: HTMLElement, ap: Applied): void {
    if (!canAnimate(target)) return;
    const rect = rectOf(target);
    if (!rect || !inView(rect)) return;
    try {
      const anim = target.animate(
        [
          { height: '0px', opacity: 0, overflow: 'hidden', boxSizing: 'border-box', transform: 'translateY(-4px)' },
          { opacity: 0.4, offset: 0.4 },
          { height: `${rect.height}px`, opacity: 1, overflow: 'hidden', boxSizing: 'border-box', transform: 'none' },
        ],
        { duration: FOLD_MS, easing: EASE },
      );
      ap.anim = anim;
      anim.onfinish = () => {
        if (ap.anim === anim) ap.anim = undefined;
      };
    } catch {
      return;
    }
  }

  private setStyle(t: HTMLElement, ap: Applied, prop: string, value: string): void {
    if (!t.style) return;
    if (!ap.saved.has(prop)) ap.saved.set(prop, { value: t.style.getPropertyValue(prop), priority: t.style.getPropertyPriority(prop) });
    t.style.setProperty(prop, value, 'important');
  }

  private restoreProps(t: HTMLElement, ap: Applied, props: string[]): void {
    for (const prop of props) {
      const saved = ap.saved.get(prop);
      if (!saved) continue;
      if (saved.value) t.style.setProperty(prop, saved.value, saved.priority);
      else t.style.removeProperty(prop);
      ap.saved.delete(prop);
    }
  }

  private clear(rec: TreatedRecord): void {
    if (rec.stub) {
      this.motion.remove(rec.stub);
      rec.stub.remove();
    }
    rec.stub = undefined;
    const ap = this.applied.get(rec);
    if (!ap) return;
    const anim = ap.anim;
    ap.anim = undefined;
    try {
      anim?.cancel();
    } catch {
      ap.anim = undefined;
    }
    const t = rec.target as HTMLElement;
    for (const [prop, { value, priority }] of ap.saved) {
      if (value) t.style.setProperty(prop, value, priority);
      else t.style.removeProperty(prop);
    }
    if (t.getAttribute('style') === '') t.removeAttribute('style');
    for (const [ev, fn] of ap.listeners) t.removeEventListener(ev, fn);
    t.removeAttribute(TREAT_ATTR);
    this.applied.delete(rec);
  }

  private host(rec: TreatedRecord, variant: string): { host: HTMLElement; root: ShadowRoot } {
    const made = makeHost('bravest-stub', STUB_CSS);
    applyTheme(made.host, this.look.theme, cachedTheme(rec.target.parentElement ?? rec.target));
    made.host.setAttribute(VARIANT_ATTR, variant);
    const slot = rec.target.getAttribute('slot');
    if (slot) made.host.setAttribute('slot', slot);
    return made;
  }

  private insert(rec: TreatedRecord, host: HTMLElement): void {
    rec.target.parentNode?.insertBefore(host, rec.target);
    rec.stub = host;
  }

  private hiddenBar(rec: TreatedRecord, withQuip: boolean, markSize = 20): HTMLElement {
    const reason = plainReason(rec);
    const quip = withQuip ? this.quipFor(rec) : null;
    const lead = el('span', { className: quip ? 'lead quip' : 'lead', text: quip ?? 'Bravest hid this' });
    if (quip) lead.setAttribute('data-quip', '');
    const show = button('Show', 'primary', () => this.show(rec), `Show it. Bravest hid this: ${reason}`);
    return el('div', { className: 'bar', attrs: { role: 'group', 'aria-label': `Bravest hid this: ${reason}`, title: whyText(rec) } }, [
      el('span', { className: 'markwrap' }, [helmet(markSize)]),
      el('span', { className: 'text' }, [
        lead,
        el('span', { className: 'sep', text: '·', attrs: { 'aria-hidden': 'true' } }),
        el('span', { className: 'reason', text: reason }),
        rec.pref ? null : el('span', { className: 'conf num', text: pct(rec.verdict.confidence) }),
      ]),
      el('span', { className: 'actions' }, [show]),
    ]);
  }

  private mountPlaceholder(rec: TreatedRecord, contentHeight: number, land: boolean): void {
    const kind = this.placeholderFor(rec, contentHeight);
    const { host, root } = this.host(rec, kind);
    host.setAttribute('data-state', 'hidden');
    if (contentHeight > 0) host.setAttribute('data-h', String(Math.round(contentHeight)));
    let mark: Element | null;
    if (kind === 'stack') {
      const total = stackHeight(contentHeight);
      const { stage, anims } = buildStack(total - STACK_FOOTER, rec.hash);
      stage.style.height = `${total - STACK_FOOTER}px`;
      const bar = this.hiddenBar(rec, false, 18);
      root.appendChild(el('div', { className: 'card' }, [stage, bar]));
      mark = bar.querySelector('svg');
      this.insert(rec, host);
      this.motion.add(host, anims);
    } else {
      const bar = this.hiddenBar(rec, true);
      root.appendChild(bar);
      mark = bar.querySelector('svg');
      this.insert(rec, host);
    }
    if (land && !prefersReducedMotion()) {
      host.setAttribute('data-land', '');
      visorScan(mark, 140);
    }
  }

  private mountShown(rec: TreatedRecord, land: boolean): void {
    const { host, root } = this.host(rec, 'shown');
    host.setAttribute('data-state', 'shown');
    const reason = plainReason(rec);
    const again = button('Hide again', '', () => this.hide(rec), 'Hide this again');
    const ok = rec.pref ? null : button('Not slop', 'primary', () => this.decide(rec, 'not-slop'), 'Not slop: keep it shown and teach Bravest');
    root.appendChild(
      el('div', { className: 'bar', attrs: { role: 'group', 'aria-label': `Hidden by Bravest: ${reason}`, title: whyText(rec) } }, [
        el('span', { className: 'markwrap' }, [helmet(16)]),
        el('span', { className: 'text' }, [
          el('span', { className: 'lead', text: 'Hidden by Bravest' }),
          el('span', { className: 'sep', text: '·', attrs: { 'aria-hidden': 'true' } }),
          el('span', { className: 'reason', text: reason }),
        ]),
        el('span', { className: 'actions' }, [again, ok]),
      ]),
    );
    if (land && !prefersReducedMotion()) host.setAttribute('data-land', '');
    this.insert(rec, host);
  }

  private mountSeam(rec: TreatedRecord): void {
    const { host, root } = this.host(rec, 'seam');
    host.setAttribute('data-state', 'hidden');
    const seam = el('div', { className: 'seam', attrs: { 'aria-hidden': 'true', title: `Bravest hid something here: ${plainReason(rec)}` } }, [el('span', { className: 'dot' })]);
    const drawer = el('div', { className: 'drawer' }, [el('div', { className: 'inner' }, [this.hiddenBar(rec, false)])]);
    const open = () => host.setAttribute('data-open', '');
    const close = () => host.removeAttribute('data-open');
    seam.addEventListener('click', open);
    host.addEventListener('mouseenter', open);
    host.addEventListener('mouseleave', () => {
      if (!root.activeElement) close();
    });
    root.addEventListener('focusin', open);
    root.addEventListener('focusout', (e) => {
      const next = (e as FocusEvent).relatedTarget as Node | null;
      if (!next || !root.contains(next)) close();
    });
    root.appendChild(seam);
    root.appendChild(drawer);
    this.insert(rec, host);
  }

  private mountBadge(rec: TreatedRecord): void {
    const { host, root } = this.host(rec, 'badge');
    const reason = plainReason(rec);
    const b = button('', 'badge', () => this.show(rec), `Bravest faded this: ${reason}. Show it`);
    b.title = `Bravest faded this · ${reason}`;
    b.appendChild(helmet(22));
    b.appendChild(el('span', { text: 'Show' }));
    root.appendChild(b);
    this.insert(rec, host);
  }

  private mountBanner(rec: TreatedRecord): void {
    const { host, root } = makeHost('bravest-banner', BANNER_CSS);
    applyTheme(host, this.look.theme, themeFor(document.body));
    host.setAttribute('role', 'region');
    host.setAttribute('aria-label', 'Bravest page warning');
    const reason = plainReason(rec);
    const noun = rec.item.kind === 'video' ? 'video' : 'page';
    const mark = helmet(32);
    const card = el('div', { className: 'card', attrs: { title: whyText(rec) } }, [
      mark,
      el('div', { className: 'text' }, [
        el('span', { className: 'title', text: `This ${noun} looks made by AI` }),
        el('span', { className: 'sub' }, [el('span', { className: 'reason', text: reason }), el('span', { className: 'conf num', text: pct(rec.verdict.confidence) })]),
      ]),
      el('span', { className: 'actions' }, [button('Got it', 'primary', () => this.show(rec), 'Close this note and keep reading')]),
    ]);
    root.appendChild(card);
    document.documentElement.appendChild(host);
    visorScan(mark, 200);
    rec.stub = host;
  }

  private mountPageBar(rec: TreatedRecord): void {
    const { host, root } = makeHost('bravest-banner', BANNER_CSS);
    applyTheme(host, this.look.theme, themeFor(document.body));
    host.setAttribute('data-variant', 'slim');
    host.setAttribute('role', 'region');
    host.setAttribute('aria-label', 'Bravest note about this page');
    const reason = plainReason(rec);
    const close = button('×', 'x', () => {
      rec.quiet = true;
      this.render(rec, 'none');
      this.hooks.onChange();
    }, 'Close this note');
    const ok = button('Not slop', 'primary', () => this.decide(rec, 'not-slop'), 'Not slop: teach Bravest this page is fine');
    root.appendChild(
      el('div', { className: 'card', attrs: { title: whyText(rec) } }, [
        helmet(18),
        el('div', { className: 'text' }, [
          el('span', { className: 'sub' }, [el('span', { className: 'lead', text: 'Flagged by Bravest' }), el('span', { className: 'sep', text: '·', attrs: { 'aria-hidden': 'true' } }), el('span', { className: 'reason', text: reason })]),
        ]),
        el('span', { className: 'actions' }, [ok, close]),
      ]),
    );
    document.documentElement.appendChild(host);
    rec.stub = host;
  }
}

export function pageBarParts(): { host: Element | null; text: string; buttons: HTMLButtonElement[] } {
  const host = document.querySelector('bravest-banner[data-variant="slim"]');
  const root = host ? shadowOf(host) : undefined;
  return {
    host,
    text: (root?.querySelector('.card')?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    buttons: root ? Array.from(root.querySelectorAll('button')) : [],
  };
}

export function stubParts(stub: Element): { text: string; buttons: HTMLButtonElement[] } {
  const root = shadowOf(stub);
  if (!root) return { text: '', buttons: [] };
  const bar = root.querySelector('.bar, .card, .badge');
  return {
    text: (bar?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    buttons: Array.from(root.querySelectorAll('button')),
  };
}
