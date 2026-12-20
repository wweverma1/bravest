import type { ContentItem } from '../shared/types';
import { labelsOf } from './labels';
import { BravestAdapter, absUrl, cap, firstText, handleFromHref, imagesIn, opt, outermost, q, qa, rawTextOf, sameSite, textOf, timestampOf } from './util';

type Loc = { hostname: string; href: string };

function storyLink(el: Element): Element | null {
  for (const a of qa(el, 'a[href]')) {
    const h = a.getAttribute('href') ?? '';
    if (/-[0-9a-f]{10,12}(?:[?#]|$)/.test(h) || /\/p\/[0-9a-f]{10,12}/.test(h)) return a;
  }
  return null;
}

function feedSnippet(el: Element): string {
  let best = '';
  for (const n of qa(el, 'h3, p')) {
    const a = n.closest('a[href]');
    if (a && /\/@[\w.-]+\/?(?:[?#]|$)/.test(a.getAttribute('href') ?? '')) continue;
    const t = textOf(n, 600);
    if (t.length > best.length) best = t;
  }
  return best;
}

export function isStoryArticle(el: Element): boolean {
  return !!q(el, 'h1') && qa(el, 'p').length >= 3;
}

function extractArticle(el: Element, loc: Loc): Omit<ContentItem, 'hash'> | null {
  if (el.closest('form, [contenteditable="true"]')) return null;
  const story = isStoryArticle(el);
  const title = opt(firstText(el, story ? ['h1', '[data-testid="storyTitle"]'] : ['h2', 'h3', 'h1'], 300));
  const blocks = story ? qa(el, 'p, h2, h3, li, blockquote') : [];
  const text = story
    ? blocks.map((p) => textOf(p, 2000)).filter(Boolean).join('\n').slice(0, 6000)
    : feedSnippet(el);
  if (!title && !text) return null;
  const authorA = q(el, 'a[href^="/@"], a[href*="medium.com/@"], a[data-testid="authorName"]') ?? q(el, 'a[rel="author"]');
  const authorId = opt(handleFromHref(authorA?.getAttribute('href')))?.toLowerCase();
  const author = opt(textOf(q(el, '[data-testid="authorName"]') ?? authorA, 100)) ?? authorId;
  const link = storyLink(el);
  const media = imagesIn(el, loc.href, (u) => /miro\.medium\.com/.test(u) && !/resize:fill:(?:20|24|32|40|48|64|88):/.test(u), 3);
  const raw = story ? blocks.map((b) => rawTextOf(b)).filter(Boolean).join('\n\n') : text;
  return {
    kind: 'article',
    domain: loc.hostname,
    text: [title, text].filter(Boolean).join('\n'),
    rawText: cap([title, raw].filter(Boolean).join('\n'), 4000),
    title,
    author,
    authorId,
    url: story ? loc.href.split('?')[0] : opt(absUrl(link?.getAttribute('href'), loc.href)),
    timestamp: timestampOf(el),
    mediaUrls: media.length ? media : undefined,
    labels: labelsOf(el),
  };
}

export const medium: BravestAdapter = {
  id: 'medium',
  matches: ({ hostname }) => sameSite(hostname, 'medium.com'),
  itemSelector: 'article',
  collect(root) {
    return outermost(qa(root, 'article')).filter((a) => !isStoryArticle(a));
  },
  page(doc, loc) {
    const a = qa(doc, 'article').find(isStoryArticle);
    if (!a) return null;
    const item = extractArticle(a, loc);
    return item ? { root: a, item } : null;
  },
  extract(el, loc) {
    return extractArticle(el, loc);
  },
};
