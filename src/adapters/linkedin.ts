import type { ContentItem } from '../shared/types';
import { labelsOf } from './labels';
import { BravestAdapter, absUrl, cap, firstText, hasShortLabel, imagesIn, opt, outermost, q, qa, rawTextOf, replyList, sameSite, textOf, timestampOf } from './util';

type Loc = { hostname: string; href: string };

const POST_SEL = '[data-urn*="urn:li:activity"], [data-id*="urn:li:activity"], [data-urn*="urn:li:ugcPost"], [data-id*="urn:li:ugcPost"]';
const COMMENT_SEL = 'article[data-id*="urn:li:comment"], [data-id^="urn:li:comment"]';
const POST_TEXT_SELECTORS = ['.update-components-text', '.feed-shared-update-v2__description', '.feed-shared-inline-show-more-text', '.feed-shared-text'];
const COMMENT_TEXT_SELECTORS = ['.comments-comment-item__main-content', '.comments-comment-item-content-body', '.update-components-text', '[dir="ltr"]'];

export function linkedinSlug(href: string | null | undefined): string | undefined {
  if (!href) return undefined;
  const m = /\/(in|company|school|showcase)\/([^/?#]+)/.exec(href);
  return m ? `${m[1]}/${decodeURIComponent(m[2]).toLowerCase()}` : undefined;
}

function urnOf(el: Element): string {
  return el.getAttribute('data-urn') || el.getAttribute('data-id') || '';
}

function isComment(el: Element): boolean {
  return /urn:li:comment/.test(urnOf(el));
}

function ownScope(el: Element): (n: Element) => boolean {
  return (n) => {
    const c = n.parentElement?.closest(COMMENT_SEL);
    return !c || c === el || !el.contains(c);
  };
}

function firstOwn(el: Element, selectors: string[]): Element | null {
  const mine = ownScope(el);
  for (const s of selectors) {
    for (const n of qa(el, s)) {
      if (!isComment(n) && mine(n) && textOf(n, 10)) return n;
    }
  }
  return null;
}

function longestDirText(el: Element): Element | null {
  let best: Element | null = null;
  let bestLen = 0;
  const mine = ownScope(el);
  for (const n of qa(el, '[dir="ltr"]')) {
    if (!mine(n)) continue;
    const len = textOf(n, 5000).length;
    if (len > bestLen) {
      best = n;
      bestLen = len;
    }
  }
  return best;
}

function postTextEl(el: Element): Element | null {
  return firstOwn(el, POST_TEXT_SELECTORS) ?? longestDirText(el);
}

function commentBodyOf(c: Element): Element | null {
  for (const s of COMMENT_TEXT_SELECTORS) {
    const b = q(c, s);
    if (b && textOf(b, 10)) return b;
  }
  return null;
}

function visibleComments(el: Element): string[] | undefined {
  const list = replyList(qa(el, COMMENT_SEL).map(commentBodyOf));
  return list.length ? list : undefined;
}

function extractPost(el: Element, loc: Loc): Omit<ContentItem, 'hash'> | null {
  const actor = q(el, '.update-components-actor, .feed-shared-actor, [data-control-name="actor"]') ?? el;
  if (hasShortLabel(actor, ['Promoted', 'Promoted by', 'Sponsored'])) return null;

  const textEl = postTextEl(el);
  const text = textOf(textEl, 5000);
  const profileLink = q(actor, 'a[href*="/in/"], a[href*="/company/"], a[href*="/school/"], a[href*="/showcase/"]') ?? q(el, 'a[href*="/in/"], a[href*="/company/"]');
  const author =
    opt(firstText(actor, ['.update-components-actor__title span[aria-hidden="true"]', '.update-components-actor__name', '.update-components-actor__title', '.feed-shared-actor__name'], 120)) ??
    opt(profileLink?.getAttribute('aria-label')?.replace(/^view:?\s*/i, '').split(/[•,]/)[0]);
  const articleLink = q(el, '.update-components-article a[href], .feed-shared-article a[href], a[data-control-name="article"]');
  const articleUrl = absUrl(articleLink?.getAttribute('href'), loc.href);
  let linkDomain: string | undefined;
  if (articleUrl) {
    try {
      const u = new URL(articleUrl);
      const inner = u.hostname.endsWith('linkedin.com') ? u.searchParams.get('url') : null;
      const h = new URL(inner || articleUrl).hostname.replace(/^www\./, '');
      if (!/(^|\.)linkedin\.com$|lnkd\.in$/.test(h)) linkDomain = h;
    } catch {
      linkDomain = undefined;
    }
  }
  const title = opt(firstText(el, ['.update-components-article__title', '.feed-shared-article__title'], 300));
  if (!text && !title) return null;
  const urnMatch = /urn:li:(activity|ugcPost):\d+/.exec(urnOf(el));
  const media = imagesIn(el, loc.href, (u) => /media\.licdn\.com/.test(u) && !/profile-displayphoto|company-logo|profile-framedphoto/.test(u), 4);
  return {
    kind: 'post',
    domain: loc.hostname,
    text: [title, text].filter(Boolean).join('\n'),
    rawText: cap([title, rawTextOf(textEl, { keepNewlines: true })].filter(Boolean).join('\n'), 4000),
    title,
    author,
    authorId: linkedinSlug(profileLink?.getAttribute('href')),
    replyTexts: visibleComments(el),
    url: urnMatch ? `https://www.linkedin.com/feed/update/${urnMatch[0]}/` : undefined,
    linkDomain,
    timestamp: timestampOf(actor),
    mediaUrls: media.length ? media : undefined,
    labels: labelsOf(el),
  };
}

function extractComment(el: Element, loc: Loc): Omit<ContentItem, 'hash'> | null {
  let body: Element | null = null;
  for (const s of COMMENT_TEXT_SELECTORS) {
    body = q(el, s);
    if (body && textOf(body, 10)) break;
  }
  const text = textOf(body, 3000);
  if (!text) return null;
  const link = q(el, 'a[href*="/in/"], a[href*="/company/"]');
  const post = el.parentElement?.closest(POST_SEL);
  return {
    kind: 'comment',
    domain: loc.hostname,
    text,
    rawText: cap(rawTextOf(body, { keepNewlines: true }), 4000),
    parentText: post ? cap(textOf(postTextEl(post), 1000), 1000) : undefined,
    author: opt(firstText(el, ['.comments-post-meta__name-text', '.comments-comment-meta__description-title'], 120)),
    authorId: linkedinSlug(link?.getAttribute('href')),
    timestamp: timestampOf(el),
    labels: labelsOf(el),
  };
}

export const linkedin: BravestAdapter = {
  id: 'linkedin',
  matches: ({ hostname }) => sameSite(hostname, 'linkedin.com'),
  itemSelector: `${POST_SEL}, ${COMMENT_SEL}`,
  collect(root) {
    return [...outermost(qa(root, POST_SEL)), ...qa(root, COMMENT_SEL)];
  },
  extract(el, loc) {
    if (el.closest('form, [contenteditable="true"], .share-box-feed-entry__wrapper')) return null;
    return isComment(el) ? extractComment(el, loc) : extractPost(el, loc);
  },
};
