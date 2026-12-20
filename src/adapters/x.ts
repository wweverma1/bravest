import type { ContentItem } from '../shared/types';
import { labelsOf } from './labels';
import { BravestAdapter, absUrl, cap, hasShortLabel, imagesIn, opt, pathOf, q, qa, rawTextOf, replyList, sameSite, textOf, timestampOf } from './util';

type Loc = { hostname: string; href: string };

const TWEET_SEL = 'article[data-testid="tweet"]';
const RESERVED = new Set(['home', 'explore', 'notifications', 'messages', 'i', 'search', 'settings', 'compose', 'hashtag']);

function isPromoted(el: Element): boolean {
  return !!(el.closest('[data-testid="placementTracking"]') || q(el, '[data-testid="placementTracking"]')) || hasShortLabel(el, ['Ad', 'Promoted'], 'span');
}

function handleOf(el: Element): string | undefined {
  const userName = q(el, '[data-testid="User-Name"]') ?? el;
  for (const n of qa(userName, 'span, a')) {
    const t = (n.textContent ?? '').trim();
    if (/^@\w{1,15}$/.test(t)) return t.toLowerCase();
  }
  for (const a of qa(userName, 'a[href^="/"]')) {
    const m = /^\/(\w{1,15})(?:$|[/?])/.exec(a.getAttribute('href') ?? '');
    if (m && !RESERVED.has(m[1].toLowerCase())) return '@' + m[1].toLowerCase();
  }
  return undefined;
}

function cardDomain(el: Element): string | undefined {
  const card = q(el, '[data-testid="card.wrapper"]');
  if (!card) return undefined;
  for (const n of qa(card, 'span, div')) {
    if (n.children.length) continue;
    const t = (n.textContent ?? '').trim().replace(/^From\s+/i, '').toLowerCase();
    if (/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(t)) return t.replace(/^www\./, '');
  }
  for (const a of qa(card, 'a[href^="http"]')) {
    try {
      const h = new URL(a.getAttribute('href')!).hostname.replace(/^www\./, '');
      if (h !== 't.co' && !/(^|\.)(x|twitter)\.com$/.test(h)) return h;
    } catch {
      continue;
    }
  }
  return undefined;
}

function ownTextEl(el: Element): Element | null {
  const texts = qa(el, '[data-testid="tweetText"]');
  return texts.find((t) => !t.closest('[role="link"]')) ?? texts[0] ?? null;
}

function onStatusPage(loc: Loc): boolean {
  try {
    return /\/status\/\d+/.test(new URL(loc.href).pathname);
  } catch {
    return false;
  }
}

function parentTweetText(el: Element, loc: Loc): string | undefined {
  const all = qa(el.ownerDocument, TWEET_SEL).filter((t) => !isPromoted(t));
  const i = all.indexOf(el);
  if (i <= 0) return undefined;
  const focal = all.find((t) => t.getAttribute('tabindex') === '-1');
  let parent: Element | undefined;
  if (onStatusPage(loc) && focal && focal !== el && all.indexOf(focal) < i) parent = focal;
  else if (/\breplying to\b/i.test(textOf(el, 600)) || onStatusPage(loc)) parent = all[i - 1];
  return parent ? cap(textOf(ownTextEl(parent), 1000), 1000) : undefined;
}

function statusIdOf(path: string): string {
  const m = /\/status\/(\d+)/.exec(path);
  return m ? m[1] : '';
}

function isFocal(el: Element, loc: Loc): boolean {
  const id = statusIdOf(pathOf(loc.href));
  if (!id) return false;
  if (el.getAttribute('tabindex') === '-1') return true;
  return qa(el, 'a[href*="/status/"]').some((a) => !a.closest('[role="link"]') && statusIdOf(a.getAttribute('href') ?? '') === id && !!a.querySelector('time'));
}

function repliesUnder(el: Element): string[] {
  const all = qa(el.ownerDocument, TWEET_SEL);
  const i = all.indexOf(el);
  if (i < 0) return [];
  return replyList(all.slice(i + 1).filter((t) => !isPromoted(t)).map((t) => ownTextEl(t)));
}

function communityOf(el: Element): string | undefined {
  for (const a of qa(el, 'a[href*="/i/communities/"]')) {
    const m = /\/i\/communities\/(\d+)/.exec(a.getAttribute('href') ?? '');
    if (m) return `x/communities/${m[1]}`;
  }
  return undefined;
}

function extractTweet(el: Element, loc: Loc): Omit<ContentItem, 'hash'> | null {
  if (isPromoted(el)) return null;
  const own = ownTextEl(el);
  const quoted = qa(el, '[data-testid="tweetText"]').find((t) => t !== own);
  const text = [textOf(own, 4000), quoted ? textOf(quoted, 1000) : ''].filter(Boolean).join('\n');
  const authorId = handleOf(el);
  const nameEl = q(el, '[data-testid="User-Name"] a span, [data-testid="User-Name"] span');
  const timeLink = q(el, 'a[href*="/status/"] time')?.closest('a') ?? q(el, 'a[href*="/status/"]');
  const media = imagesIn(el, loc.href, (u) => /pbs\.twimg\.com\/(media|ext_tw_video_thumb|amplify_video_thumb|tweet_video_thumb|card_img)/.test(u), 4);
  if (!text && !media.length) return null;
  const ownTime = qa(el, 'time[datetime]').find((t) => !t.closest('[role="link"]'));
  return {
    kind: 'post',
    domain: loc.hostname,
    text,
    rawText: cap(rawTextOf(own, { keepNewlines: true }), 4000),
    parentText: parentTweetText(el, loc),
    author: opt(textOf(nameEl, 100)) ?? authorId,
    authorId,
    communityId: communityOf(el),
    replyTexts: isFocal(el, loc) ? repliesUnder(el) : undefined,
    url: opt(absUrl(timeLink?.getAttribute('href'), loc.href)),
    linkDomain: cardDomain(el),
    timestamp: ownTime ? timestampOf(ownTime.parentElement ?? el) : undefined,
    mediaUrls: media.length ? media : undefined,
    labels: labelsOf(el),
  };
}

export const x: BravestAdapter = {
  id: 'x',
  matches: ({ hostname }) => sameSite(hostname, 'x.com') || sameSite(hostname, 'twitter.com'),
  itemSelector: TWEET_SEL,
  extract(el, loc) {
    return extractTweet(el, loc);
  },
};
