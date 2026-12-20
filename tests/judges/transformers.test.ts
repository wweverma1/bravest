import { describe, expect, it, vi } from 'vitest';
import { aiProbability, createTransformersJudge, TransformersEngine, TF_SLOP_THRESHOLD, verdictFromProbability } from '../../src/judges/transformers';
import { makeInput, makeItem } from '../helpers/judge-fixtures';

describe('transformers helpers', () => {
  it('maps common detector labels', () => {
    expect(aiProbability([{ label: 'AI', score: 0.97 }, { label: 'Human', score: 0.03 }])).toBe(0.97);
    expect(aiProbability([{ label: 'Real', score: 0.8 }])).toBeCloseTo(0.2);
    expect(aiProbability([[{ label: 'LABEL_1', score: 0.6 }]])).toBe(0.6);
    expect(aiProbability([{ label: 'POSITIVE', score: 0.9 }])).toBeNull();
  });

  it('only flags slop above the threshold, with capped confidence', () => {
    expect(verdictFromProbability(TF_SLOP_THRESHOLD - 0.01).isSlop).toBe(false);
    const v = verdictFromProbability(0.99);
    expect(v.isSlop).toBe(true);
    expect(v.confidence).toBeLessThanOrEqual(0.85);
    expect(v.shortLabel.length).toBeLessThanOrEqual(32);
  });
});

describe('TransformersEngine', () => {
  it('is unavailable when the runtime is not bundled', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    const e = new TransformersEngine((p) => `chrome-extension://x/${p}`, async () => ({}));
    expect((await e.status(true)).state).toBe('unavailable');
    vi.unstubAllGlobals();
  });

  it('loads the runtime from the extension package and classifies', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 200 })));
    const classifier = vi.fn(async () => [{ label: 'ai', score: 0.95 }]);
    const env = { allowLocalModels: true, allowRemoteModels: false, backends: { onnx: { wasm: {} as any } } };
    const importer = vi.fn(async (_url: string) => ({ env, pipeline: vi.fn(async () => classifier) }));
    const e = new TransformersEngine((p) => `chrome-extension://x/${p}`, importer);
    expect((await e.status(true)).state).toBe('downloading');
    const v = await e.judge(makeInput({ item: makeItem({ text: 'x'.repeat(200) }) }), 1000);
    expect(v).toMatchObject({ isSlop: true, engine: 'transformers' });
    expect(importer.mock.calls[0][0]).toBe('chrome-extension://x/vendor/transformers/transformers.min.js');
    expect(env.backends.onnx.wasm.wasmPaths).toBe('chrome-extension://x/vendor/transformers/');
    expect(env.allowLocalModels).toBe(false);
    expect((await e.status(false)).state).toBe('ready');
    vi.unstubAllGlobals();
  });

  it('skips very short text', async () => {
    const e = new TransformersEngine((p) => p, async () => ({}));
    expect(await e.judge(makeInput({ item: makeItem({ text: 'short' }) }), 1000)).toBeNull();
  });

  it('judge proxy is unavailable without offscreen', async () => {
    expect((await createTransformersJudge(null, { allowDownload: false }).status()).state).toBe('unavailable');
  });
});
