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

export const TOKENS = `
:host {
  all: initial;
  --bv-bg: #ffffff;
  --bv-card: #f5f6f8;
  --bv-fg: #151922;
  --bv-muted: #5b6270;
  --bv-border: rgba(13, 15, 20, 0.12);
  --bv-accent: #FF5C35;
  --bv-accent-fg: #ffffff;
  --bv-mint: #16a34a;
  --bv-amber: #b45309;
  --bv-font: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --bv-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace;
  font-family: var(--bv-font);
  color: var(--bv-fg);
}
:host([data-theme="dark"]) {
  --bv-bg: #0D0F14;
  --bv-card: #151922;
  --bv-fg: #E8EAF0;
  --bv-muted: #9aa1ae;
  --bv-border: rgba(255, 255, 255, 0.10);
  --bv-mint: #22C55E;
  --bv-amber: #F59E0B;
}
button {
  font: inherit;
  font-size: 12px;
  line-height: 1;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid var(--bv-border);
  background: transparent;
  color: var(--bv-fg);
  cursor: pointer;
}
button:hover { border-color: var(--bv-accent); }
button.primary { background: var(--bv-accent); color: var(--bv-accent-fg); border-color: var(--bv-accent); }
button.good { color: var(--bv-mint); }
button:focus { outline: none; }
button:focus-visible { outline: 2px solid var(--bv-accent); outline-offset: 2px; }
.num { font-family: var(--bv-mono); font-variant-numeric: tabular-nums; }
@media (prefers-reduced-motion: no-preference) {
  button { transition: border-color .15s ease, background-color .15s ease; }
}
`;
