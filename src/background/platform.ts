import type { ReasonCode } from '../shared/types';

export type Platform = 'youtube' | 'reddit' | 'linkedin' | 'x' | 'google' | 'medium' | 'other';

const SUFFIXES: [Platform, string[]][] = [
  ['youtube', ['youtube.com', 'youtu.be']],
  ['reddit', ['reddit.com']],
  ['linkedin', ['linkedin.com']],
  ['x', ['x.com', 'twitter.com']],
  ['medium', ['medium.com']],
];

const GOOGLE_RE = /(^|\.)google\.(com|[a-z]{2,3}|co\.[a-z]{2}|com\.[a-z]{2})$/;

export function platformOf(domain: string | undefined): Platform {
  const host = String(domain ?? '').toLowerCase().trim().replace(/\.$/, '');
  if (!host) return 'other';
  for (const [platform, list] of SUFFIXES) {
    if (list.some((s) => host === s || host.endsWith('.' + s))) return platform;
  }
  return GOOGLE_RE.test(host) ? 'google' : 'other';
}

export const REASON_CODES: readonly ReasonCode[] = [
  'rule-domain', 'rule-author', 'rule-pattern', 'rule-template', 'ai-label', 'template-opener', 'template-cadence',
  'engagement-bait', 'low-density', 'ai-voiceover', 'model-judgement', 'user-override', 'template-cluster',
  'ungrounded-reply', 'author-history', 'lm-likelihood', 'provenance', 'paste-artifact', 'crowd-callout', 'clean',
];

const REASON_SET: ReadonlySet<string> = new Set(REASON_CODES);

export function knownReason(code: unknown): ReasonCode {
  return typeof code === 'string' && REASON_SET.has(code) ? (code as ReasonCode) : 'model-judgement';
}

export function hostFromUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
