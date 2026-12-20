import type { ContentItem, Mode, Verdict } from '../shared/types';
import { TOKENS, button, el, makeHost, prefersReducedMotion, shadowOf, themeFor } from './ui';

export type Decision = 'slop' | 'not-slop';
export type VisualState = 'hidden' | 'shown' | 'peek';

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
}

export interface TreatmentHooks {
  onDecision(rec: TreatedRecord, decision: Decision): void;
  onChange(): void;
}

type SavedProp = { value: string; priority: string };
interface Applied {
  saved: Map<string, SavedProp>;
  listeners: [string, EventListener][];
  attr: string | null;
}

export const TREAT_ATTR = 'data-bravest-treat';
export const OK_ATTR = 'data-bravest-ok';
const DIM_OPACITY = '0.25';
export const HIGHLIGHT_MS = 1600;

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
:host { display: block !important; margin: 4px 0 !important; position: relative; z-index: 1; }
.bar {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  min-height: 32px; box-sizing: border-box; padding: 4px 6px 4px 10px;
  background: var(--bv-card); border: 1px solid var(--bv-border); border-left: 3px solid var(--bv-accent);
  border-radius: 10px; font-size: 12.5px; line-height: 1.3;
}
.brand { font-weight: 700; letter-spacing: .02em; color: var(--bv-accent); }
.dot { color: var(--bv-muted); }
.state { font-weight: 600; }
.why { color: var(--bv-muted); flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: help; }
.actions { display: flex; gap: 6px; margin-left: auto; }
`;

export const BANNER_CSS = `${TOKENS}
:host { position: fixed !important; top: 12px; left: 50%; transform: translateX(-50%); z-index: 2147483646; display: block; max-width: calc(100vw - 24px); }
.bar {
  display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 10px 12px 10px 14px;
  background: var(--bv-card); color: var(--bv-fg); border: 1px solid var(--bv-border); border-left: 4px solid var(--bv-accent);
  border-radius: 12px; box-shadow: 0 8px 30px rgba(0,0,0,.25); font-size: 13px;
}
.brand { font-weight: 700; color: var(--bv-accent); }
.why { color: var(--bv-muted); }
.actions { display: flex; gap: 6px; margin-left: auto; }
@media (prefers-reduced-motion: no-preference) {
  .bar { animation: bv-in .2s ease-out; }
  @keyframes bv-in { from { opacity: 0; transform: translateY(-6px); } to { opacity: 1; transform: none; } }
}
`;

export function pct(conf: number): string {
  return `${Math.round(Math.max(0, Math.min(1, conf)) * 100)}%`;
}

export function whyText(rec: Pick<TreatedRecord, 'verdict' | 'signals'>): string {
  const top = rec.signals.slice(0, 4).join(', ');
  return `Why: ${rec.verdict.shortLabel || rec.verdict.reasonCode}${top ? ` — signals: ${top}` : ''}`;
}

export class Treatments {
  private records = new Map<Element, TreatedRecord>();
  private applied = new Map<TreatedRecord, Applied>();
  private revealAllOn = false;

  constructor(private hooks: TreatmentHooks, private mode: Mode) {}

  get currentMode(): Mode {
    return this.mode;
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

  add(rec: TreatedRecord): boolean {
    const prev = this.records.get(rec.el);
    if (prev) {
      if (prev.hash === rec.hash) return false;
      this.remove(rec.el);
    }
    this.records.set(rec.el, rec);
    this.render(rec);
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
    this.render(rec);
    this.hooks.onChange();
  }

  hide(rec: TreatedRecord): void {
    if (rec.decision === 'not-slop') return;
    rec.state = 'hidden';
    this.render(rec);
    this.hooks.onChange();
  }

  peek(rec: TreatedRecord): void {
    rec.state = 'peek';
    this.render(rec);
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
    for (const r of this.records.values()) this.render(r);
    this.hooks.onChange();
  }

  setRevealAll(on: boolean): void {
    this.revealAllOn = on;
    for (const r of this.records.values()) {
      if (!on && r.state === 'peek') r.state = 'hidden';
      this.render(r);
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

  private render(rec: TreatedRecord): void {
    this.clear(rec);
    if (rec.decision === 'not-slop' || this.mode === 'off') return;
    if (rec.page) {
      if (rec.state === 'hidden' && !this.revealAllOn) this.mountBanner(rec);
      return;
    }
    const target = rec.target as HTMLElement;
    const ap: Applied = { saved: new Map(), listeners: [], attr: target.getAttribute(TREAT_ATTR) };
    this.applied.set(rec, ap);
    const visible = rec.state !== 'hidden' || this.revealAllOn;
    if (rec.state === 'peek') {
      this.setStyle(target, ap, 'outline', '2px solid #FF5C35');
      this.setStyle(target, ap, 'outline-offset', '2px');
      target.setAttribute(TREAT_ATTR, 'peek');
      if (this.mode === 'collapse') this.mountStub(rec, true);
      return;
    }
    if (visible) {
      target.setAttribute(TREAT_ATTR, 'shown');
      if (this.mode === 'collapse') this.mountStub(rec, true);
      return;
    }
    target.setAttribute(TREAT_ATTR, this.mode);
    if (this.mode === 'dim') {
      this.setStyle(target, ap, 'opacity', DIM_OPACITY);
      if (!prefersReducedMotion()) this.setStyle(target, ap, 'transition', 'opacity .2s ease');
      const on = () => target.style.setProperty('opacity', '1', 'important');
      const off = () => target.style.setProperty('opacity', DIM_OPACITY, 'important');
      for (const [ev, fn] of [['mouseenter', on], ['focusin', on], ['mouseleave', off], ['focusout', off]] as const) {
        target.addEventListener(ev, fn);
        ap.listeners.push([ev, fn]);
      }
    } else {
      this.setStyle(target, ap, 'display', 'none');
      if (this.mode === 'collapse') this.mountStub(rec, false);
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
    rec.stub?.remove();
    rec.stub = undefined;
    const ap = this.applied.get(rec);
    if (!ap) return;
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

  private mountStub(rec: TreatedRecord, shown: boolean): void {
    const { host, root } = makeHost('bravest-stub', STUB_CSS);
    host.setAttribute('data-theme', cachedTheme(rec.target.parentElement ?? rec.target));
    const slot = rec.target.getAttribute('slot');
    if (slot) host.setAttribute('slot', slot);
    const label = rec.verdict.shortLabel || 'AI slop';
    const why = el('span', { className: 'why', text: `(${label} · ${pct(rec.verdict.confidence)})`, attrs: { title: whyText(rec) } });
    const toggle = shown
      ? button('Hide', '', () => this.hide(rec), 'Hide this item again')
      : button('Show', 'primary', () => this.show(rec), `Show item hidden by Bravest: ${label}`);
    const ok = button('Not Slop', 'good', () => this.decide(rec, 'not-slop'), 'Not slop: show it and teach Bravest');
    const bar = el('div', { className: 'bar', attrs: { role: 'group', 'aria-label': `Bravest: ${shown ? 'shown' : 'collapsed'} item, ${label}` } }, [
      el('span', { className: 'brand', text: 'Bravest' }),
      el('span', { className: 'dot', text: '·' }),
      el('span', { className: 'state', text: shown ? 'Shown' : 'Collapsed' }),
      why,
      el('span', { className: 'actions' }, [toggle, ok]),
    ]);
    root.appendChild(bar);
    rec.target.parentNode?.insertBefore(host, rec.target);
    rec.stub = host;
  }

  private mountBanner(rec: TreatedRecord): void {
    const { host, root } = makeHost('bravest-banner', BANNER_CSS);
    host.setAttribute('data-theme', themeFor(document.body));
    host.setAttribute('role', 'region');
    host.setAttribute('aria-label', 'Bravest page warning');
    const label = rec.verdict.shortLabel || 'AI slop';
    const bar = el('div', { className: 'bar' }, [
      el('span', { className: 'brand', text: 'Bravest' }),
      el('span', { text: 'This page looks AI-generated' }),
      el('span', { className: 'why', text: `(${label} · ${pct(rec.verdict.confidence)})`, attrs: { title: whyText(rec) } }),
      el('span', { className: 'actions' }, [
        button('Dismiss', '', () => this.show(rec), 'Dismiss this warning'),
        button('Not Slop', 'good', () => this.decide(rec, 'not-slop'), 'Not slop: teach Bravest'),
      ]),
    ]);
    root.appendChild(bar);
    document.documentElement.appendChild(host);
    rec.stub = host;
  }
}

export function stubParts(stub: Element): { text: string; buttons: HTMLButtonElement[] } {
  const root = shadowOf(stub);
  if (!root) return { text: '', buttons: [] };
  const bar = root.querySelector('.bar');
  return {
    text: (bar?.textContent ?? '').replace(/\s+/g, ' ').trim(),
    buttons: Array.from(root.querySelectorAll('button')),
  };
}
