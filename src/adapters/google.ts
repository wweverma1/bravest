import type { ContentItem } from '../shared/types';
import { labelsOf } from './labels';
import { BravestAdapter, absUrl, cap, hostOf, opt, q, qa, rawTextOf, textOf, without } from './util';

type Loc = { hostname: string; href: string };

const AD_SEL = '#tads, #tadsb, #bottomads, [data-text-ad], [aria-label="Ads"], [data-ad-block]';
export const AI_OVERVIEW_LABEL = 'AI Overview';
export const AI_OVERVIEW_ATTR = 'data-bravest-kind';

function isGoogleHost(h: string): boolean {
  return /(^|\.)google\.[a-z.]+$/.test(h) || /(^|\.)(googleusercontent|gstatic)\.com$/.test(h);
}

export function resultHref(a: Element | null, base: string): string {
  const u = absUrl(a?.getAttribute('href'), base);
  if (!u) return '';
  try {
    const parsed = new URL(u);
    const host = parsed.hostname.replace(/^www\./, '');
    if (isGoogleHost(host) && parsed.pathname === '/url') return absUrl(parsed.searchParams.get('q') || parsed.searchParams.get('url'), base);
    return isGoogleHost(host) ? '' : u;
  } catch {
    return '';
  }
}

function resultsRoot(root: ParentNode): ParentNode {
  return q(root, '#rso') ?? q(root, '#search') ?? q(root, '#center_col') ?? root;
}

function blockFor(h3: Element, stop: Node): Element {
  let el: Element = h3;
  for (let p = h3.parentElement; p && p !== stop && p.tagName !== 'BODY'; p = p.parentElement) {
    if (p.querySelectorAll('h3').length > 1) break;
    el = p;
  }
  return el;
}

function findAiOverview(root: ParentNode): Element | null {
  const marked = q(root, `[${AI_OVERVIEW_ATTR}="ai-overview"]`);
  if (marked) return marked;
  const isLabel = (h: Element) => h.childElementCount <= 2 && /^AI overview$/i.test((h.textContent ?? '').trim().slice(0, 30));
  const label =
    qa(root, 'h1, h2, [role="heading"]').find(isLabel) ??
    qa(root, '#rcnt span, #rcnt div, #center_col span, #center_col div').find((n) => n.childElementCount === 0 && isLabel(n));
  if (!label) return null;
  let el: Element = label;
  for (let p = label.parentElement; p && p.tagName !== 'BODY'; p = p.parentElement) {
    if (p.matches('#rso, #search, #center_col, #rcnt, [role="main"], #main') || q(p, '#rso')) break;
    el = p;
    if ((p.hasAttribute('data-hveid') || p.hasAttribute('data-mcpr')) && textOf(p, 300).length > 80) break;
  }
  return el;
}

export function isAiOverview(el: Element): boolean {
  if (el.getAttribute(AI_OVERVIEW_ATTR) === 'ai-overview') return true;
  return qa(el, 'h1, h2, [role="heading"]').some((h) => /^AI overview$/i.test((h.textContent ?? '').trim())) && !q(el, 'h3');
}

function extractResult(el: Element, loc: Loc): Omit<ContentItem, 'hash'> | null {
  if (el.closest(AD_SEL) || q(el, AD_SEL)) return null;
  const h3 = q(el, 'h3');
  if (!h3) return null;
  const a = h3.closest('a[href]') ?? q(el, 'a[href]');
  const url = resultHref(a, loc.href);
  if (!url) return null;
  const title = opt(textOf(h3, 300));
  const cite = textOf(q(el, 'cite'), 200);
  const siteName = a ? textOf(a, 500) : '';
  const snippet = without(textOf(el, 2000), siteName, title, cite).replace(/^[\s›·|-]+/, '');
  return {
    kind: 'search-result',
    domain: loc.hostname,
    text: [title, snippet].filter(Boolean).join('\n'),
    rawText: cap([title, snippet].filter(Boolean).join('\n'), 4000),
    title,
    url,
    linkDomain: opt(hostOf(url)),
    labels: labelsOf(el),
  };
}

export const google: BravestAdapter = {
  id: 'google',
  matches: ({ hostname, pathname }) => /(^|\.)google\.[a-z.]+$/.test(hostname.replace(/^www\./, '')) && pathname.startsWith('/search'),
  itemSelector: `div.g, #rso [data-hveid], #search [data-hveid], [${AI_OVERVIEW_ATTR}="ai-overview"]`,
  collect(root) {
    const out: Element[] = [];
    const ai = findAiOverview(root);
    if (ai) {
      if (ai.getAttribute(AI_OVERVIEW_ATTR) !== 'ai-overview') ai.setAttribute(AI_OVERVIEW_ATTR, 'ai-overview');
      out.push(ai);
    }
    const scope = resultsRoot(root);
    for (const h3 of qa(scope, 'h3')) {
      if (ai && ai.contains(h3)) continue;
      if (!h3.closest('a[href]')) continue;
      const block = blockFor(h3, scope as Node);
      if (!out.includes(block)) out.push(block);
    }
    return out;
  },
  extract(el, loc) {
    if (isAiOverview(el)) {
      const body = without(textOf(el, 4000), AI_OVERVIEW_LABEL);
      if (!body) return null;
      return {
        kind: 'block',
        domain: loc.hostname,
        text: body,
        rawText: cap(rawTextOf(el).replace(/^AI overview\s*/i, ''), 4000),
        title: AI_OVERVIEW_LABEL,
        labels: [AI_OVERVIEW_LABEL],
      };
    }
    return extractResult(el, loc);
  },
};
