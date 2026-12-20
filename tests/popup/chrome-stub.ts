import { vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import type { Settings } from '../../src/shared/types';

export type Handler = (m: Record<string, unknown>) => unknown;

export interface Stub {
  log: string[];
  settings: Settings;
  handlers: Record<string, Handler>;
  chrome: {
    runtime: { id: string; sendMessage: ReturnType<typeof vi.fn>; getManifest: () => unknown; getURL: (p: string) => string };
    storage: { onChanged: { addListener: ReturnType<typeof vi.fn> } };
    tabs: { query: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn>; sendMessage: ReturnType<typeof vi.fn> };
    permissions: { contains: ReturnType<typeof vi.fn>; request: ReturnType<typeof vi.fn> };
  };
}

export const MATCHES = ['https://www.youtube.com/*', 'https://www.reddit.com/*', 'https://www.google.com/search*', 'https://medium.com/*'];

export function makeChrome(tabUrl: string, extra: Record<string, Handler> = {}): Stub {
  const log: string[] = [];
  const settings: Settings = structuredClone(DEFAULT_SETTINGS);
  const handlers: Record<string, Handler> = {
    'get-settings': () => structuredClone(settings),
    'set-settings': (m) => { Object.assign(settings, m.patch); return structuredClone(settings); },
    'get-stats': () => ({ tab: 3, today: 10, allTime: 1234, day: '2026-12-20' }),
    'engine-status': () => ({ active: 'layer1', statuses: { nano: { state: 'unavailable', detail: 'no' } } }),
    'get-rules-info': () => ({ version: 'r-42', counts: { domains: 5, patterns: 2 } }),
    'hidden-log': () => ({ entries: [] }),
    'enable-tab': () => ({ ok: true }),
    ...extra,
  };
  const chrome: Stub['chrome'] = {
    runtime: {
      id: 'test-ext',
      sendMessage: vi.fn(async (m: Record<string, unknown>) => { log.push(`send:${m.type}`); return handlers[m.type as string]?.(m); }),
      getManifest: () => ({ version: '9.9.9', content_scripts: [{ matches: MATCHES, js: ['content.js'] }] }),
      getURL: (p: string) => `chrome-extension://test-ext/${p}`,
    },
    storage: { onChanged: { addListener: vi.fn() } },
    tabs: {
      query: vi.fn(async () => [{ id: 7, url: tabUrl }]),
      create: vi.fn(async () => ({})),
      sendMessage: vi.fn(async () => ({ ok: true })),
    },
    permissions: {
      contains: vi.fn(async () => false),
      request: vi.fn(async (p: { origins: string[] }) => { log.push(`perm:${p.origins.join(',')}`); return true; }),
    },
  };
  return { log, settings, handlers, chrome };
}

export const sent = (stub: Stub) => stub.chrome.runtime.sendMessage.mock.calls.map((c) => c[0] as { type: string; [k: string]: unknown });
export const patches = (stub: Stub) => sent(stub).filter((m) => m.type === 'set-settings').map((m) => m.patch as Partial<Settings>);
export const click = (node: Element) => node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
