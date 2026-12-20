export const GENERIC_SCRIPT_ID = 'bravest-generic';

export const STATIC_SITE_MATCHES = [
  'https://www.youtube.com/*',
  'https://m.youtube.com/*',
  'https://www.reddit.com/*',
  'https://old.reddit.com/*',
  'https://www.linkedin.com/*',
  'https://x.com/*',
  'https://twitter.com/*',
  'https://www.google.com/search*',
  'https://medium.com/*',
];

export const PROTECTED_ORIGINS_KEY = 'protectedOrigins';
const MAX_PROTECTED_ORIGINS = 200;

export function originPattern(url: string | undefined): string | null {
  try {
    const u = new URL(String(url));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return `${u.protocol}//${u.hostname}/*`;
  } catch {
    return null;
  }
}

async function protectedOrigins(c: typeof chrome): Promise<string[]> {
  const got = await c.storage?.local?.get(PROTECTED_ORIGINS_KEY);
  const list = got?.[PROTECTED_ORIGINS_KEY];
  return Array.isArray(list) ? list.filter((o): o is string => typeof o === 'string') : [];
}

export async function rememberProtectedOrigin(url: string | undefined): Promise<void> {
  const c = (globalThis as { chrome?: typeof chrome }).chrome;
  const pattern = originPattern(url);
  if (!c?.storage?.local || !pattern) return;
  const list = await protectedOrigins(c);
  if (list.includes(pattern)) return;
  await c.storage.local.set({ [PROTECTED_ORIGINS_KEY]: [...list, pattern].slice(-MAX_PROTECTED_ORIGINS) });
}

async function wantedMatches(c: typeof chrome): Promise<string[]> {
  if (await c.permissions.contains({ origins: ['<all_urls>'] })) return ['<all_urls>'];
  const out: string[] = [];
  for (const origin of await protectedOrigins(c)) {
    if (await c.permissions.contains({ origins: [origin] })) out.push(origin);
  }
  return out;
}

export async function syncGenericContentScript(): Promise<'registered' | 'unregistered' | 'unchanged'> {
  const c = (globalThis as { chrome?: typeof chrome }).chrome;
  if (!c?.scripting?.registerContentScripts || !c.permissions) return 'unchanged';
  const matches = await wantedMatches(c);
  const existing = await c.scripting.getRegisteredContentScripts({ ids: [GENERIC_SCRIPT_ID] });
  const current = existing.find((s) => s.id === GENERIC_SCRIPT_ID);
  const same = current && JSON.stringify([...(current.matches ?? [])].sort()) === JSON.stringify([...matches].sort());
  if (same) return 'unchanged';
  if (current) await c.scripting.unregisterContentScripts({ ids: [GENERIC_SCRIPT_ID] });
  if (!matches.length) return current ? 'unregistered' : 'unchanged';
  await c.scripting.registerContentScripts([
    {
      id: GENERIC_SCRIPT_ID,
      matches,
      excludeMatches: STATIC_SITE_MATCHES,
      js: ['content.js'],
      runAt: 'document_idle',
      persistAcrossSessions: true,
    },
  ]);
  return 'registered';
}

export async function enableTab(tabId: number): Promise<{ ok: boolean; error?: string }> {
  const c = (globalThis as { chrome?: typeof chrome }).chrome;
  if (!Number.isInteger(tabId) || tabId < 0) return { ok: false, error: 'invalid tab' };
  try {
    await c!.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    try {
      const tab = await c!.tabs?.get(tabId);
      await rememberProtectedOrigin(tab?.url);
      await syncGenericContentScript();
    } catch {
      return { ok: true };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e) };
  }
}
