export type Coverage =
  | 'restricted'
  | 'static'
  | 'all'
  | 'none';

const STORE_HOSTS: [string, string][] = [
  ['chromewebstore.google.com', '/'],
  ['chrome.google.com', '/webstore'],
  ['microsoftedge.microsoft.com', '/addons'],
  ['addons.mozilla.org', '/'],
  ['addons.opera.com', '/'],
];

export function parseUrl(url: string | undefined): URL | null {
  if (!url) return null;
  try { return new URL(url); } catch { return null; }
}

export function isRestrictedUrl(url: string | undefined): boolean {
  const u = parseUrl(url);
  if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:')) return true;
  return STORE_HOSTS.some(([host, prefix]) => u.hostname === host && u.pathname.startsWith(prefix));
}

const escapeRe = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

export function matchPattern(pattern: string, url: string): boolean {
  if (pattern === '<all_urls>') return /^(https?|file|ftp):/.test(url);
  const m = /^(\*|https?|file|ftp):\/\/(\*|\*\.[^/*]+|[^/*]+)(\/.*)$/.exec(pattern);
  const u = parseUrl(url);
  if (!m || !u) return false;
  const [, scheme, host, path] = m;
  const proto = u.protocol.slice(0, -1);
  if (scheme === '*' ? proto !== 'http' && proto !== 'https' : proto !== scheme) return false;
  if (host !== '*') {
    if (host.startsWith('*.')) {
      const base = host.slice(2);
      if (u.hostname !== base && !u.hostname.endsWith('.' + base)) return false;
    } else if (u.hostname !== host) return false;
  }
  const re = new RegExp('^' + path.split('*').map(escapeRe).join('.*') + '$');
  return re.test(u.pathname + u.search);
}

export function coverageFor(url: string | undefined, staticMatches: readonly string[], hasAllUrls: boolean): Coverage {
  if (isRestrictedUrl(url)) return 'restricted';
  if (staticMatches.some((p) => matchPattern(p, url!))) return 'static';
  return hasAllUrls ? 'all' : 'none';
}

export function siteKey(url: string | undefined): string | null {
  const u = parseUrl(url);
  if (!u || !u.hostname) return null;
  return u.hostname.toLowerCase().replace(/^www\./, '');
}

export function originPattern(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return `${u.origin}/*`;
  } catch {
    return null;
  }
}
