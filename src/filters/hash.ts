
const MAX_NORMALIZED = 2000;

const COUNT_RE =
  /\b\d[\d.,]*\s*[kmb]?\s+(?:views?|likes?|comments?|replies|reply|reposts?|shares?|reactions?|upvotes?|points?|followers?|subscribers?|watching|retweets?|quotes?|bookmarks?|votes?|impressions?)\b/giu;
const AGO_RE =
  /\b\d+\s*(?:s|m|h|d|w|mo|y|yr|yrs|sec|secs|seconds?|min|mins|minutes?|hours?|hrs?|days?|weeks?|months?|years?)\s+ago\b/giu;
const NON_WORD_RE = /[^\p{L}\p{N}]+/gu;

export function normalizeText(s: string): string {
  if (!s) return '';
  let t = s.slice(0, MAX_NORMALIZED * 3).normalize('NFKC').toLowerCase();
  t = t.replace(COUNT_RE, ' ').replace(AGO_RE, ' ');
  t = t.replace(NON_WORD_RE, ' ').trim();
  return t.length > MAX_NORMALIZED ? t.slice(0, MAX_NORMALIZED).trimEnd() : t;
}

function normalizeDomain(d: string): string {
  return (d || '').trim().toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
}

export function hashItem(domain: string, text: string): string {
  const input = normalizeDomain(domain) + '\u0000' + normalizeText(text);
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}
