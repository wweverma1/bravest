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

export async function syncGenericContentScript(): Promise<'registered' | 'unregistered' | 'unchanged'> {
  const c = (globalThis as { chrome?: typeof chrome }).chrome;
  if (!c?.scripting?.registerContentScripts || !c.permissions) return 'unchanged';
  const granted = await c.permissions.contains({ origins: ['<all_urls>'] });
  const existing = await c.scripting.getRegisteredContentScripts({ ids: [GENERIC_SCRIPT_ID] });
  const present = existing.some((s) => s.id === GENERIC_SCRIPT_ID);
  if (granted && !present) {
    await c.scripting.registerContentScripts([
      {
        id: GENERIC_SCRIPT_ID,
        matches: ['<all_urls>'],
        excludeMatches: STATIC_SITE_MATCHES,
        js: ['content.js'],
        runAt: 'document_idle',
        persistAcrossSessions: true,
      },
    ]);
    return 'registered';
  }
  if (!granted && present) {
    await c.scripting.unregisterContentScripts({ ids: [GENERIC_SCRIPT_ID] });
    return 'unregistered';
  }
  return 'unchanged';
}

export async function enableTab(tabId: number): Promise<{ ok: boolean; error?: string }> {
  const c = (globalThis as { chrome?: typeof chrome }).chrome;
  if (!Number.isInteger(tabId) || tabId < 0) return { ok: false, error: 'invalid tab' };
  try {
    await c!.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e) };
  }
}
