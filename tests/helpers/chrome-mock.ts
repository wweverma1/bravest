import { vi } from 'vitest';

type Listener = (...args: any[]) => any;

export interface MockEvent {
  addListener: (fn: Listener) => void;
  removeListener: (fn: Listener) => void;
  hasListener: (fn: Listener) => boolean;
  listeners: Listener[];
  dispatch: (...args: any[]) => any[];
}

export function createEvent(): MockEvent {
  const listeners: Listener[] = [];
  return {
    listeners,
    addListener: (fn) => void listeners.push(fn),
    removeListener: (fn) => {
      const i = listeners.indexOf(fn);
      if (i >= 0) listeners.splice(i, 1);
    },
    hasListener: (fn) => listeners.includes(fn),
    dispatch: (...args) => listeners.map((fn) => fn(...args)),
  };
}

export function createStorageArea(initial: Record<string, unknown> = {}) {
  const data: Record<string, unknown> = structuredClone(initial);
  const onChanged = createEvent();
  const area = {
    data,
    onChanged,
    get: vi.fn(async (keys?: string | string[] | Record<string, unknown> | null) => {
      if (keys == null) return structuredClone(data);
      const list = typeof keys === 'string' ? [keys] : Array.isArray(keys) ? keys : Object.keys(keys);
      const out: Record<string, unknown> = {};
      for (const k of list) {
        if (k in data) out[k] = structuredClone(data[k]);
        else if (keys && typeof keys === 'object' && !Array.isArray(keys)) out[k] = (keys as Record<string, unknown>)[k];
      }
      return out;
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data[k], newValue: structuredClone(v) };
        data[k] = structuredClone(v);
      }
      onChanged.dispatch(changes);
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      for (const k of typeof keys === 'string' ? [keys] : keys) delete data[k];
    }),
    clear: vi.fn(async () => {
      for (const k of Object.keys(data)) delete data[k];
    }),
  };
  return area;
}

export interface ChromeMockOptions {
  id?: string;
  grantedOrigins?: string[];
  withSession?: boolean;
  local?: Record<string, unknown>;
}

export function createChromeMock(opts: ChromeMockOptions = {}) {
  const id = opts.id ?? 'testextensionid';
  const granted = new Set(opts.grantedOrigins ?? []);
  const registered: chrome.scripting.RegisteredContentScript[] = [];
  const alarms = new Map<string, { name: string; periodInMinutes?: number; scheduledTime: number }>();
  const local = createStorageArea(opts.local);
  const session = opts.withSession === false ? undefined : createStorageArea();
  const storageOnChanged = createEvent();
  local.onChanged.addListener((c: unknown) => storageOnChanged.dispatch(c, 'local'));
  session?.onChanged.addListener((c: unknown) => storageOnChanged.dispatch(c, 'session'));

  const mock = {
    runtime: {
      id,
      getURL: (p: string) => `chrome-extension://${id}/${p.replace(/^\//, '')}`,
      sendMessage: vi.fn(async (_msg: unknown) => undefined as unknown),
      getContexts: vi.fn(async () => [] as unknown[]),
      onMessage: createEvent(),
      onInstalled: createEvent(),
      onStartup: createEvent(),
      lastError: undefined as undefined | { message: string },
    },
    storage: { local, session, onChanged: storageOnChanged },
    action: {
      setBadgeText: vi.fn(async () => undefined),
      setBadgeBackgroundColor: vi.fn(async () => undefined),
      setBadgeTextColor: vi.fn(async () => undefined),
      setIcon: vi.fn(async (_details: unknown) => undefined),
    },
    alarms: {
      create: vi.fn(async (name: string, info: { delayInMinutes?: number; periodInMinutes?: number }) => {
        alarms.set(name, { name, periodInMinutes: info.periodInMinutes, scheduledTime: Date.now() + (info.delayInMinutes ?? 0) * 60_000 });
      }),
      get: vi.fn(async (name: string) => alarms.get(name)),
      clear: vi.fn(async (name: string) => alarms.delete(name)),
      onAlarm: createEvent(),
      _alarms: alarms,
    },
    permissions: {
      contains: vi.fn(async (p: { origins?: string[] }) => (p.origins ?? []).every((o) => granted.has(o))),
      request: vi.fn(async (p: { origins?: string[] }) => {
        (p.origins ?? []).forEach((o) => granted.add(o));
        return true;
      }),
      onAdded: createEvent(),
      onRemoved: createEvent(),
      _granted: granted,
    },
    scripting: {
      registerContentScripts: vi.fn(async (scripts: chrome.scripting.RegisteredContentScript[]) => {
        registered.push(...scripts);
      }),
      unregisterContentScripts: vi.fn(async (filter?: { ids?: string[] }) => {
        for (let i = registered.length - 1; i >= 0; i--) if (!filter?.ids || filter.ids.includes(registered[i].id)) registered.splice(i, 1);
      }),
      getRegisteredContentScripts: vi.fn(async (filter?: { ids?: string[] }) =>
        registered.filter((s) => !filter?.ids || filter.ids.includes(s.id)),
      ),
      executeScript: vi.fn(async () => [] as unknown[]),
      _registered: registered,
    },
    tabs: {
      sendMessage: vi.fn(async () => undefined as unknown),
      query: vi.fn(async () => [] as unknown[]),
      create: vi.fn(async (_props: { url?: string }) => ({ id: 1000 }) as unknown),
      onUpdated: createEvent(),
      onRemoved: createEvent(),
    },
    contextMenus: {
      create: vi.fn(),
      removeAll: vi.fn((cb?: () => void) => cb?.()),
      onClicked: createEvent(),
    },
    offscreen: {
      createDocument: vi.fn(async () => undefined),
      closeDocument: vi.fn(async () => undefined),
      Reason: { WORKERS: 'WORKERS', DOM_PARSER: 'DOM_PARSER' },
    },
  };
  return mock;
}

export type ChromeMock = ReturnType<typeof createChromeMock>;

export function installChromeMock(opts: ChromeMockOptions = {}): ChromeMock {
  const mock = createChromeMock(opts);
  (globalThis as unknown as { chrome: unknown }).chrome = mock;
  return mock;
}

export function uninstallChromeMock(): void {
  delete (globalThis as unknown as { chrome?: unknown }).chrome;
}

export function sendToListener(
  mock: ChromeMock,
  msg: unknown,
  sender: Partial<chrome.runtime.MessageSender> = {},
): Promise<unknown> {
  return new Promise((resolve) => {
    const handled = mock.runtime.onMessage.listeners.map((fn) => fn(msg, { id: mock.runtime.id, ...sender }, resolve));
    if (!handled.some((r) => r === true)) resolve(undefined);
  });
}
