import type { ContentItem } from '../shared/types';
import { labelsOf } from './labels';
import { BravestAdapter, absUrl, cap, firstText, handleFromHref, hasShortLabel, opt, outermost, pathOf, q, qa, rawTextOf, replyList, sameSite, textOf, timestampOf } from './util';

const VIDEO_TAGS = [
  'ytd-rich-item-renderer',
  'ytd-video-renderer',
  'ytd-compact-video-renderer',
  'ytd-grid-video-renderer',
  'ytd-reel-item-renderer',
  'yt-lockup-view-model',
  'ytm-shorts-lockup-view-model',
  'ytm-video-with-context-renderer',
  'ytm-compact-video-renderer',
  'ytm-rich-item-renderer',
];
const COMMENT_TAGS = ['ytd-comment-thread-renderer', 'ytm-comment-thread-renderer'];
const AD_SELECTOR = 'ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-promoted-sparkles-web-renderer, ytd-display-ad-renderer, ytm-promoted-sparkles-web-renderer, ad-slot-renderer, [is-ad]';
const DESC_SELECTORS = ['#description-text', '.metadata-snippet-text', 'yt-formatted-string#description-text'];
const COMMENT_TEXT_SELECTORS = ['#content-text', 'yt-attributed-string#content-text', '.comment-text'];

type Loc = { hostname: string; href: string };

export function videoIdFrom(href: string): string {
  const m = /[?&]v=([\w-]{11})/.exec(href) || /\/shorts\/([\w-]{11})/.exec(href);
  return m ? m[1] : '';
}

export function youtubeAuthorId(el: Element): { author?: string; authorId?: string } {
  const chan = q(el, 'a[href*="/channel/UC"]');
  const handle = q(el, 'a[href^="/@"], a[href*="youtube.com/@"]');
  const idMatch = chan ? /\/channel\/(UC[\w-]{10,})/.exec(chan.getAttribute('href') ?? '') : null;
  const authorId = idMatch ? idMatch[1] : handleFromHref(handle?.getAttribute('href'));
  const nameEl = q(el, '#channel-name a, ytd-channel-name a, #channel-name, ytd-channel-name') ?? chan ?? handle;
  const author = opt(textOf(nameEl, 120)) ?? (authorId || undefined);
  return { author, authorId: opt(authorId) };
}

function firstMatch(el: Element, selectors: string[]): Element | null {
  for (const s of selectors) {
    const n = q(el, s);
    if (n && textOf(n, 10)) return n;
  }
  return null;
}

function scanAlteredLabel(el: Element): string[] {
  return /altered or synthetic content/i.test(textOf(el, 3000)) ? ['Altered or synthetic content'] : [];
}

function watchPageContext(doc: Document): string | undefined {
  const title = textOf(q(doc, 'ytd-watch-metadata h1, #title h1, h1.title, ytm-slim-video-metadata-section-renderer h2'), 300);
  const desc = textOf(q(doc, 'ytd-watch-metadata #description-inline-expander, #description-inline-expander, ytd-text-inline-expander, #description'), 900);
  return cap([title, desc].filter(Boolean).join('\n'), 1000);
}

function extractVideo(el: Element, loc: Loc): Omit<ContentItem, 'hash'> | null {
  if (el.matches(AD_SELECTOR) || q(el, AD_SELECTOR)) return null;
  if (hasShortLabel(el, ['Sponsored', 'Ad'], 'badge-shape, span, div.badge')) return null;

  const link = q(el, 'a#video-title-link, a#video-title, a[href*="/watch?v="], a[href^="/shorts/"], a[href*="/shorts/"]');
  const href = link?.getAttribute('href') ?? '';
  const url = absUrl(href, loc.href);
  const vid = videoIdFrom(href);
  if (!url && !vid) return null;

  const title =
    opt(q(el, '#video-title')?.getAttribute('title')) ??
    opt(firstText(el, ['#video-title', 'h3 a', 'h3', '[role="heading"]'], 300)) ??
    opt(link?.getAttribute('title')) ??
    opt(link?.getAttribute('aria-label'));
  const descEl = firstMatch(el, DESC_SELECTORS);
  const desc = textOf(descEl, 600);
  const { author, authorId } = youtubeAuthorId(el);

  const mediaUrls: string[] = [];
  if (vid) mediaUrls.push(`https://i.ytimg.com/vi/${vid}/hqdefault.jpg`);
  for (const img of qa(el, 'img[src*="ytimg.com"]')) {
    const u = absUrl(img.getAttribute('src'), loc.href);
    if (u && !mediaUrls.includes(u) && !/\/(ytc|an)\//.test(u)) mediaUrls.push(u);
    if (mediaUrls.length >= 3) break;
  }

  const text = [title, desc].filter(Boolean).join('\n');
  if (!text) return null;
  return {
    kind: 'video',
    domain: loc.hostname,
    text,
    rawText: cap([title, rawTextOf(descEl, { max: 3000 })].filter(Boolean).join('\n'), 4000),
    title,
    author,
    authorId,
    url: url || (vid ? `https://www.youtube.com/watch?v=${vid}` : undefined),
    timestamp: timestampOf(el),
    mediaUrls: mediaUrls.length ? mediaUrls : undefined,
    labels: labelsOf(el, scanAlteredLabel(el)),
  };
}

function extractComment(el: Element, loc: Loc): Omit<ContentItem, 'hash'> | null {
  const top = q(el, '#comment, ytd-comment-view-model, ytd-comment-renderer, ytm-comment-renderer') ?? el;
  const body = firstMatch(top, COMMENT_TEXT_SELECTORS);
  const text = textOf(body, 3000);
  if (!text) return null;
  const authorLink = q(top, 'a#author-text, #author-text, a[href^="/@"], a[href*="/channel/UC"]');
  const href = authorLink?.getAttribute('href') ?? '';
  const chan = /\/channel\/(UC[\w-]{10,})/.exec(href);
  const authorId = chan ? chan[1] : handleFromHref(href);
  const perma = q(top, 'a[href*="&lc="], a[href*="?lc="], #published-time-text a');
  return {
    kind: 'comment',
    domain: loc.hostname,
    text,
    rawText: cap(rawTextOf(body, { max: 4000, keepNewlines: true }), 4000),
    parentText: watchPageContext(el.ownerDocument),
    author: opt(textOf(authorLink, 100)),
    authorId: opt(authorId),
    url: opt(absUrl(perma?.getAttribute('href'), loc.href)),
    timestamp: timestampOf(top),
    labels: labelsOf(top),
  };
}

const WATCH_ROOT = 'ytd-watch-metadata, ytm-slim-video-metadata-section-renderer';

export function topComments(doc: Document): string[] {
  return replyList(
    qa(doc, COMMENT_TAGS.join(', ')).map((t) => {
      const top = q(t, '#comment, ytd-comment-view-model, ytd-comment-renderer, ytm-comment-renderer') ?? t;
      return firstMatch(top, COMMENT_TEXT_SELECTORS);
    }),
  );
}

function watchPage(doc: Document, loc: Loc): { root: Element; item: Omit<ContentItem, 'hash'> } | null {
  if (pathOf(loc.href) !== '/watch') return null;
  const vid = videoIdFrom(loc.href);
  const root = q(doc, WATCH_ROOT);
  if (!root || !vid) return null;
  const title = opt(textOf(q(root, 'h1, #title h1, h2'), 300));
  if (!title) return null;
  const descEl = q(root, '#description-inline-expander, ytd-text-inline-expander, #description');
  const desc = textOf(descEl, 1500);
  const owner = q(doc, 'ytd-watch-metadata #owner, ytd-video-owner-renderer') ?? root;
  const { author, authorId } = youtubeAuthorId(owner);
  return {
    root,
    item: {
      kind: 'video',
      domain: loc.hostname,
      text: [title, desc].filter(Boolean).join('\n'),
      rawText: cap([title, rawTextOf(descEl, { max: 3000 })].filter(Boolean).join('\n'), 4000),
      title,
      author,
      authorId,
      url: `https://www.youtube.com/watch?v=${vid}`,
      mediaUrls: [`https://i.ytimg.com/vi/${vid}/hqdefault.jpg`],
      replyTexts: topComments(doc),
      labels: labelsOf(root, scanAlteredLabel(root)),
    },
  };
}

export const youtube: BravestAdapter = {
  id: 'youtube',
  matches: ({ hostname }) => sameSite(hostname, 'youtube.com'),
  itemSelector: [...VIDEO_TAGS, ...COMMENT_TAGS].join(', '),
  collect(root) {
    return outermost(qa(root, this.itemSelector));
  },
  extract(el, loc) {
    return COMMENT_TAGS.includes(el.tagName.toLowerCase()) ? extractComment(el, loc) : extractVideo(el, loc);
  },
  page(doc, loc) {
    return watchPage(doc, loc);
  },
};
