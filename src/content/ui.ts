import type { ThemeId } from '../shared/types';

const shadows = new WeakMap<Element, ShadowRoot>();

export function shadowOf(host: Element): ShadowRoot | undefined {
  return shadows.get(host);
}

export function makeHost(tag: string, css: string): { host: HTMLElement; root: ShadowRoot } {
  const host = document.createElement(tag);
  const root = host.attachShadow({ mode: 'closed' });
  shadows.set(host, root);
  adoptCss(root, css);
  return { host, root };
}

function adoptCss(root: ShadowRoot, css: string): void {
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    root.adoptedStyleSheets = [sheet];
    return;
  } catch {
    const style = document.createElement('style');
    style.textContent = css;
    root.appendChild(style);
  }
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { className?: string; text?: string; attrs?: Record<string, string> } = {},
  children: (Node | null | undefined)[] = [],
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (props.className) n.className = props.className;
  if (props.text !== undefined) n.textContent = props.text;
  if (props.attrs) for (const [k, v] of Object.entries(props.attrs)) n.setAttribute(k, v);
  for (const c of children) if (c) n.appendChild(c);
  return n;
}

export function button(label: string, className: string, onClick: (e: MouseEvent) => void, ariaLabel?: string): HTMLButtonElement {
  const b = el('button', { className, text: label, attrs: { type: 'button' } });
  if (ariaLabel) b.setAttribute('aria-label', ariaLabel);
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    onClick(e);
  });
  return b;
}

export function prefersReducedMotion(): boolean {
  try {
    return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function canAnimate(node: Element | null | undefined): boolean {
  return !!node && typeof (node as HTMLElement).animate === 'function' && !prefersReducedMotion();
}

export function parseColor(c: string): [number, number, number, number] | null {
  const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i.exec(c);
  if (!m) return null;
  let a = m[4] === undefined ? 1 : parseFloat(m[4]);
  if (m[4]?.endsWith('%')) a = a / 100;
  return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]), a];
}

export function luminance(r: number, g: number, b: number): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function themeFor(node: Element | null): 'dark' | 'light' {
  try {
    for (let n: Element | null = node; n; n = n.parentElement) {
      const c = parseColor(getComputedStyle(n).backgroundColor);
      if (c && c[3] >= 0.5) return luminance(c[0], c[1], c[2]) < 0.4 ? 'dark' : 'light';
    }
    const scheme = getComputedStyle(document.documentElement).colorScheme;
    if (scheme && /dark/.test(scheme) && !/light/.test(scheme)) return 'dark';
  } catch {
    return 'light';
  }
  return 'light';
}

export type Palette = 'day' | 'night';

export function paletteFor(theme: ThemeId | undefined, tone: 'dark' | 'light'): Palette {
  return theme === 'spartan' || tone === 'dark' ? 'night' : 'day';
}

export function applyTheme(host: HTMLElement, theme: ThemeId | undefined, tone: 'dark' | 'light'): void {
  host.setAttribute('data-theme', theme === 'spartan' ? 'spartan' : 'vellum');
  host.setAttribute('data-tone', tone);
  host.setAttribute('data-palette', paletteFor(theme, tone));
}

export const EASE = 'cubic-bezier(.2,.8,.2,1)';

export const TOKENS = `
:host {
  all: initial;
  --bv-paper: #F6F3EE;
  --bv-surface: #FFFFFF;
  --bv-raised: #FBF9F5;
  --bv-line: #E3DDD3;
  --bv-ink: #14110F;
  --bv-muted: #6A645B;
  --bv-signal: #B3202B;
  --bv-signal-fill: #C42531;
  --bv-bronze: #A8823F;
  --bv-primary: #14110F;
  --bv-primary-fg: #F6F3EE;
  --bv-hover: rgba(20, 17, 15, .05);
  --bv-press: rgba(20, 17, 15, .09);
  --bv-highlight: inset 0 1px 0 rgba(255, 255, 255, .9);
  --bv-shadow: 0 1px 2px rgba(64, 40, 16, .08), 0 8px 24px rgba(64, 40, 16, .06);
  --bv-shadow-lg: 0 2px 6px rgba(64, 40, 16, .08), 0 24px 60px rgba(64, 40, 16, .16);
  --bv-halo: rgba(196, 37, 49, .18);
  --bv-glow: rgba(168, 130, 63, .22);
  --bv-sheen: linear-gradient(180deg, rgba(255, 255, 255, .7), rgba(255, 255, 255, 0) 60%);
  --bv-scrim: rgba(28, 20, 12, .28);
  --bv-ease: cubic-bezier(.2, .8, .2, 1);
  --bv-font: Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --bv-mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  font-family: var(--bv-font);
  color: var(--bv-ink);
  -webkit-font-smoothing: antialiased;
}
:host([data-palette="night"]) {
  --bv-paper: #120E0C;
  --bv-surface: #18130F;
  --bv-raised: #1F1914;
  --bv-line: #2C231D;
  --bv-ink: #F3E9D8;
  --bv-muted: #A8998A;
  --bv-signal: #E0303A;
  --bv-signal-fill: #E0303A;
  --bv-bronze: #C9A15B;
  --bv-primary: #F3E9D8;
  --bv-primary-fg: #120E0C;
  --bv-hover: rgba(243, 233, 216, .06);
  --bv-press: rgba(243, 233, 216, .1);
  --bv-highlight: inset 0 1px 0 rgba(243, 233, 216, .07);
  --bv-shadow: 0 1px 2px rgba(0, 0, 0, .4), 0 0 0 1px rgba(201, 161, 91, .05), 0 10px 28px rgba(201, 161, 91, .08);
  --bv-shadow-lg: 0 2px 8px rgba(0, 0, 0, .5), 0 24px 60px rgba(0, 0, 0, .45), 0 0 48px rgba(201, 161, 91, .08);
  --bv-halo: rgba(224, 48, 58, .4);
  --bv-glow: rgba(201, 161, 91, .35);
  --bv-sheen: linear-gradient(180deg, rgba(243, 233, 216, .06), rgba(243, 233, 216, 0) 60%);
  --bv-scrim: rgba(0, 0, 0, .5);
}
*, *::before, *::after { box-sizing: border-box; }
button {
  position: relative;
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: .005em;
  height: 28px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--bv-muted);
  cursor: pointer;
  white-space: nowrap;
  -webkit-tap-highlight-color: transparent;
}
button::before { content: ""; position: absolute; inset: -6px -3px; }
button:hover { background: var(--bv-hover); color: var(--bv-ink); }
button:active { background: var(--bv-press); transform: scale(.97); }
button.primary {
  background: var(--bv-primary); color: var(--bv-primary-fg); border-color: var(--bv-primary);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .16), 0 1px 2px rgba(0, 0, 0, .12);
}
button.primary:hover { background: var(--bv-primary); color: var(--bv-primary-fg); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .16), 0 0 0 4px var(--bv-glow); }
button.quiet { color: var(--bv-muted); }
button:focus { outline: none; }
button:focus-visible { outline: 2px solid var(--bv-signal); outline-offset: 2px; box-shadow: 0 0 0 6px var(--bv-halo); }
.num { font-family: var(--bv-mono); font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
.mark { display: block; flex: none; overflow: visible; }
.mark .tile { filter: none; }
@media (prefers-reduced-motion: no-preference) {
  button { transition: background-color .18s var(--bv-ease), color .18s var(--bv-ease), box-shadow .2s var(--bv-ease), transform .16s var(--bv-ease); }
}
`;

const SVG_NS = 'http://www.w3.org/2000/svg';
export const HELMET_PATH = 'M64 12C39 12 20 31 20 58v48c0 4 3 7 7 7h19l3.6-26h28.8l3.6 26h19c4 0 7-3 7-7V58c0-27-19-46-44-46z';
export const VISOR_PATH = 'M31 53h66a7.5 7.5 0 0 1 0 15H74l-1.9 12h-16.2L54 68H31a7.5 7.5 0 0 1 0-15z';
let markSeq = 0;

function svgEl(tag: string, attrs: Record<string, string>, children: Element[] = []): SVGElement {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  for (const c of children) n.appendChild(c);
  return n;
}

export function helmet(size: number, label?: string): SVGSVGElement {
  const id = `bvm${++markSeq}`;
  const svg = svgEl('svg', { viewBox: '0 0 128 128', width: String(size), height: String(size), class: 'mark', focusable: 'false' }) as SVGSVGElement;
  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  } else svg.setAttribute('aria-hidden', 'true');
  const defs = svgEl('defs', {}, [
    svgEl('clipPath', { id: `${id}c` }, [svgEl('path', { d: VISOR_PATH })]),
    svgEl('linearGradient', { id: `${id}g`, x1: '0', y1: '0', x2: '1', y2: '0' }, [
      svgEl('stop', { offset: '0', 'stop-color': '#FFF6E5', 'stop-opacity': '0' }),
      svgEl('stop', { offset: '.5', 'stop-color': '#FFFFFF', 'stop-opacity': '1' }),
      svgEl('stop', { offset: '1', 'stop-color': '#FFF6E5', 'stop-opacity': '0' }),
    ]),
    svgEl('linearGradient', { id: `${id}t`, x1: '0', y1: '0', x2: '0', y2: '1' }, [
      svgEl('stop', { offset: '0', 'stop-color': '#C42531' }),
      svgEl('stop', { offset: '1', 'stop-color': '#A11C26' }),
    ]),
    svgEl('linearGradient', { id: `${id}v`, x1: '0', y1: '0', x2: '0', y2: '1' }, [
      svgEl('stop', { offset: '0', 'stop-color': '#F3E9D8' }),
      svgEl('stop', { offset: '1', 'stop-color': '#E2D3BB' }),
    ]),
  ]);
  svg.appendChild(defs);
  svg.appendChild(svgEl('rect', { class: 'tile', width: '128', height: '128', rx: '30', fill: `url(#${id}t)` }));
  svg.appendChild(svgEl('rect', { x: '1.5', y: '1.5', width: '125', height: '125', rx: '28.5', fill: 'none', stroke: 'rgba(255,255,255,.22)', 'stroke-width': '3' }));
  svg.appendChild(svgEl('path', { d: HELMET_PATH, fill: '#0E0B0A' }));
  svg.appendChild(svgEl('path', { class: 'visor', d: VISOR_PATH, fill: `url(#${id}v)` }));
  const sheen = svgEl('path', { class: 'sheen', d: 'M0 40h26l-14 52H-14z', fill: `url(#${id}g)`, opacity: '0' });
  svg.appendChild(svgEl('g', { 'clip-path': `url(#${id}c)` }, [sheen]));
  return svg;
}

export function visorScan(svg: Element | null | undefined, delay = 0): boolean {
  const sheen = svg?.querySelector('.sheen') as (SVGElement & { animate?: Element['animate'] }) | null;
  if (!sheen || typeof sheen.animate !== 'function' || prefersReducedMotion()) return false;
  try {
    sheen.animate(
      [
        { transform: 'translateX(4px)', opacity: 0 },
        { transform: 'translateX(30px)', opacity: 1, offset: 0.2 },
        { transform: 'translateX(96px)', opacity: 1, offset: 0.8 },
        { transform: 'translateX(122px)', opacity: 0 },
      ],
      { duration: 760, delay, easing: 'cubic-bezier(.45,.05,.25,1)', fill: 'none' },
    );
    const visor = svg?.querySelector('.visor') as (SVGElement & { animate?: Element['animate'] }) | null;
    visor?.animate?.(
      [{ filter: 'brightness(1)' }, { filter: 'brightness(1.12) drop-shadow(0 0 6px rgba(255,246,229,.9))', offset: 0.5 }, { filter: 'brightness(1)' }],
      { duration: 760, delay, easing: 'ease-out' },
    );
    return true;
  } catch {
    return false;
  }
}

export function piece(size: number): SVGSVGElement {
  const svg = svgEl('svg', { viewBox: '0 0 128 128', width: String(size), height: String(size), class: 'piece', 'aria-hidden': 'true', focusable: 'false' }) as SVGSVGElement;
  svg.appendChild(svgEl('rect', { width: '128', height: '128', rx: '30', fill: '#B3202B' }));
  svg.appendChild(svgEl('path', { d: HELMET_PATH, fill: '#0E0B0A' }));
  svg.appendChild(svgEl('path', { d: VISOR_PATH, fill: '#F3E9D8' }));
  return svg;
}
