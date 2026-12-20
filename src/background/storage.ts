export type AreaName = 'local' | 'session';

const memoryAreas: Record<AreaName, Map<string, unknown>> = { local: new Map(), session: new Map() };
const chains = new Map<string, Promise<unknown>>();

function storageArea(name: AreaName): chrome.storage.StorageArea | null {
  const storage = (globalThis as { chrome?: typeof chrome }).chrome?.storage;
  const area = storage?.[name];
  return area && typeof area.get === 'function' ? area : null;
}

export async function readKey<T>(name: AreaName, key: string, fallback: T): Promise<T> {
  const area = storageArea(name);
  if (!area || memoryAreas[name].has(key)) return (memoryAreas[name].has(key) ? memoryAreas[name].get(key) : fallback) as T;
  try {
    const got = await area.get(key);
    return (got?.[key] ?? fallback) as T;
  } catch {
    return (memoryAreas[name].has(key) ? memoryAreas[name].get(key) : fallback) as T;
  }
}

export async function writeKey(name: AreaName, key: string, value: unknown): Promise<void> {
  const area = storageArea(name);
  if (!area) {
    memoryAreas[name].set(key, value);
    return;
  }
  try {
    await area.set({ [key]: value });
    memoryAreas[name].delete(key);
  } catch {
    memoryAreas[name].set(key, value);
  }
}

export async function removeKey(name: AreaName, key: string): Promise<void> {
  memoryAreas[name].delete(key);
  const area = storageArea(name);
  if (!area) return;
  try {
    await area.remove(key);
  } catch {
    void 0;
  }
}

export function updateKey<T>(name: AreaName, key: string, fallback: T, fn: (current: T) => T | Promise<T>): Promise<T> {
  const id = `${name}:${key}`;
  const previous = chains.get(id) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      const value = await fn(await readKey(name, key, fallback));
      await writeKey(name, key, value);
      return value;
    });
  chains.set(id, next);
  void next.finally(() => {
    if (chains.get(id) === next) chains.delete(id);
  }).catch(() => undefined);
  return next;
}

export function resetMemoryStorage(): void {
  memoryAreas.local.clear();
  memoryAreas.session.clear();
  chains.clear();
}
