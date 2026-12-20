import type { ContentItem, ItemKind } from '../shared/types';
import { labelsOf } from './labels';
import { BravestAdapter, absUrl, bareHost, cap, firstText, hostOf, imagesIn, opt, parseTime, q, qa, rawTextOf, textOf, timestampOf } from './util';

type Loc = { hostname: string; href: string };

export const MIN_TEXT = 140;
const PAGE_MIN = 1500;
const PAGE_SHARE = 0.6;

const BLOCK_SEL = [
  'article',
  '[role="article"]',
  '[itemtype*="Article"]',
  '[itemtype*="BlogPosting"]',
  '[itemtype*="Comment"]',
  '[itemtype*="Review"]',
  'section',
  'li',
  'div[class*="card"]', 'div[class*="Card"]',
  'div[class*="post"]', 'div[class*="Post"]',
  'div[class*="comment"]', 'div[class*="Comment"]',
  'div[class*="entry"]', 'div[class*="story"]', 'div[class*="Story"]',
].join(', ');

const SKIP_ANCESTOR = [
  'nav', 'header', 'footer', 'aside', 'form', 'pre', 'code', 'textarea', 'select', 'dialog',
  '[contenteditable=""]', '[contenteditable="true"]', '[contenteditable="plaintext-only"]',
  '[role="navigation"]', '[role="banner"]', '[role="contentinfo"]', '[role="search"]',
  '[role="dialog"]', '[role="complementary"]', '[role="menu"]', '[role="toolbar"]',
  '[aria-hidden="true"]', 'bravest-stub', 'bravest-pill', 'bravest-banner', 'bravest-panel',
].join(', ');

const NEVER = new Set(['HTML', 'BODY', 'MAIN', 'HEAD']);
const EDITABLE = 'textarea, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]), [contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';

export function eligible(el: Element): boolean {
  if (NEVER.has(el.tagName)) return false;
  if (el.closest(SKIP_ANCESTOR)) return false;
  if (el.matches('[role="main"]')) return false;
  if (q(el, EDITABLE)) return false;
  return true;
}

function paragraphClusters(root: ParentNode): Element[] {
  const byParent = new Map<Element, number>();
  for (const p of qa(root, 'p')) {
    const parent = p.parentElement;
    if (!parent || (p.textContent ?? '').length < 60) continue;
    byParent.set(parent, (byParent.get(parent) ?? 0) + 1);
  }
  return [...byParent].filter(([, n]) => n >= 3).map(([el]) => el);
}

function docOf(root: ParentNode): Document {
  return (root as Node).ownerDocument ?? (root as Document);
}

function bodyTextLength(root: ParentNode): number {
  const body = docOf(root).body;
  return body ? (body.textContent ?? '').length : 0;
}

function quickLength(el: Element): number {
  return (el.textContent ?? '').replace(/\s+/g, ' ').trim().length;
}

const CONTAINER_HINT = /(^|[\s_-])(comments|replies|thread|list|feed|grid|results|items|posts|stories|cards)($|[\s_-])/i;

function isContainerLike(el: Element): boolean {
  if (el.tagName === 'UL' || el.tagName === 'OL') return true;
  const role = el.getAttribute('role');
  if (role === 'feed' || role === 'list') return true;
  return CONTAINER_HINT.test(el.getAttribute('class') ?? '') || CONTAINER_HINT.test(el.id);
}

function nearestCandidateAncestor(el: Element, set: Set<Element>): Element | null {
  for (let p = el.parentElement; p; p = p.parentElement) if (set.has(p)) return p;
  return null;
}

function kindOf(el: Element): ItemKind {
  const it = el.getAttribute('itemtype') ?? '';
  const cls = el.getAttribute('class') ?? '';
  if (/Comment/.test(it) || /comment/i.test(cls)) return 'comment';
  if (el.tagName === 'ARTICLE' || /Article|BlogPosting/.test(it)) return 'article';
  if (/post/i.test(cls)) return 'post';
  return 'block';
}

export function selectCandidates(root: ParentNode, pageRoot?: Element | null): Element[] {
  const raw = new Set<Element>([...qa(root, BLOCK_SEL), ...paragraphClusters(root)]);
  const total = bodyTextLength(root);
  const lens = new Map<Element, number>();
  const ok: Element[] = [];
  for (const el of raw) {
    if (!eligible(el)) continue;
    if (pageRoot && (el === pageRoot || el.contains(pageRoot))) continue;
    if (pageRoot && pageRoot.contains(el) && kindOf(el) !== 'comment') continue;
    const len = quickLength(el);
    if (len < MIN_TEXT) continue;
    if (total > 0 && len >= PAGE_MIN && len / total >= PAGE_SHARE) continue;
    lens.set(el, len);
    ok.push(el);
  }
  const set = new Set(ok);
  const children = new Map<Element, Element[]>();
  for (const el of ok) {
    const parent = nearestCandidateAncestor(el, set);
    if (!parent) continue;
    const list = children.get(parent) ?? [];
    list.push(el);
    children.set(parent, list);
  }
  const containers = new Set<Element>();
  for (const [parent, kids] of children) {
    if (kids.length >= 2 || isContainerLike(parent)) containers.add(parent);
    else if ((lens.get(kids[0]) ?? 0) >= 0.85 * (lens.get(parent) ?? 1)) containers.add(parent);
  }
  const items = ok.filter((el) => !containers.has(el));
  const itemSet = new Set(items);
  const outer = items.filter((el) => {
    for (let p = el.parentElement; p; p = p.parentElement) if (itemSet.has(p)) return false;
    return true;
  });
  return outer.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
}

function authorOf(el: Element): string | undefined {
  return opt(firstText(el, ['[rel="author"]', '[itemprop="author"] [itemprop="name"]', '[itemprop="author"]', '[class*="author"]', '[class*="byline"]'], 100));
}

function contextOf(el: Element): string | undefined {
  const host = el.parentElement?.closest('article, [itemtype*="Article"], [itemtype*="BlogPosting"], main');
  if (!host) return undefined;
  const title = textOf(q(host, 'h1, h2'), 300);
  const first = textOf(q(host, 'p'), 700);
  return cap([title, first].filter(Boolean).join('\n'), 1000);
}

function extractBlock(el: Element, loc: Loc): Omit<ContentItem, 'hash'> | null {
  if (!eligible(el)) return null;
  const text = textOf(el, 4000);
  if (text.length < MIN_TEXT) return null;
  const heading = q(el, 'h1, h2, h3, h4, [role="heading"]');
  const title = opt(textOf(heading, 300));
  const link = heading?.closest('a[href]') ?? (heading ? q(heading, 'a[href]') : null) ?? q(el, 'a[href]');
  const url = opt(absUrl(link?.getAttribute('href'), loc.href));
  const lh = hostOf(url);
  const media = imagesIn(el, loc.href, undefined, 3);
  const kind = kindOf(el);
  return {
    kind,
    domain: loc.hostname,
    text,
    rawText: cap(rawTextOf(el), 4000),
    parentText: kind === 'comment' ? contextOf(el) : undefined,
    title,
    author: authorOf(el),
    url,
    linkDomain: lh && lh !== bareHost(loc.hostname) ? lh : undefined,
    timestamp: timestampOf(el),
    mediaUrls: media.length ? media : undefined,
    labels: labelsOf(el),
  };
}

export function detectPage(doc: Document, loc: Loc): { root: Element; item: Omit<ContentItem, 'hash'> } | null {
  if (!doc.body) return null;
  const meta = (sel: string) => doc.querySelector(sel)?.getAttribute('content') ?? '';
  const articles = qa(doc, 'article, [itemtype*="Article"], [itemtype*="BlogPosting"]').filter((a) => !a.closest(SKIP_ANCESTOR));
  const total = bodyTextLength(doc);
  let root: Element | null = null;
  for (const a of articles) {
    const len = textOf(a, 200000).length;
    if (len >= PAGE_MIN && total > 0 && len / total >= 0.45) {
      root = a;
      break;
    }
  }
  if (!root && /article/i.test(meta('meta[property="og:type"]'))) {
    const main = q(doc, 'main, [role="main"]');
    if (main && textOf(main, 200000).length >= PAGE_MIN) root = main;
  }
  if (!root) return null;
  const paraEls = qa(root, 'p').filter((p) => !p.closest('[class*="comment"], [itemtype*="Comment"]') && textOf(p, 3000).length > 40);
  if (paraEls.length < 3) return null;
  const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute('href');
  const ogImage = absUrl(meta('meta[property="og:image"]'), loc.href);
  return {
    root,
    item: {
      kind: 'article',
      domain: loc.hostname,
      text: paraEls.map((p) => textOf(p, 3000)).join('\n').slice(0, 6000),
      rawText: cap(paraEls.map((p) => rawTextOf(p)).join('\n\n'), 4000),
      title: opt(textOf(q(root, 'h1') ?? q(doc, 'h1'), 300)) ?? opt(doc.title),
      author: opt(meta('meta[name="author"]')) ?? authorOf(root),
      url: (canonical && absUrl(canonical, loc.href)) || loc.href.split('#')[0],
      timestamp: parseTime(meta('meta[property="article:published_time"]')) ?? timestampOf(root),
      mediaUrls: ogImage ? [ogImage] : undefined,
      labels: labelsOf(root),
    },
  };
}

let pageRootCache: { doc: Document; root: Element | null } | null = null;

export const generic: BravestAdapter = {
  id: 'generic',
  matches: () => true,
  itemSelector: BLOCK_SEL,
  collect(root) {
    const doc = docOf(root);
    const pr = pageRootCache && pageRootCache.doc === doc ? pageRootCache.root : null;
    return selectCandidates(root, pr);
  },
  page(doc, loc) {
    const res = detectPage(doc, loc);
    pageRootCache = { doc, root: res?.root ?? null };
    return res;
  },
  extract(el, loc) {
    return extractBlock(el, loc);
  },
};
