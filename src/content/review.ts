import type { ItemKind } from '../shared/types';
import type { Treatments, TreatedRecord } from './treatment';
import { pct } from './treatment';
import { TOKENS, button, el, makeHost, themeFor } from './ui';

const KIND_ICON: Record<ItemKind, string> = {
  post: '▤',
  comment: '❝',
  video: '▶',
  article: '¶',
  'search-result': '⌕',
  image: '▨',
  block: '▦',
};

const PILL_CSS = `${TOKENS}
:host { position: fixed !important; right: 16px; bottom: 16px; z-index: 2147483645; display: block; }
.pill {
  display: inline-flex; align-items: center; gap: 8px; height: 34px; padding: 0 12px 0 10px;
  background: var(--bv-card); color: var(--bv-fg); border: 1px solid var(--bv-border); border-radius: 999px;
  box-shadow: 0 6px 24px rgba(0,0,0,.22); font-size: 12.5px; cursor: pointer;
}
.shield { width: 14px; height: 14px; border-radius: 4px 4px 7px 7px; background: var(--bv-accent); flex: none; }
.label { white-space: nowrap; }
.brand { font-weight: 700; }
.x { border: none; padding: 2px 4px; color: var(--bv-muted); font-size: 14px; }
:host([data-compact]) .pill { width: 34px; padding: 0; justify-content: center; }
:host([data-compact]) .label, :host([data-compact]) .x { display: none; }
:host([data-compact]) .pill:hover .label, :host([data-compact]) .pill:focus-visible .label { display: inline; }
:host([data-compact]) .pill:hover, :host([data-compact]) .pill:focus-visible { width: auto; padding: 0 12px 0 10px; }
.pill { font: inherit; font-size: 12.5px; }
@media (prefers-reduced-motion: no-preference) {
  .pill { transition: width .2s ease, padding .2s ease; }
}
`;

const PANEL_CSS = `${TOKENS}
:host { position: fixed !important; inset: 0; z-index: 2147483647; display: block; }
.scrim { position: absolute; inset: 0; background: rgba(0,0,0,.28); }
.panel {
  position: absolute; top: 0; right: 0; bottom: 0; width: min(420px, 100vw); box-sizing: border-box;
  display: flex; flex-direction: column; background: var(--bv-bg); color: var(--bv-fg);
  border-left: 1px solid var(--bv-border); box-shadow: -12px 0 40px rgba(0,0,0,.3); font-size: 13px;
}
header { display: flex; align-items: center; gap: 8px; padding: 14px 14px 10px; border-bottom: 1px solid var(--bv-border); }
h2 { margin: 0; font-size: 15px; flex: 1; }
h2 .brand { color: var(--bv-accent); }
.tools { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--bv-border); }
.hint { color: var(--bv-muted); font-size: 12px; }
button[aria-pressed="true"] { background: var(--bv-accent); color: var(--bv-accent-fg); border-color: var(--bv-accent); }
ul { list-style: none; margin: 0; padding: 8px 10px 16px; overflow: auto; flex: 1; }
li { background: var(--bv-card); border: 1px solid var(--bv-border); border-radius: 12px; padding: 10px 12px; margin: 0 0 8px; }
li.decided-not-slop { opacity: .6; }
.row { display: flex; gap: 8px; align-items: flex-start; }
.icon { width: 20px; flex: none; text-align: center; color: var(--bv-accent); font-size: 14px; }
.main { flex: 1; min-width: 0; }
.title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.snippet { color: var(--bv-muted); margin-top: 2px; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.meta { margin-top: 6px; display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.verdict { color: var(--bv-amber); font-weight: 600; }
.chip { font-family: var(--bv-mono); font-size: 10.5px; padding: 2px 6px; border-radius: 6px; border: 1px solid var(--bv-border); color: var(--bv-muted); }
.actions { display: flex; gap: 6px; margin-top: 8px; flex-wrap: wrap; }
.status { font-size: 11.5px; color: var(--bv-mint); align-self: center; }
.empty { color: var(--bv-muted); padding: 24px 14px; text-align: center; }
@media (prefers-reduced-motion: no-preference) {
  .panel { animation: bv-slide .18s ease-out; }
  @keyframes bv-slide { from { transform: translateX(24px); opacity: 0; } to { transform: none; opacity: 1; } }
}
`;

const COMPACT_AFTER_MS = 4000;

export class ReviewUI {
  private pill: HTMLElement | null = null;
  private pillRoot: ShadowRoot | null = null;
  private panel: HTMLElement | null = null;
  private panelRoot: ShadowRoot | null = null;
  private dismissed = false;
  private enabled = true;
  private compactTimer: ReturnType<typeof setTimeout> | undefined;
  private lastFocus: Element | null = null;
  private renderQueued = false;

  constructor(private treatments: Treatments) {}

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.refresh();
  }

  isOpen(): boolean {
    return !!this.panel;
  }

  hiddenCount(): number {
    return this.treatments.active().length;
  }

  refresh(): void {
    if (this.renderQueued) return;
    this.renderQueued = true;
    queueMicrotask(() => {
      this.renderQueued = false;
      this.renderNow();
    });
  }

  renderNow(): void {
    const n = this.hiddenCount();
    if (!this.enabled || this.dismissed || n === 0) this.unmountPill();
    else this.mountPill(n);
    if (this.panel) this.renderPanel();
  }

  destroy(): void {
    this.close();
    this.unmountPill();
  }

  private mountPill(n: number): void {
    if (!this.pill) {
      const { host, root } = makeHost('bravest-pill', PILL_CSS);
      host.setAttribute('data-theme', themeFor(document.body));
      this.pill = host;
      this.pillRoot = root;
      document.documentElement.appendChild(host);
      this.compactTimer = setTimeout(() => this.pill?.setAttribute('data-compact', ''), COMPACT_AFTER_MS);
    }
    const root = this.pillRoot!;
    root.querySelector('.wrap')?.remove();
    const label = `${n} hidden`;
    const open = el('button', { className: 'pill', attrs: { type: 'button', 'aria-label': `Bravest: ${label} on this page. Open review panel`, 'aria-haspopup': 'dialog' } }, [
      el('span', { className: 'shield', attrs: { 'aria-hidden': 'true' } }),
      el('span', { className: 'label' }, [el('span', { className: 'brand', text: 'Bravest' }), document.createTextNode(' · '), el('span', { className: 'num', text: String(n) }), document.createTextNode(' hidden')]),
    ]);
    open.addEventListener('click', (e) => {
      e.preventDefault();
      this.open();
    });
    const close = button('×', 'x', () => {
      this.dismissed = true;
      this.unmountPill();
    }, 'Dismiss Bravest indicator for this page');
    root.appendChild(el('div', { className: 'wrap' }, [open, close]));
  }

  private unmountPill(): void {
    if (this.compactTimer) clearTimeout(this.compactTimer);
    this.compactTimer = undefined;
    this.pill?.remove();
    this.pill = null;
    this.pillRoot = null;
  }

  open(): void {
    if (this.panel) {
      this.focusFirst();
      return;
    }
    this.lastFocus = document.activeElement;
    const { host, root } = makeHost('bravest-panel', PANEL_CSS);
    host.setAttribute('data-theme', themeFor(document.body));
    this.panel = host;
    this.panelRoot = root;
    document.documentElement.appendChild(host);
    this.renderPanel();
    root.addEventListener('keydown', (e) => this.onKey(e as KeyboardEvent));
    this.focusFirst();
  }

  close(): void {
    if (!this.panel) return;
    this.panel.remove();
    this.panel = null;
    this.panelRoot = null;
    for (const r of this.treatments.list()) if (r.state === 'peek') this.treatments.hide(r);
    const f = this.lastFocus as HTMLElement | null;
    this.lastFocus = null;
    if (f && f.isConnected && typeof f.focus === 'function') f.focus();
  }

  private focusables(): HTMLElement[] {
    return this.panelRoot ? Array.from(this.panelRoot.querySelectorAll<HTMLElement>('button:not([disabled])')) : [];
  }

  private focusFirst(): void {
    const f = this.focusables();
    (f[1] ?? f[0])?.focus();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
      return;
    }
    if (e.key !== 'Tab') return;
    const f = this.focusables();
    if (!f.length) return;
    const active = this.panelRoot?.activeElement as HTMLElement | null;
    const i = active ? f.indexOf(active) : -1;
    e.preventDefault();
    const next = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i === -1 || i === f.length - 1 ? 0 : i + 1);
    f[next].focus();
  }

  private renderPanel(): void {
    const root = this.panelRoot;
    if (!root) return;
    const prevFocusKey = (root.activeElement as HTMLElement | null)?.dataset?.key;
    root.querySelector('.scrim')?.remove();
    root.querySelector('.panel')?.remove();
    const recs = this.treatments.list();
    const active = recs.filter((r) => r.decision !== 'not-slop').length;
    const scrim = el('div', { className: 'scrim', attrs: { 'aria-hidden': 'true' } });
    scrim.addEventListener('click', () => this.close());
    const reveal = button(this.treatments.revealAll ? 'Revealed' : 'Reveal all', '', () => this.treatments.setRevealAll(!this.treatments.revealAll), 'Reveal all hidden items on this page');
    reveal.setAttribute('aria-pressed', String(this.treatments.revealAll));
    reveal.dataset.key = 'reveal-all';
    const closeBtn = button('Close', '', () => this.close(), 'Close review panel');
    closeBtn.dataset.key = 'close';
    const list = el('ul', { attrs: { 'aria-label': 'Items Bravest hid on this page' } });
    for (const r of recs) list.appendChild(this.renderItem(r));
    const panel = el('div', { className: 'panel', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'bv-title' } }, [
      el('header', {}, [
        el('h2', { attrs: { id: 'bv-title' } }, [el('span', { className: 'brand', text: 'Bravest' }), document.createTextNode(' · Review '), el('span', { className: 'num', text: String(active) }), document.createTextNode(' hidden')]),
        closeBtn,
      ]),
      el('div', { className: 'tools' }, [el('span', { className: 'hint', text: 'Peek, confirm, or correct. Corrections improve filters for everyone.' }), reveal]),
      recs.length ? list : el('p', { className: 'empty', text: 'Nothing hidden on this page.' }),
    ]);
    root.appendChild(scrim);
    root.appendChild(panel);
    if (prevFocusKey) {
      const again = Array.from(root.querySelectorAll<HTMLElement>('[data-key]')).find((b) => b.dataset.key === prevFocusKey);
      (again ?? this.focusables()[0])?.focus();
    }
  }

  private renderItem(r: TreatedRecord): HTMLLIElement {
    const title = r.item.title || r.item.text.slice(0, 120) || r.item.url || 'Untitled item';
    const snippet = r.item.title ? r.item.text.replace(r.item.title, '').trim().slice(0, 200) : '';
    const chips = r.signals.slice(0, 5).map((s) => el('span', { className: 'chip', text: s }));
    const actions: HTMLElement[] = [];
    const key = (k: string) => `${k}:${r.hash}:${this.treatments.list().indexOf(r)}`;
    if (r.decision !== 'not-slop') {
      const peeking = r.state === 'peek' || r.state === 'shown';
      const peek = peeking
        ? button('Re-hide', '', () => this.treatments.hide(r), `Hide again: ${title}`)
        : button('Peek', '', () => this.treatments.peek(r), `Peek at hidden item: ${title}`);
      peek.dataset.key = key('peek');
      actions.push(peek);
      if (r.decision === 'slop') {
        actions.push(el('span', { className: 'status', text: 'Confirmed slop ✓' }));
      } else {
        const ok = button('Correct ✓', '', () => this.treatments.decide(r, 'slop'), `Confirm Bravest was right: ${title}`);
        ok.dataset.key = key('correct');
        actions.push(ok);
      }
      const notSlop = button('Not Slop', 'good', () => this.treatments.decide(r, 'not-slop'), `Not slop, show it: ${title}`);
      notSlop.dataset.key = key('notslop');
      actions.push(notSlop);
    } else {
      actions.push(el('span', { className: 'status', text: 'Marked not slop · restored' }));
    }
    return el('li', { className: r.decision === 'not-slop' ? 'decided-not-slop' : '', attrs: { 'data-hash': r.hash } }, [
      el('div', { className: 'row' }, [
        el('span', { className: 'icon', text: r.page ? '¶' : KIND_ICON[r.item.kind] ?? '▦', attrs: { 'aria-label': r.item.kind, role: 'img' } }),
        el('div', { className: 'main' }, [
          el('div', { className: 'title', text: title }),
          snippet ? el('div', { className: 'snippet', text: snippet }) : null,
          el('div', { className: 'meta' }, [
            el('span', { className: 'verdict', text: r.verdict.shortLabel || r.verdict.reasonCode }),
            el('span', { className: 'num', text: pct(r.verdict.confidence) }),
            ...chips,
          ]),
          el('div', { className: 'actions' }, actions),
        ]),
      ]),
    ]);
  }
}

