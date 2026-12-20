import type { EngineStatus, JudgeInput, SlopJudge, Verdict } from '../shared/types';
import { neutralize, truncateToBudget } from './prompt';
import type { OffscreenTransport } from './offscreen-protocol';

export const TF_RUNTIME_DIR = 'vendor/transformers/';
export const TF_RUNTIME_FILE = 'transformers.min.js';
export const TF_MODEL_ID = 'onnx-community/answerdotai-ModernBERT-base-ai-detector-ONNX';
export const TF_CACHE_NAME = 'transformers-cache';
export const TF_SLOP_THRESHOLD = 0.9;
export const TF_LABEL = 'AI-text detector (exp.)';

type Classification = { label: string; score: number };
type Classifier = (text: string, opts?: object) => Promise<Classification[] | Classification[][]>;
type TransformersModule = {
  env: {
    allowLocalModels: boolean;
    allowRemoteModels: boolean;
    useBrowserCache?: boolean;
    backends: { onnx: { wasm?: { wasmPaths?: string; numThreads?: number } } };
  };
  pipeline(task: string, model: string, opts?: object): Promise<Classifier>;
};

export function aiProbability(out: Classification[] | Classification[][]): number | null {
  const flat = (Array.isArray(out[0]) ? (out as Classification[][])[0] : (out as Classification[])) ?? [];
  let ai: number | null = null;
  let human: number | null = null;
  for (const c of flat) {
    if (!c || typeof c.score !== 'number') continue;
    const l = String(c.label).toLowerCase();
    if (/(^|[^a-z])(ai|fake|generated|machine|gpt|llm)([^a-z]|$)|label_1/.test(l)) ai = c.score;
    else if (/human|real|label_0/.test(l)) human = c.score;
  }
  if (ai !== null) return ai;
  if (human !== null) return 1 - human;
  return null;
}

export function verdictFromProbability(p: number): Verdict {
  const isSlop = p >= TF_SLOP_THRESHOLD;
  return {
    isSlop,
    confidence: isSlop ? Math.min(0.85, p * 0.9) : Math.min(0.85, (1 - p) * 0.9),
    reasonCode: isSlop ? 'model-judgement' : 'clean',
    shortLabel: isSlop ? TF_LABEL : 'Looks fine',
    layer: 2,
    engine: 'transformers',
  };
}

export class TransformersEngine {
  private classifier: Promise<Classifier> | null = null;

  constructor(
    private readonly resolveUrl: (path: string) => string = (p) => chrome.runtime.getURL(p),
    private readonly importer: (url: string) => Promise<unknown> = (url) => import(url),
  ) {}

  private async runtimeBundled(): Promise<boolean> {
    try {
      const r = await fetch(this.resolveUrl(TF_RUNTIME_DIR + TF_RUNTIME_FILE), { method: 'HEAD' });
      return r.ok;
    } catch {
      return false;
    }
  }

  private async modelCached(): Promise<boolean> {
    try {
      if (typeof caches === 'undefined') return false;
      const cache = await caches.open(TF_CACHE_NAME);
      const keys = await cache.keys();
      return keys.some((k) => k.url.includes(TF_MODEL_ID));
    } catch {
      return false;
    }
  }

  private load(): Promise<Classifier> {
    this.classifier ??= (async () => {
      const mod = (await this.importer(this.resolveUrl(TF_RUNTIME_DIR + TF_RUNTIME_FILE))) as TransformersModule;
      mod.env.allowLocalModels = false;
      mod.env.allowRemoteModels = true;
      mod.env.useBrowserCache = true;
      const wasm = (mod.env.backends.onnx.wasm ??= {});
      wasm.wasmPaths = this.resolveUrl(TF_RUNTIME_DIR);
      wasm.numThreads = 1;
      return mod.pipeline('text-classification', TF_MODEL_ID, { dtype: 'q8' });
    })().catch((e) => {
      this.classifier = null;
      throw e;
    });
    return this.classifier;
  }

  async status(load: boolean): Promise<EngineStatus> {
    if (!(await this.runtimeBundled())) {
      return { state: 'unavailable', detail: 'Experimental: the Transformers.js runtime is not bundled in this build' };
    }
    if (this.classifier) {
      try {
        await this.classifier;
        return { state: 'ready', model: TF_MODEL_ID, detail: 'Experimental AI-text detector' };
      } catch (e) {
        return { state: 'error', detail: `Model failed to load: ${(e as Error)?.message ?? e}` };
      }
    }
    if (!load && !(await this.modelCached())) {
      return { state: 'unavailable', detail: 'Experimental: select this engine to download the detector model' };
    }
    this.load().catch(() => undefined);
    return { state: 'downloading', detail: 'Loading the experimental detector model' };
  }

  async judge(input: JudgeInput, timeoutMs: number): Promise<Verdict | null> {
    const text = truncateToBudget(neutralize([input.item.title, input.item.text].filter(Boolean).join('\n')), 2000);
    if (text.length < 80) return null;
    const classify = await this.load();
    const result = await Promise.race([
      classify(text, { top_k: null }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timed out')), timeoutMs)),
    ]);
    const p = aiProbability(result);
    return p === null ? null : verdictFromProbability(p);
  }
}

export function createTransformersJudge(
  transport: OffscreenTransport | null,
  options: { allowDownload: boolean; timeoutMs?: number },
): SlopJudge {
  return {
    id: 'transformers',
    label: 'Transformers.js (experimental)',
    remote: false,
    multimodal: false,
    async status(): Promise<EngineStatus> {
      if (!transport) return { state: 'unavailable', detail: 'Not available in this browser build' };
      try {
        return await transport({ target: 'offscreen', op: 'tf-status', load: options.allowDownload });
      } catch (e) {
        return { state: 'error', detail: `Offscreen document error: ${(e as Error)?.message ?? e}` };
      }
    },
    async judge(input, signal) {
      if (!transport) return null;
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return transport({ target: 'offscreen', op: 'tf-judge', input, timeoutMs: options.timeoutMs ?? 8_000 });
    },
  };
}
