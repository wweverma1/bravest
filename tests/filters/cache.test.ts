import 'fake-indexeddb/auto';
import { MODEL_VERDICT_TTL_MS, VerdictCache } from '../../src/filters/cache';
import type { Verdict } from '../../src/shared/types';

const slop: Verdict = { isSlop: true, confidence: 0.9, reasonCode: 'model-judgement', shortLabel: 'Generic AI template', layer: 2, engine: 'ollama' };
const override: Verdict = { isSlop: false, confidence: 1, reasonCode: 'user-override', shortLabel: 'Not slop', layer: 1 };

let n = 0;
const dbName = () => `bravest-test-${Date.now()}-${n++}`;

function clock(start = 1_000_000) {
  let now = start;
  return { now: () => now, advance: (ms: number) => { now += ms; } };
}

describe('VerdictCache (IndexedDB)', () => {
  it('returns verdicts in request order with nulls for misses', async () => {
    const cache = new VerdictCache(dbName());
    await cache.put([{ hash: 'a', verdict: slop }, { hash: 'c', verdict: override }]);
    expect(await cache.get(['c', 'b', 'a'])).toEqual([override, null, slop]);
    expect(await cache.get([])).toEqual([]);
    expect(await cache.count()).toBe(2);
  });

  it('expires model verdicts after 30 days but keeps user overrides', async () => {
    const c = clock();
    const cache = new VerdictCache(dbName(), 50000, c.now);
    await cache.put([{ hash: 'model', verdict: slop }, { hash: 'user', verdict: override }]);
    c.advance(MODEL_VERDICT_TTL_MS - 1000);
    expect(await cache.get(['model', 'user'])).toEqual([slop, override]);
    c.advance(2000);
    expect(await cache.get(['model', 'user'])).toEqual([null, override]);
    c.advance(MODEL_VERDICT_TTL_MS * 10);
    expect(await cache.get(['user'])).toEqual([override]);
  });

  it('never lets a model verdict overwrite a user override', async () => {
    const cache = new VerdictCache(dbName());
    await cache.put([{ hash: 'h', verdict: override }]);
    await cache.put([{ hash: 'h', verdict: slop }]);
    expect(await cache.get(['h'])).toEqual([override]);
  });

  it('prunes oldest model verdicts beyond maxEntries and spares overrides', async () => {
    const c = clock();
    const cache = new VerdictCache(dbName(), 3, c.now);
    await cache.put([{ hash: 'keep-me', verdict: override }]);
    for (const h of ['m1', 'm2', 'm3', 'm4']) {
      c.advance(10);
      await cache.put([{ hash: h, verdict: slop }]);
    }
    expect(await cache.count()).toBe(3);
    expect(await cache.get(['keep-me', 'm1', 'm2', 'm3', 'm4'])).toEqual([override, null, null, slop, slop]);
  });

  it('clear() empties the store', async () => {
    const cache = new VerdictCache(dbName());
    await cache.put([{ hash: 'x', verdict: slop }]);
    await cache.clear();
    expect(await cache.count()).toBe(0);
  });
});

describe('VerdictCache (no IndexedDB)', () => {
  it('falls back to memory with the same semantics', async () => {
    const saved = globalThis.indexedDB;
    Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true, writable: true });
    try {
      const c = clock();
      const cache = new VerdictCache(dbName(), 2, c.now);
      await cache.put([{ hash: 'u', verdict: override }, { hash: 'a', verdict: slop }]);
      c.advance(1);
      await cache.put([{ hash: 'b', verdict: slop }]);
      expect(await cache.count()).toBe(2);
      expect(await cache.get(['u', 'a', 'b'])).toEqual([override, null, slop]);
      await cache.put([{ hash: 'u', verdict: slop }]);
      expect(await cache.get(['u'])).toEqual([override]);
      c.advance(MODEL_VERDICT_TTL_MS + 1);
      expect(await cache.get(['u', 'b'])).toEqual([override, null]);
    } finally {
      Object.defineProperty(globalThis, 'indexedDB', { value: saved, configurable: true, writable: true });
    }
  });
});
