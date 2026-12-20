import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JudgeQueue, MAX_BATCH, Semaphore, gateSweep } from '../../src/background/queue';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import type { Settings, SlopJudge, Verdict } from '../../src/shared/types';
import { makeHeuristics, makeItem } from '../helpers/judge-fixtures';
import { deferred, fakeCache } from './fakes';

const SLOP: Verdict = { isSlop: true, confidence: 0.9, reasonCode: 'model-judgement', shortLabel: 'x', layer: 2 };

function makeJudge(over: Partial<SlopJudge> = {}, impl?: SlopJudge['judge']): SlopJudge & { judge: ReturnType<typeof vi.fn> } {
  return {
    id: 'ollama',
    label: 'x',
    remote: false,
    multimodal: false,
    status: async () => ({ state: 'ready' }),
    ...over,
    judge: vi.fn(impl ?? (async () => SLOP)),
  } as any;
}

const req = (hash: string, domain = 'www.reddit.com') => ({ item: makeItem({ hash, domain }), heuristics: makeHeuristics() });

describe('JudgeQueue', () => {
  let settings: Settings;
  beforeEach(() => {
    settings = structuredClone(DEFAULT_SETTINGS);
  });

  it('returns cached verdicts without calling the judge and caches new ones', async () => {
    const cache = fakeCache();
    cache.map.set('a', { ...SLOP, isSlop: false, reasonCode: 'user-override' });
    const judge = makeJudge();
    const q = new JudgeQueue({ getSettings: async () => settings, cache: () => cache, resolveJudge: async () => judge });
    const out = await q.judgeBatch([req('a'), req('b')]);
    expect(out[0]?.reasonCode).toBe('user-override');
    expect(out[1]).toMatchObject({ isSlop: true, engine: 'ollama', layer: 2 });
    expect(judge.judge).toHaveBeenCalledTimes(1);
    expect(cache.map.get('b')).toBeTruthy();
  });

  it('keeps results index-aligned and returns nulls when no engine', async () => {
    const q = new JudgeQueue({ getSettings: async () => settings, cache: () => fakeCache(), resolveJudge: async () => null });
    expect(await q.judgeBatch([req('a'), req('b')])).toEqual([null, null]);
  });

  it('returns nulls when disabled', async () => {
    settings.enabled = false;
    const judge = makeJudge();
    const q = new JudgeQueue({ getSettings: async () => settings, cache: () => fakeCache(), resolveJudge: async () => judge });
    expect(await q.judgeBatch([req('a')])).toEqual([null]);
    expect(judge.judge).not.toHaveBeenCalled();
  });

  it('dedupes identical in-flight hashes across batches', async () => {
    const d = deferred<Verdict>();
    const judge = makeJudge({}, () => d.promise);
    const q = new JudgeQueue({ getSettings: async () => settings, cache: () => fakeCache(), resolveJudge: async () => judge });
    const p1 = q.judgeBatch([req('same')]);
    const p2 = q.judgeBatch([req('same'), req('same')]);
    await vi.waitFor(() => expect(judge.judge).toHaveBeenCalledTimes(1));
    d.resolve(SLOP);
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1[0]?.isSlop).toBe(true);
    expect(r2.every((v) => v?.isSlop)).toBe(true);
    expect(judge.judge).toHaveBeenCalledTimes(1);
    expect(q.inflightCount).toBe(0);
  });

  it('limits local engines to concurrency 1 and remote to 3', async () => {
    for (const [remote, limit] of [[false, 1], [true, 3]] as const) {
      let active = 0;
      let peak = 0;
      const judge = makeJudge({ remote, id: remote ? 'byok' : 'ollama' }, async () => {
        active++;
        peak = Math.max(peak, active);
        await new Promise((r) => setTimeout(r, 5));
        active--;
        return SLOP;
      });
      const q = new JudgeQueue({ getSettings: async () => settings, cache: () => fakeCache(), resolveJudge: async () => judge });
      await q.judgeBatch(Array.from({ length: 8 }, (_, i) => req('h' + i)));
      expect(peak).toBe(limit);
    }
  });

  it('rate-limits remote judges per minute', async () => {
    let t = 0;
    const judge = makeJudge({ remote: true, id: 'byok' });
    const q = new JudgeQueue({
      getSettings: async () => settings,
      cache: () => fakeCache(),
      resolveJudge: async () => judge,
      now: () => t,
      byokPerMinute: 2,
    });
    const out = await q.judgeBatch([req('1'), req('2'), req('3')]);
    expect(out.filter(Boolean)).toHaveLength(2);
    t = 61_000;
    expect((await q.judgeBatch([req('3')]))[0]).toBeTruthy();
  });

  it('never sends sensitive-domain items to remote judges', async () => {
    const judge = makeJudge({ remote: true, id: 'byok' });
    const q = new JudgeQueue({ getSettings: async () => settings, cache: () => fakeCache(), resolveJudge: async () => judge });
    const out = await q.judgeBatch([req('x', 'mail.google.com'), req('y', 'www.reddit.com')]);
    expect(out[0]).toBeNull();
    expect(out[1]).toBeTruthy();
    expect(judge.judge).toHaveBeenCalledTimes(1);
    expect(judge.judge.mock.calls[0][0].item.domain).toBe('www.reddit.com');
  });

  it('swallows judge errors as null and does not cache null', async () => {
    const cache = fakeCache();
    const judge = makeJudge({}, async () => {
      throw new Error('boom');
    });
    const q = new JudgeQueue({ getSettings: async () => settings, cache: () => cache, resolveJudge: async () => judge });
    expect(await q.judgeBatch([req('a')])).toEqual([null]);
    expect(cache.put).not.toHaveBeenCalled();
  });

  it('fetches images only for multimodal judges', async () => {
    const fetchImages = vi.fn(async () => ['data:image/jpeg;base64,AA==']);
    const judge = makeJudge({ multimodal: true });
    const q = new JudgeQueue({ getSettings: async () => settings, cache: () => fakeCache(), resolveJudge: async () => judge, fetchImages });
    await q.judgeBatch([{ item: makeItem({ hash: 'i', mediaUrls: ['https://i.ytimg.com/vi/x/hq.jpg'] }), heuristics: makeHeuristics() }]);
    expect(fetchImages).toHaveBeenCalledWith(['https://i.ytimg.com/vi/x/hq.jpg']);
    expect(judge.judge.mock.calls[0][0].images).toEqual(['data:image/jpeg;base64,AA==']);
  });

  it('caps batch size and ignores malformed items', async () => {
    const judge = makeJudge();
    const q = new JudgeQueue({ getSettings: async () => settings, cache: () => fakeCache(), resolveJudge: async () => judge });
    const items = [...Array.from({ length: MAX_BATCH + 3 }, (_, i) => req('k' + i)), { item: null, heuristics: null } as any];
    const out = await q.judgeBatch(items);
    expect(out).toHaveLength(MAX_BATCH + 4);
    expect(out.slice(MAX_BATCH).every((v) => v === null)).toBe(true);
  });
});

describe('AI sweep of unsuspicious posts', () => {
  const sweep = (hash: string) => ({ ...req(hash), sweep: true });

  it('runs sweeps on a local AI and only hides when it is confident', async () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    const verdicts: Record<string, Verdict> = {
      sure: { ...SLOP, confidence: 0.95 },
      maybe: { ...SLOP, confidence: 0.85 },
    };
    const judge = makeJudge({}, async (input) => verdicts[input.item.hash]);
    const q = new JudgeQueue({ getSettings: async () => settings, cache: () => fakeCache(), resolveJudge: async () => judge });
    const out = await q.judgeBatch([sweep('sure'), sweep('maybe'), req('maybe2')]);
    expect(out[0]).toMatchObject({ isSlop: true });
    expect(out[1]).toMatchObject({ isSlop: false, reasonCode: 'clean' });
    expect(judge.judge).toHaveBeenCalledTimes(3);
  });

  it('never sends sweeps to a paid remote key', async () => {
    const settings = structuredClone(DEFAULT_SETTINGS);
    const judge = makeJudge({ id: 'byok', remote: true });
    const q = new JudgeQueue({ getSettings: async () => settings, cache: () => fakeCache(), resolveJudge: async () => judge });
    const out = await q.judgeBatch([sweep('a')]);
    expect(out).toEqual([null]);
    expect(judge.judge).not.toHaveBeenCalled();
  });

  it('keeps a confident judgement as is', () => {
    expect(gateSweep({ ...SLOP, confidence: 0.95 }, true).isSlop).toBe(true);
    expect(gateSweep({ ...SLOP, confidence: 0.5 }, false).isSlop).toBe(true);
    expect(gateSweep({ ...SLOP, confidence: 0.5 }, true).isSlop).toBe(false);
  });
});

describe('Semaphore', () => {
  it('releases waiters in order', async () => {
    const s = new Semaphore(1);
    const r1 = await s.acquire();
    let got = false;
    const p = s.acquire().then((r) => ((got = true), r));
    await Promise.resolve();
    expect(got).toBe(false);
    r1();
    (await p)();
    expect(s.running).toBe(0);
  });
});
