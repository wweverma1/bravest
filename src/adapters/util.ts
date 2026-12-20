import type { Adapter, ContentItem } from '../shared/types';

export interface BravestAdapter extends Adapter {
  collect?(root: ParentNode): Element[];
  page?(doc: Document, loc: { hostname: string; href: string }): { root: Element; item: Omit<ContentItem, 'hash'> } | null;
}

const SKIP_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'CANVAS', 'IFRAME', 'BRAVEST-STUB', 'BRAVEST-PILL', 'BRAVEST-BANNER']);

export function textOf(el: Element | null | undefined, max = 4000): string {
  if (!el) return '';
  const parts: string[] = [];
  let len = 0;
  const walk = (node: Node): boolean => {
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (c.nodeType === 3) {
        const t = c.nodeValue ?? '';
        if (t.trim()) {
          parts.push(t);
          len += t.length;
          if (len >= max * 2) return false;
        }
      } else if (c.nodeType === 1) {
        const tag = (c as Element).tagName.toUpperCase();
        if (SKIP_TEXT_TAGS.has(tag)) continue;
        parts.push(' ');
        if (!walk(c)) return false;
      }
    }
    return true;
  };
  walk(el);
  const out = parts.join('').replace(/\s+/g, ' ').trim();
  return out.length > max ? out.slice(0, max) : out;
}

const BLOCK_TAGS = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'TR', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'PRE', 'FIGCAPTION', 'TABLE', 'DL', 'DT', 'DD']);

export function rawTextOf(el: Element | null | undefined, opts: { max?: number; keepNewlines?: boolean } = {}): string {
  if (!el) return '';
  const max = opts.max ?? 4000;
  let out = '';
  const push = (s: string) => {
    out += s;
  };
  const walk = (node: Node): boolean => {
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (out.length > max * 2) return false;
      if (c.nodeType === 3) {
        let t = c.nodeValue ?? '';
        t = opts.keepNewlines || (c.parentElement && c.parentElement.closest('pre')) ? t.replace(/[ \t\f\r]+/g, ' ') : t.replace(/\s+/g, ' ');
        push(t);
      } else if (c.nodeType === 1) {
        const e = c as Element;
        const tag = e.tagName.toUpperCase();
        if (SKIP_TEXT_TAGS.has(tag)) continue;
        if (tag === 'BR') {
          push('\n');
          continue;
        }
        if (tag === 'IMG') {
          const alt = e.getAttribute('alt') ?? '';
          if (alt && [...alt].length <= 4 && /\p{Extended_Pictographic}/u.test(alt)) push(alt);
          continue;
        }
        const block = BLOCK_TAGS.has(tag);
        if (block) push('\n');
        if (!walk(e)) return false;
        if (block) push('\n');
      }
    }
    return true;
  };
  walk(el);
  const cleaned = out
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned.length > max ? cleaned.slice(0, max) : cleaned;
}

export function parseTime(v: string | null | undefined): number | undefined {
  if (!v) return undefined;
  const s = v.trim();
  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s);
    return s.length === 10 ? n * 1000 : n;
  }
  const fixed = s.replace(/(\.\d{3})\d+/, '$1').replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const t = Date.parse(fixed);
  return Number.isFinite(t) ? t : undefined;
}

export function timestampOf(el: Element, attrs: string[] = []): number | undefined {
  for (const a of attrs) {
    const t = parseTime(el.getAttribute(a));
    if (t !== undefined) return t;
  }
  const time = q(el, 'time[datetime]');
  return parseTime(time?.getAttribute('datetime'));
}

export function cap(s: string | undefined, n: number): string | undefined {
  if (!s) return undefined;
  const t = s.trim();
  if (!t) return undefined;
  return t.length > n ? t.slice(0, n) : t;
}

export function firstText(el: Element, selectors: string[], max = 400): string {
  for (const s of selectors) {
    const t = textOf(q(el, s), max);
    if (t) return t;
  }
  return '';
}

export function q(el: ParentNode, selector: string): Element | null {
  try { return el.querySelector(selector); } catch { return null; }
}

export function qa(el: ParentNode, selector: string): Element[] {
  try { return Array.from(el.querySelectorAll(selector)); } catch { return []; }
}

export function absUrl(href: string | null | undefined, base: string): string {
  if (!href) return '';
  try {
    const u = new URL(href, base);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    return u.href;
  } catch {
    return '';
  }
}

export function hostOf(url: string | null | undefined): string {
  if (!url) return '';
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; }
}

export function bareHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

export function sameSite(host: string, site: string): boolean {
  const h = bareHost(host);
  const s = bareHost(site);
  return h === s || h.endsWith('.' + s);
}

export function uniq<T>(xs: (T | null | undefined | '')[]): T[] {
  const out: T[] = [];
  const seen = new Set<T>();
  for (const x of xs) {
    if (x === null || x === undefined || x === '') continue;
    if (seen.has(x as T)) continue;
    seen.add(x as T);
    out.push(x as T);
  }
  return out;
}

export function imagesIn(el: Element, base: string, filter?: (url: string) => boolean, cap = 4): string[] {
  const urls: string[] = [];
  for (const img of qa(el, 'img, video[poster]')) {
    const raw = img.tagName === 'VIDEO' ? img.getAttribute('poster') : (img.getAttribute('src') || firstSrcset(img.getAttribute('srcset')));
    const u = absUrl(raw, base);
    if (!u) continue;
    if (filter && !filter(u)) continue;
    if (!urls.includes(u)) urls.push(u);
    if (urls.length >= cap) break;
  }
  return urls;
}

function firstSrcset(s: string | null): string {
  if (!s) return '';
  return s.split(',')[0]?.trim().split(/\s+/)[0] ?? '';
}

export function outermost(els: Element[]): Element[] {
  const set = new Set(els);
  return els.filter((el) => {
    for (let p = el.parentElement; p; p = p.parentElement) if (set.has(p)) return false;
    return true;
  });
}

export function opt(s: string | null | undefined): string | undefined {
  const t = (s ?? '').trim();
  return t ? t : undefined;
}

export function without(text: string, ...remove: (string | undefined)[]): string {
  let t = text;
  for (const r of remove) if (r && r.length > 2) t = t.split(r).join(' ');
  return t.replace(/\s+/g, ' ').trim();
}

export function hasShortLabel(el: Element, labels: string[], selector = 'span, div, p, a, badge-shape'): boolean {
  const want = new Set(labels.map((l) => l.toLowerCase()));
  for (const n of qa(el, selector)) {
    if (n.children.length > 1) continue;
    const t = (n.textContent ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
    if (t.length <= 24 && want.has(t)) return true;
  }
  return false;
}

export function handleFromHref(href: string | null | undefined): string {
  if (!href) return '';
  const m = /^\/?@([\w.-]+)/.exec(href.replace(/^https?:\/\/[^/]+/, ''));
  return m ? '@' + m[1] : '';
}

export const MAX_REPLIES = 6;
export const MAX_REPLY_CHARS = 300;

export function replyList(els: Iterable<Element | null | undefined>): string[] {
  const out: string[] = [];
  for (const e of els) {
    if (out.length >= MAX_REPLIES) break;
    const t = textOf(e, MAX_REPLY_CHARS);
    if (t) out.push(t);
  }
  return out;
}

export function pathOf(href: string): string {
  try {
    return new URL(href).pathname;
  } catch {
    return '';
  }
}
