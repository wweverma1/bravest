import { vi } from 'vitest';
import type { Verdict } from '../../src/shared/types';

export function fakeCache() {
  const map = new Map<string, Verdict>();
  return {
    map,
    get: vi.fn(async (hashes: string[]) => hashes.map((h) => map.get(h) ?? null)),
    put: vi.fn(async (entries: { hash: string; verdict: Verdict }[]) => {
      for (const e of entries) map.set(e.hash, e.verdict);
    }),
  };
}

export function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
