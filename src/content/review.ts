import type { ItemKind, ThemeId } from '../shared/types';
import type { Treatments, TreatedRecord } from './treatment';
import { pct, plainReason, whyText } from './treatment';
import { TOKENS, applyTheme, button, el, helmet, makeHost, themeFor, visorScan } from './ui';

const KIND_NAME: Record<ItemKind, string> = {
  post: 'Post',
  comment: 'Comment',
  video: 'Video',
  article: 'Article',
  'search-result': 'Result',
  image: 'Image',
  block: 'Block',
};

const PILL_CSS = `${TOKENS}
:host { position: fixed !important; right: 18px; bottom: 18px; z-index: 2147483645; display: block; }
.wrap { position: relative; display: inline-flex; align-items: center; }
.pill {
  display: inline-flex; align-items: center; gap: 9px; height: 44px; padding: 0 16px 0 8px;
  background: var(--bv-surface); background-image: var(--bv-sheen); color: var(--bv-ink);
  border: 1px solid var(--bv-line); border-radius: 999px; box-shadow: var(--bv-highlight), var(--bv-shadow-lg);
  font-size: 13px; font-weight: 600;
}
.pill::before { inset: -2px; }
.pill:hover { background: var(--bv-surface); background-image: var(--bv-sheen); color: var(--bv-ink); box-shadow: var(--bv-highlight), var(--bv-shadow-lg), 0 0 0 4px var(--bv-glow); }
.pill .mark { width: 28px; height: 28px; }
.label { white-space: nowrap; display: inline-flex; gap: 4px; align-items: baseline; }
.label .num { font-size: 13px; color: var(--bv-ink); }
.label .unit { color: var(--bv-muted); font-weight: 500; }
.x {
  position: absolute; top: -6px; right: -6px; width: 20px; height: 20px; padding: 0; border-radius: 999px;
  display: inline-flex; align-items: center; justify-content: center;
  background: var(--bv-surface); border: 1px solid var(--bv-line); color: var(--bv-muted); font-size: 12px; font-weight: 500;
  opacity: 0; pointer-events: none;
}
.x::before { inset: -6px; }
.wrap:hover .x, .x:focus-visible { opacity: 1; pointer-events: auto; }
:host([data-compact]) .pill { width: 44px; padding: 0; justify-content: center; }
:host([data-compact]) .label { display: none; }
:host([data-compact]) .wrap:hover .pill, :host([data-compact]) .pill:focus-visible { width: auto; padding: 0 16px 0 8px; justify-content: flex-start; }
:host([data-compact]) .wrap:hover .label, :host([data-compact]) .pill:focus-visible .label { display: inline-flex; }
@media (prefers-reduced-motion: no-preference) {
  .wrap { animation: bv-rise .26s var(--bv-ease) both; }
  .x { transition: opacity .16s var(--bv-ease); }
  .num.bump { animation: bv-bump .22s var(--bv-ease); }
  @keyframes bv-rise { from { opacity: 0; transform: translateY(10px) scale(.96); } to { opacity: 1; transform: none; } }
  @keyframes bv-bump { 40% { transform: translateY(-2px); color: var(--bv-signal); } }
}
`;

const PANEL_CSS = `${TOKENS}
:host { position: fixed !important; inset: 0; z-index: 2147483647; display: block; }
.scrim { position: absolute; inset: 0; background: var(--bv-scrim); backdrop-filter: blur(2px); }
.panel {
  position: absolute; top: 10px; right: 10px; bottom: 10px; width: min(420px, calc(100vw - 20px));
  display: flex; flex-direction: column; background: var(--bv-paper); color: var(--bv-ink);
  border: 1px solid var(--bv-line); border-radius: 20px; box-shadow: var(--bv-highlight), var(--bv-shadow-lg); font-size: 13px; overflow: hidden;
}
header { display: flex; align-items: center; gap: 12px; padding: 16px 12px 14px 18px; background-image: var(--bv-sheen); }
.htext { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
h2 { margin: 0; font-size: 16px; font-weight: 700; letter-spacing: -.01em; }
h2 .num { color: var(--bv-signal); font-size: 15px; }
.hint { color: var(--bv-muted); font-size: 12px; }
.tools { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 0 14px 12px 18px; border-bottom: 1px solid var(--bv-line); }
.tools .spacer { flex: 1; }
button[aria-pressed="true"] { background: var(--bv-primary); color: var(--bv-primary-fg); }
button.close { width: 36px; height: 36px; padding: 0; font-size: 18px; font-weight: 400; border-radius: 10px; }
ul { list-style: none; margin: 0; padding: 12px 12px 20px; overflow: auto; flex: 1; display: flex; flex-direction: column; gap: 8px; }
li {
  background: var(--bv-surface); border: 1px solid var(--bv-line); border-radius: 14px; padding: 12px 12px 10px 14px;
  box-shadow: var(--bv-highlight), var(--bv-shadow);
}
li.decided-not-slop { opacity: .62; box-shadow: none; }
.kicker { display: flex; align-items: center; gap: 8px; font-size: 11px; color: var(--bv-muted); text-transform: uppercase; letter-spacing: .06em; font-weight: 600; }
.kicker .num { margin-left: auto; color: var(--bv-bronze); text-transform: none; letter-spacing: 0; font-size: 11.5px; }
.title { margin-top: 6px; font-weight: 600; line-height: 1.35; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.snippet { color: var(--bv-muted); margin-top: 3px; line-height: 1.4; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.meta { margin-top: 8px; display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.verdict { font-weight: 600; color: var(--bv-signal); font-size: 12px; }
.chip { font-family: var(--bv-mono); font-size: 10.5px; padding: 3px 7px; border-radius: 6px; background: var(--bv-hover); color: var(--bv-muted); }
.more { margin-left: auto; font-size: 11px; color: var(--bv-muted); }
.more summary { cursor: pointer; list-style: none; padding: 2px 4px; border-radius: 6px; }
.more summary::-webkit-details-marker { display: none; }
.more summary:hover { color: var(--bv-ink); }
.more[open] { flex-basis: 100%; margin-left: 0; }
.more .chips { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 6px; }
button[aria-disabled="true"] { opacity: .45; cursor: not-allowed; }
button[aria-disabled="true"]:hover { background: transparent; color: var(--bv-muted); }
button[aria-disabled="true"]:active { transform: none; }
.kicker .conf { opacity: .7; }
.actions { display: flex; gap: 4px; margin-top: 10px; justify-content: flex-end; align-items: center; }
.actions button { height: 32px; }
.status { font-size: 12px; color: var(--bv-bronze); margin-right: auto; font-weight: 600; }
.empty { color: var(--bv-muted); padding: 40px 18px; text-align: center; display: flex; flex-direction: column; align-items: center; gap: 12px; }
@media (prefers-reduced-motion: no-preference) {
  .panel { animation: bv-slide .22s var(--bv-ease) both; }
  .scrim { animation: bv-fade .2s var(--bv-ease) both; }
  li { animation: bv-fade .2s var(--bv-ease) both; }
  @keyframes bv-slide { from { transform: translateX(28px); opacity: 0; } to { transform: none; opacity: 1; } }
  @keyframes bv-fade { from { opacity: 0; } to { opacity: 1; } }
}
`;

const COMPACT_AFTER_MS = 4000;
export const PILL_SCAN_GAP_MS = 4000;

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
  private lastCount = 0;
  private lastScan = -Infinity;
  private theme: ThemeId = 'vellum';
  private animatedOnce = false;
  scans = 0;

  constructor(private treatments: Treatments, private clock: () => number = () => Date.now()) {}

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.refresh();
  }

  setTheme(theme: ThemeId): void {
    if (theme === this.theme) return;
    this.theme = theme;
    if (this.pill) applyTheme(this.pill, theme, themeFor(document.body));
    if (this.panel) applyTheme(this.panel, theme, themeFor(document.body));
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
      applyTheme(host, this.theme, themeFor(document.body));
      this.pill = host;
      this.pillRoot = root;
      document.documentElement.appendChild(host);
      this.compactTimer = setTimeout(() => this.pill?.setAttribute('data-compact', ''), COMPACT_AFTER_MS);
      this.lastCount = 0;
    }
    const root = this.pillRoot!;
    const grew = n > this.lastCount;
    this.lastCount = n;
    const label = `${n} hidden`;
    let wrap = root.querySelector('.wrap');
    if (!wrap) {
      const open = el('button', { className: 'pill', attrs: { type: 'button', 'aria-haspopup': 'dialog' } }, [
        helmet(28),
        el('span', { className: 'label' }, [el('span', { className: 'num' }), document.createTextNode(' '), el('span', { className: 'unit', text: 'hidden' })]),
      ]);
      open.addEventListener('click', (e) => {
        e.preventDefault();
        this.open();
      });
      const close = button('×', 'x', () => {
        this.dismissed = true;
        this.unmountPill();
      }, 'Dismiss Bravest indicator for this page');
      wrap = el('div', { className: 'wrap' }, [open, close]);
      root.appendChild(wrap);
    }
    const open = wrap.querySelector('.pill')!;
    open.setAttribute('aria-label', `Bravest: ${label} on this page. Open review panel`);
    const num = wrap.querySelector('.label .num')!;
    if (num.textContent !== String(n)) {
      num.textContent = String(n);
      if (grew) {
        num.classList.remove('bump');
        void (num as HTMLElement).offsetWidth;
        num.classList.add('bump');
      }
    }
    if (grew) {
      const now = this.clock();
      if (now - this.lastScan >= PILL_SCAN_GAP_MS) {
        this.lastScan = now;
        this.scans++;
        visorScan(open.querySelector('svg'), 60);
      }
    }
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
    applyTheme(host, this.theme, themeFor(document.body));
    this.panel = host;
    this.panelRoot = root;
    this.animatedOnce = false;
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
    return this.panelRoot ? Array.from(this.panelRoot.querySelectorAll<HTMLElement>('button:not([disabled]), summary')) : [];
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
    const prevScroll = root.querySelector('ul')?.scrollTop ?? 0;
    root.querySelector('.scrim')?.remove();
    root.querySelector('.panel')?.remove();
    const recs = this.treatments.list();
    const active = recs.filter((r) => r.decision !== 'not-slop').length;
    const scrim = el('div', { className: 'scrim', attrs: { 'aria-hidden': 'true' } });
    scrim.addEventListener('click', () => this.close());
    const reveal = button(this.treatments.revealAll ? 'Revealed' : 'Reveal all', '', () => this.treatments.setRevealAll(!this.treatments.revealAll), 'Reveal all hidden items on this page');
    reveal.setAttribute('aria-pressed', String(this.treatments.revealAll));
    reveal.dataset.key = 'reveal-all';
    const closeBtn = button('×', 'close', () => this.close(), 'Close review panel');
    closeBtn.dataset.key = 'close';
    const list = el('ul', { attrs: { 'aria-label': 'Items Bravest hid on this page' } });
    for (const r of recs) list.appendChild(this.renderItem(r));
    const mark = helmet(36);
    const panel = el('div', { className: 'panel', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'bv-title' } }, [
      el('header', {}, [
        mark,
        el('div', { className: 'htext' }, [
          el('h2', { attrs: { id: 'bv-title' } }, [document.createTextNode('Review · '), el('span', { className: 'num', text: String(active) }), document.createTextNode(' hidden')]),
          el('span', { className: 'hint', text: 'Peek to check what Bravest hid.' }),
        ]),
        closeBtn,
      ]),
      el('div', { className: 'tools' }, [el('span', { className: 'spacer' }), reveal]),
      recs.length ? list : el('div', { className: 'empty' }, [helmet(48), el('span', { text: 'Nothing hidden on this page. Enjoy the humans.' })]),
    ]);
    if (this.animatedOnce) panel.style.animation = 'none';
    root.appendChild(scrim);
    root.appendChild(panel);
    if (this.animatedOnce) {
      scrim.style.animation = 'none';
      list.querySelectorAll('li').forEach((li) => ((li as HTMLElement).style.animation = 'none'));
    } else visorScan(mark, 120);
    this.animatedOnce = true;
    list.scrollTop = prevScroll;
    if (prevFocusKey) {
      const again = Array.from(root.querySelectorAll<HTMLElement>('[data-key]')).find((b) => b.dataset.key === prevFocusKey);
      (again ?? this.focusables()[0])?.focus();
    }
  }

  private renderItem(r: TreatedRecord): HTMLLIElement {
    const title = r.item.title || r.item.text.slice(0, 120) || r.item.url || 'Untitled item';
    const snippet = r.item.title ? r.item.text.replace(r.item.title, '').trim().slice(0, 200) : '';
    const chips = r.signals.slice(0, 5).map((s) => el('span', { className: 'chip', text: s }));
    const details = el('details', { className: 'more' }, [el('summary', { text: 'Details' }), el('div', { className: 'chips' }, chips)]);
    const actions: (HTMLElement | null)[] = [];
    const key = (k: string) => `${k}:${r.hash}:${this.treatments.list().indexOf(r)}`;
    if (r.decision !== 'not-slop') {
      if (r.decision === 'slop') actions.push(el('span', { className: 'status', text: 'Confirmed slop ✓' }));
      if (!r.pref) {
        const ready = !!r.seen;
        const notSlop = button('Not slop', 'quiet', () => {
          if (r.seen) this.treatments.decide(r, 'not-slop');
        }, ready ? `Not slop, show it: ${title}` : `Not slop is available after you peek: ${title}`);
        notSlop.dataset.key = key('notslop');
        if (!ready) {
          notSlop.setAttribute('aria-disabled', 'true');
          notSlop.title = 'Peek first';
        }
        actions.push(notSlop);
      }
      if (r.decision !== 'slop' && !r.pref) {
        const ok = button('Correct ✓', 'quiet', () => this.treatments.decide(r, 'slop'), `Confirm Bravest was right: ${title}`);
        ok.dataset.key = key('correct');
        actions.push(ok);
      }
      const peeking = r.state === 'peek' || r.state === 'shown';
      const peek = peeking
        ? button('Re-hide', '', () => this.treatments.hide(r), `Hide again: ${title}`)
        : button('Peek', 'primary', () => this.treatments.peek(r), `Peek at hidden item: ${title}`);
      peek.dataset.key = key('peek');
      actions.push(peek);
    } else {
      actions.push(el('span', { className: 'status', text: 'Marked not slop · restored' }));
    }
    const kind = r.page ? (r.item.kind === 'video' ? 'Video page' : 'Page') : KIND_NAME[r.item.kind] ?? 'Item';
    return el('li', { className: r.decision === 'not-slop' ? 'decided-not-slop' : '', attrs: { 'data-hash': r.hash } }, [
      el('div', { className: 'kicker' }, [el('span', { text: `${kind} · ${r.item.domain.replace(/^www\./, '')}` }), el('span', { className: 'num conf', text: pct(r.verdict.confidence), attrs: { title: whyText(r) } })]),
      el('div', { className: 'title', text: title }),
      snippet ? el('div', { className: 'snippet', text: snippet }) : null,
      el('div', { className: 'meta' }, [el('span', { className: 'verdict', text: plainReason(r) }), chips.length ? details : null]),
      el('div', { className: 'actions' }, actions),
    ]);
  }
}
