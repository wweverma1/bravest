import type { ContentItem } from '../shared/types';
import { labelsOf } from './labels';
import { BravestAdapter, absUrl, cap, hostOf, imagesIn, opt, pathOf, q, qa, rawTextOf, replyList, sameSite, textOf, timestampOf } from './util';

type Loc = { hostname: string; href: string };

const isRedditHost = (h: string) => /(^|\.)(reddit\.com|redd\.it|redditmedia\.com|redditstatic\.com)$/.test(h);
const mediaFilter = (u: string) => /(preview|i|external-preview)\.redd\.it|redditmedia\.com|imgur\.com/.test(u) && !/(avatar|communityIcon|snoovatar|styles)/i.test(u);

function threadId(path: string | null | undefined): string {
  const m = /\/comments\/([a-z0-9]+)/i.exec(path ?? '');
  return m ? m[1].toLowerCase() : '';
}

function onThreadOf(permalink: string | null | undefined, loc: Loc): boolean {
  const here = threadId(pathOf(loc.href));
  return !!here && here === threadId(permalink);
}

function subFromUrl(loc: Loc): string | undefined {
  const m = /^\/r\/([\w-]+)/i.exec(pathOf(loc.href));
  return m ? 'r/' + m[1] : undefined;
}

function topLevelComments(doc: Document): string[] {
  const tops = qa(doc, 'shreddit-comment').filter((c) => !c.parentElement?.closest('shreddit-comment'));
  return replyList(tops.map((c) => commentBody(c)));
}

function oldTopLevelComments(doc: Document): string[] {
  const tops = qa(doc, '.thing.comment').filter((c) => !c.parentElement?.closest('.thing.comment'));
  return replyList(tops.map((c) => q(entryOf(c), '.usertext-body .md, .md')));
}

function userId(name: string | null | undefined): string | undefined {
  const n = (name ?? '').trim().replace(/^\/?u(ser)?\//, '');
  if (!n || n === '[deleted]') return undefined;
  return 'u/' + n;
}

function firstEl(el: Element, selectors: string[]): Element | null {
  for (const s of selectors) {
    const n = q(el, s);
    if (n && textOf(n, 10)) return n;
  }
  return null;
}

function postTitle(el: Element): string | undefined {
  return opt(el.getAttribute('post-title')) ?? opt(textOf(firstEl(el, ['[slot="title"]', 'a[slot="full-post-link"]', 'h1', 'h3']), 400));
}

function postBodyEl(el: Element): Element | null {
  return firstEl(el, ['[slot="text-body"]', '[property="schema:articleBody"]', '.md']);
}

function shredditPost(el: Element, loc: Loc): Omit<ContentItem, 'hash'> | null {
  if (el.tagName.toLowerCase() === 'shreddit-ad-post' || el.hasAttribute('promoted') || el.getAttribute('is-promoted') === 'true') return null;
  const title = postTitle(el);
  const bodyEl = postBodyEl(el);
  const body = textOf(bodyEl, 4000);
  if (!title && !body) return null;
  const subAttr = el.getAttribute('subreddit-name');
  const sub = opt(el.getAttribute('subreddit-prefixed-name')) ?? (subAttr ? 'r/' + subAttr : undefined);
  const author = userId(el.getAttribute('author'));
  const contentHref = absUrl(el.getAttribute('content-href'), loc.href);
  const linkHost = hostOf(contentHref);
  const domainAttr = (el.getAttribute('domain') ?? '').toLowerCase();
  const linkDomain = linkHost && !isRedditHost(linkHost) ? linkHost : domainAttr && !/^self\.|reddit\.com$|redd\.it$/.test(domainAttr) ? domainAttr : undefined;
  const media = imagesIn(el, loc.href, mediaFilter, 4);
  const permalink = el.getAttribute('permalink');
  return {
    kind: 'post',
    domain: loc.hostname,
    text: [title, body].filter(Boolean).join('\n'),
    rawText: cap([title, rawTextOf(bodyEl)].filter(Boolean).join('\n'), 4000),
    title,
    author: author ? (sub ? `${author} in ${sub}` : author) : sub,
    authorId: author ?? sub,
    communityId: sub,
    replyTexts: onThreadOf(permalink, loc) ? topLevelComments(el.ownerDocument) : undefined,
    url: opt(absUrl(permalink, loc.href)),
    linkDomain,
    timestamp: timestampOf(el, ['created-timestamp']),
    mediaUrls: media.length ? media : undefined,
    labels: labelsOf(el),
  };
}

export function commentBody(el: Element): Element | null {
  for (const c of qa(el, '[slot="comment"]')) {
    if (c.closest('shreddit-comment') === el) return c;
  }
  return null;
}

function pagePostText(doc: Document): string | undefined {
  const post = q(doc, 'shreddit-post');
  if (!post) return undefined;
  return cap([postTitle(post), textOf(postBodyEl(post), 900)].filter(Boolean).join('\n'), 1000);
}

function shredditComment(el: Element, loc: Loc): Omit<ContentItem, 'hash'> | null {
  const own = commentBody(el);
  const text = textOf(own, 4000);
  if (!text) return null;
  const parentComment = el.parentElement?.closest('shreddit-comment');
  const parentText = parentComment ? cap(textOf(commentBody(parentComment), 1000), 1000) : pagePostText(el.ownerDocument);
  const meta = Array.from(el.children).find((c) => c.getAttribute('slot') === 'commentMeta');
  return {
    kind: 'comment',
    domain: loc.hostname,
    text,
    rawText: cap(rawTextOf(own), 4000),
    parentText,
    author: userId(el.getAttribute('author')),
    authorId: userId(el.getAttribute('author')),
    communityId: opt(q(el.ownerDocument, 'shreddit-post')?.getAttribute('subreddit-prefixed-name')) ?? subFromUrl(loc),
    url: opt(absUrl(el.getAttribute('permalink'), loc.href)),
    timestamp: timestampOf(meta ?? el, ['created-timestamp']) ?? (meta ? timestampOf(meta, ['ts']) : undefined),
    labels: labelsOf(own ?? el),
  };
}

function entryOf(el: Element): Element {
  return Array.from(el.children).find((c) => c.classList.contains('entry')) ?? el;
}

function oldPostText(doc: Document): string | undefined {
  const post = q(doc, '.thing.link');
  if (!post) return undefined;
  const entry = entryOf(post);
  return cap([textOf(q(entry, 'a.title'), 400), textOf(q(entry, '.expando .md'), 900)].filter(Boolean).join('\n'), 1000);
}

function oldThing(el: Element, loc: Loc): Omit<ContentItem, 'hash'> | null {
  if (el.getAttribute('data-promoted') === 'true' || el.classList.contains('promoted')) return null;
  const isComment = el.classList.contains('comment') || el.getAttribute('data-type') === 'comment';
  const author = userId(el.getAttribute('data-author'));
  const subAttr = el.getAttribute('data-subreddit');
  const subPref = opt(el.getAttribute('data-subreddit-prefixed')) ?? (subAttr ? 'r/' + subAttr : undefined);
  const entry = entryOf(el);
  const timestamp = timestampOf(entry, []) ?? timestampOf(el, ['data-timestamp']);
  if (isComment) {
    const body = q(entry, '.usertext-body .md, .md');
    const text = textOf(body, 4000);
    if (!text) return null;
    const parentThing = el.parentElement?.closest('.thing.comment');
    return {
      kind: 'comment',
      domain: loc.hostname,
      text,
      rawText: cap(rawTextOf(body), 4000),
      parentText: parentThing ? cap(textOf(q(entryOf(parentThing), '.usertext-body .md, .md'), 1000), 1000) : oldPostText(el.ownerDocument),
      author,
      authorId: author,
      communityId: subPref ?? subFromUrl(loc),
      url: opt(absUrl(el.getAttribute('data-permalink'), loc.href)),
      timestamp,
      labels: labelsOf(entry),
    };
  }
  const title = opt(textOf(q(entry, 'a.title') ?? q(entry, '.title'), 400));
  const bodyEl = q(entry, '.expando .md') ?? q(entry, '.usertext-body .md');
  const body = textOf(bodyEl, 4000);
  if (!title && !body) return null;
  const linkHost = hostOf(absUrl(el.getAttribute('data-url'), loc.href));
  const media = imagesIn(el, loc.href, (u) => /thumbs\.redditmedia|redd\.it/.test(u), 2);
  return {
    kind: 'post',
    domain: loc.hostname,
    text: [title, body].filter(Boolean).join('\n'),
    rawText: cap([title, rawTextOf(bodyEl)].filter(Boolean).join('\n'), 4000),
    title,
    author: author ? (subPref ? `${author} in ${subPref}` : author) : subPref,
    authorId: author ?? subPref,
    communityId: subPref ?? subFromUrl(loc),
    replyTexts: onThreadOf(el.getAttribute('data-permalink'), loc) ? oldTopLevelComments(el.ownerDocument) : undefined,
    url: opt(absUrl(el.getAttribute('data-permalink'), loc.href)),
    linkDomain: linkHost && !isRedditHost(linkHost) ? linkHost : undefined,
    timestamp,
    mediaUrls: media.length ? media : undefined,
    labels: labelsOf(entry),
  };
}

export const reddit: BravestAdapter = {
  id: 'reddit',
  matches: ({ hostname }) => sameSite(hostname, 'reddit.com'),
  itemSelector: 'shreddit-post, shreddit-ad-post, shreddit-comment, div.thing[data-fullname]',
  extract(el, loc) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'shreddit-post' || tag === 'shreddit-ad-post') return shredditPost(el, loc);
    if (tag === 'shreddit-comment') return shredditComment(el, loc);
    if (el.classList.contains('thing')) return oldThing(el, loc);
    return null;
  },
  target(el) {
    if (el.tagName.toLowerCase() === 'shreddit-comment') return commentBody(el) ?? el;
    if (el.classList.contains('thing') && el.classList.contains('comment')) return entryOf(el);
    return el;
  },
};
