import { readKey, updateKey, writeKey } from './storage';

export const SYNC_PERIOD_MINUTES = 360;
export const RETRY_DELAY_MINUTES = 5;
export const STALE_AFTER_MS = SYNC_PERIOD_MINUTES * 60_000;
export const MIN_ATTEMPT_GAP_MS = RETRY_DELAY_MINUTES * 60_000;

export type CheckOutcome = 'updated' | 'not-modified' | 'same-version' | 'invalid' | 'older' | 'failed' | 'disabled';

export interface CheckState {
  lastChecked?: number;
  lastUpdated?: number;
  lastAttempt?: number;
  lastError?: string;
  failures: number;
}

export interface Versioned {
  version: string;
}

export interface ResourceSpec<T extends Versioned> {
  name: string;
  url: string;
  storeKey: string;
  checkKey: string;
  retryAlarm: string;
  field: string;
  maxBytes: number;
}

export interface ResourceDeps<T extends Versioned> {
  validate(raw: unknown): T | null;
  loadBundled(): T;
  fetchImpl?: typeof fetch;
  now?(): number;
}

export type StoredResource = {
  version: string;
  fetchedAt: number;
  etag?: string;
  lastModified?: string;
} & Record<string, unknown>;

function datePart(v: string): number[] {
  return (v.split('-')[0] ?? '').split('.').map((x) => (/^\d+$/.test(x) ? Number(x) : NaN));
}

export function compareVersions(a: string, b: string): number {
  const pa = datePart(a);
  const pb = datePart(b);
  if (pa.some(Number.isNaN) || pb.some(Number.isNaN)) {
    const da = a.split('-')[0] ?? '';
    const db = b.split('-')[0] ?? '';
    return da === db ? 0 : da > db ? 1 : -1;
  }
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

function alarmsApi(): typeof chrome.alarms | undefined {
  return (globalThis as { chrome?: typeof chrome }).chrome?.alarms;
}

export function createResourceSync<T extends Versioned>(spec: ResourceSpec<T>) {
  let inflight: Promise<CheckOutcome> | null = null;

  const patchCheck = (patch: Partial<CheckState> | ((s: CheckState) => Partial<CheckState>)): Promise<CheckState> =>
    updateKey<CheckState>('local', spec.checkKey, { failures: 0 }, (s) => ({
      ...s,
      ...(typeof patch === 'function' ? patch(s) : patch),
    }));

  async function scheduleRetry(): Promise<void> {
    const alarms = alarmsApi();
    if (!alarms) return;
    try {
      await alarms.create(spec.retryAlarm, { delayInMinutes: RETRY_DELAY_MINUTES });
    } catch {
      void 0;
    }
  }

  async function readStored(deps: ResourceDeps<T>): Promise<{ record: StoredResource; data: T } | null> {
    const stored = await readKey<StoredResource | null>('local', spec.storeKey, null);
    if (!stored || typeof stored !== 'object' || !stored[spec.field]) return null;
    const data = deps.validate(stored[spec.field]);
    return data ? { record: { ...stored, version: data.version }, data } : null;
  }

  async function runCheck(deps: ResourceDeps<T>, isRetry: boolean): Promise<CheckOutcome> {
    const now = deps.now ?? (() => Date.now());
    const fetchImpl = deps.fetchImpl ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
    const bundled = deps.loadBundled();
    const stored = await readStored(deps);
    await patchCheck({ lastAttempt: now() });

    const headers: Record<string, string> = {};
    if (stored?.record.etag) headers['If-None-Match'] = stored.record.etag;
    if (stored?.record.lastModified) headers['If-Modified-Since'] = stored.record.lastModified;

    let res: Response;
    try {
      res = await fetchImpl(spec.url, {
        headers,
        cache: 'no-cache',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        redirect: 'error',
        mode: 'cors',
      });
    } catch (e) {
      await patchCheck((s) => ({ failures: s.failures + 1, lastError: `network: ${(e as Error)?.message ?? e}` }));
      if (!isRetry) await scheduleRetry();
      return 'failed';
    }

    if (res.status === 304) {
      await patchCheck({ lastChecked: now(), failures: 0, lastError: undefined });
      return 'not-modified';
    }
    if (!res.ok) {
      await patchCheck((s) => ({ failures: s.failures + 1, lastError: `HTTP ${res.status}` }));
      if (!isRetry) await scheduleRetry();
      return 'failed';
    }

    let data: T | null = null;
    try {
      const text = await res.text();
      if (text.length <= spec.maxBytes) data = deps.validate(JSON.parse(text));
    } catch {
      data = null;
    }
    if (!data) {
      await patchCheck({ lastChecked: now(), failures: 0, lastError: `invalid ${spec.name} payload` });
      return 'invalid';
    }
    const floor = stored && compareVersions(stored.record.version, bundled.version) > 0 ? stored.record.version : bundled.version;
    if (compareVersions(data.version, floor) < 0) {
      await patchCheck({ lastChecked: now(), failures: 0, lastError: `rejected downgrade to ${data.version}` });
      return 'older';
    }

    const etag = res.headers.get('ETag') ?? undefined;
    const lastModified = res.headers.get('Last-Modified') ?? undefined;
    if (stored && stored.record.version === data.version) {
      await writeKey('local', spec.storeKey, { ...stored.record, etag, lastModified });
      await patchCheck({ lastChecked: now(), failures: 0, lastError: undefined });
      return 'same-version';
    }
    await writeKey('local', spec.storeKey, { version: data.version, fetchedAt: now(), etag, lastModified, [spec.field]: data });
    await patchCheck({ lastChecked: now(), lastUpdated: now(), failures: 0, lastError: undefined });
    return 'updated';
  }

  function check(deps: ResourceDeps<T>, opts: { isRetry?: boolean } = {}): Promise<CheckOutcome> {
    inflight ??= runCheck(deps, !!opts.isRetry).finally(() => {
      inflight = null;
    });
    return inflight;
  }

  async function checkIfStale(deps: ResourceDeps<T>, enabled: boolean): Promise<CheckOutcome | null> {
    if (!enabled) return null;
    const now = (deps.now ?? (() => Date.now()))();
    const s = await readKey<CheckState>('local', spec.checkKey, { failures: 0 });
    if (s.lastChecked && now - s.lastChecked < STALE_AFTER_MS) return null;
    const gap = s.failures > 0 ? STALE_AFTER_MS : MIN_ATTEMPT_GAP_MS;
    if (s.lastAttempt && now - s.lastAttempt < gap) return null;
    return check(deps);
  }

  async function active(deps: ResourceDeps<T>): Promise<{ data: T; source: 'bundled' | 'remote' }> {
    const bundled = deps.loadBundled();
    const stored = await readStored(deps);
    return stored && compareVersions(stored.record.version, bundled.version) >= 0
      ? { data: stored.data, source: 'remote' }
      : { data: bundled, source: 'bundled' };
  }

  function checkState(): Promise<CheckState> {
    return readKey<CheckState>('local', spec.checkKey, { failures: 0 });
  }

  return { spec, check, checkIfStale, active, readStored, checkState };
}

export type ResourceSync<T extends Versioned> = ReturnType<typeof createResourceSync<T>>;
