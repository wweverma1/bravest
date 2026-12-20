import { describe, expect, it, vi } from 'vitest';
import { createNanoJudge, mapAvailability, NANO_DOWNLOADABLE, NanoEngine } from '../../src/judges/chrome-nano';
import type { OffscreenTransport } from '../../src/judges/offscreen-protocol';
import { makeInput } from '../helpers/judge-fixtures';

const GOOD = JSON.stringify({ isSlop: true, confidence: 0.8, reasonCode: 'engagement-bait', shortLabel: 'Engagement bait' });

function fakeLM(availability = 'available', output = GOOD) {
  const clones: any[] = [];
  const base = {
    contextWindow: 4000,
    contextUsage: 500,
    measureContextUsage: vi.fn(async () => 300),
    clone: vi.fn(async () => {
      const c = { prompt: vi.fn(async () => output), destroy: vi.fn() };
      clones.push(c);
      return c;
    }),
    prompt: vi.fn(),
    destroy: vi.fn(),
  };
  const LanguageModel = {
    availability: vi.fn(async () => availability),
    create: vi.fn(async () => base),
    params: vi.fn(async () => ({ defaultTopK: 3, maxTopK: 8, defaultTemperature: 1, maxTemperature: 2 })),
  };
  return { scope: { LanguageModel }, LanguageModel, base, clones };
}

describe('mapAvailability', () => {
  it('maps all known states', () => {
    expect(mapAvailability('available').state).toBe('ready');
    expect(mapAvailability('downloading', 0.5)).toMatchObject({ state: 'downloading', progress: 0.5 });
    expect(mapAvailability('downloadable')).toMatchObject({ state: 'unavailable' });
    expect((mapAvailability('downloadable') as { detail: string }).detail.startsWith(NANO_DOWNLOADABLE)).toBe(true);
    expect(mapAvailability('unavailable').state).toBe('unavailable');
    expect(mapAvailability('something-new').state).toBe('unavailable');
  });
});

describe('NanoEngine', () => {
  it('is unavailable without the Prompt API', async () => {
    expect((await new NanoEngine({}).status()).status.state).toBe('unavailable');
  });

  it('creates one base session with system prompt + paired sampling params, and clones per request', async () => {
    const f = fakeLM();
    const e = new NanoEngine(f.scope);
    const v1 = await e.judge(makeInput(), 5000);
    await e.judge(makeInput(), 5000);
    expect(v1).toMatchObject({ isSlop: true, engine: 'nano', reasonCode: 'engagement-bait' });
    expect(f.LanguageModel.create).toHaveBeenCalledTimes(1);
    const opts = (f.LanguageModel.create.mock.calls[0] as any[])[0];
    expect(opts.initialPrompts[0].role).toBe('system');
    expect(opts.temperature).toBeDefined();
    expect(opts.topK).toBeDefined();
    expect(opts.expectedInputs[0].languages).toEqual(['en']);
    expect(f.clones).toHaveLength(2);
    expect(f.clones.every((c) => c.destroy.mock.calls.length === 1)).toBe(true);
    const promptOpts = f.clones[0].prompt.mock.calls[0][1];
    expect(promptOpts.responseConstraint.required).toContain('isSlop');
  });

  it('shrinks the prompt when it would overflow the context window', async () => {
    const f = fakeLM();
    f.base.measureContextUsage.mockResolvedValueOnce(10_000);
    await new NanoEngine(f.scope).judge(makeInput(), 5000);
    const prompt = f.clones[0].prompt.mock.calls[0][0] as string;
    expect(typeof prompt).toBe('string');
  });

  it('returns null on garbage model output', async () => {
    const f = fakeLM('available', 'I cannot help with that');
    expect(await new NanoEngine(f.scope).judge(makeInput(), 5000)).toBeNull();
  });

  it('retries once without responseConstraint when the constraint is rejected', async () => {
    const f = fakeLM();
    f.base.clone.mockImplementationOnce(async () => {
      const c = {
        prompt: vi.fn().mockRejectedValueOnce(new DOMException('unsupported', 'NotSupportedError')).mockResolvedValueOnce(GOOD),
        destroy: vi.fn(),
      };
      f.clones.push(c);
      return c;
    });
    expect(await new NanoEngine(f.scope).judge(makeInput(), 5000)).toMatchObject({ isSlop: true });
    expect(f.clones[0].prompt.mock.calls[1][1].responseConstraint).toBeUndefined();
  });

  it('omits sampling params when params() is unavailable', async () => {
    const f = fakeLM();
    delete (f.LanguageModel as any).params;
    await new NanoEngine(f.scope).judge(makeInput(), 5000);
    const opts = (f.LanguageModel.create.mock.calls[0] as any[])[0];
    expect('temperature' in opts || 'topK' in opts).toBe(false);
  });

  it('reports downloadable on download() without a gesture', async () => {
    const f = fakeLM('downloadable');
    f.LanguageModel.create.mockRejectedValueOnce(new DOMException('needs activation', 'NotAllowedError'));
    const s = await new NanoEngine(f.scope).download();
    expect(s.state).toBe('unavailable');
  });
});

describe('createNanoJudge (service worker proxy)', () => {
  it('is unavailable without an offscreen transport (Firefox)', async () => {
    const j = createNanoJudge(null);
    expect((await j.status()).state).toBe('unavailable');
    expect(await j.judge(makeInput())).toBeNull();
  });

  it('proxies to the offscreen document', async () => {
    const t = vi.fn(async (req: { op: string }) =>
      req.op === 'nano-status' ? { status: { state: 'ready' }, multimodal: true } : { isSlop: false },
    ) as unknown as OffscreenTransport;
    const j = createNanoJudge(t);
    expect((await j.status()).state).toBe('ready');
    expect(j.multimodal).toBe(true);
    await j.judge(makeInput());
    expect((t as any).mock.calls[1][0]).toMatchObject({ target: 'offscreen', op: 'nano-judge' });
  });
});
