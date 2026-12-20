import type { EngineStatus, JudgeInput, SlopJudge, Verdict } from '../shared/types';
import { buildPrompt, parseVerdict, SYSTEM_PROMPT, systemPromptFor, VERDICT_SCHEMA } from './prompt';
import type { OffscreenTransport } from './offscreen-protocol';

type LMParams = { defaultTopK?: number; maxTopK?: number; defaultTemperature?: number; maxTemperature?: number };

type LMStatic = {
  availability(opts?: object): Promise<string>;
  create(opts?: object): Promise<LMSession>;
  params?(): Promise<LMParams>;
};

type LMSession = {
  prompt(input: unknown, opts?: object): Promise<string>;
  clone(opts?: object): Promise<LMSession>;
  destroy(): void;
  measureContextUsage?(input: unknown, opts?: object): Promise<number>;
  measureInputUsage?(input: unknown, opts?: object): Promise<number>;
  contextWindow?: number;
  inputQuota?: number;
  contextUsage?: number;
  inputUsage?: number;
};

type ProgressEvent = Event & { loaded?: number };

export function getLanguageModel(scope: object = globalThis): LMStatic | undefined {
  const lm = (scope as { LanguageModel?: Partial<LMStatic> }).LanguageModel;
  return lm && typeof lm.availability === 'function' && typeof lm.create === 'function' ? (lm as LMStatic) : undefined;
}

const TEXT_IO = {
  expectedInputs: [{ type: 'text', languages: ['en'] }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

const IMAGE_IO = {
  expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }],
  expectedOutputs: [{ type: 'text', languages: ['en'] }],
};

export const NANO_DOWNLOADABLE = 'downloadable';

export function mapAvailability(availability: string, progress?: number): EngineStatus {
  switch (availability) {
    case 'available':
    case 'readily':
      return { state: 'ready', model: 'Gemini Nano' };
    case 'downloading':
      return { state: 'downloading', progress, detail: 'Gemini Nano is downloading' };
    case 'downloadable':
    case 'after-download':
      return { state: 'unavailable', detail: `${NANO_DOWNLOADABLE}: Gemini Nano can be downloaded (one click in the Engine tab)` };
    default:
      return { state: 'unavailable', detail: 'Gemini Nano is not supported on this device or browser' };
  }
}

async function samplingOptions(lm: LMStatic): Promise<object> {
  try {
    const p = await lm.params?.();
    if (!p || typeof p.maxTopK !== 'number' || typeof p.maxTemperature !== 'number') return {};
    return { temperature: Math.min(0.2, p.maxTemperature), topK: Math.max(1, Math.min(3, p.maxTopK)) };
  } catch {
    return {};
  }
}

async function dataUrlToBlob(url: string): Promise<Blob | null> {
  try {
    if (!url.startsWith('data:image/')) return null;
    return await (await fetch(url)).blob();
  } catch {
    return null;
  }
}

function progressMonitor(onProgress: (loaded: number) => void) {
  return (monitor: EventTarget) =>
    monitor.addEventListener('downloadprogress', (e) => {
      const loaded = (e as ProgressEvent).loaded;
      if (typeof loaded === 'number') onProgress(loaded);
    });
}

export class NanoEngine {
  private base: Promise<LMSession> | null = null;
  private imageBase: Promise<LMSession> | null = null;
  private imageUnsupported = false;
  private progress: number | undefined;
  private system = SYSTEM_PROMPT;

  constructor(private readonly scope: object = globalThis) {}

  private lm(): LMStatic | undefined {
    return getLanguageModel(this.scope);
  }

  async status(): Promise<{ status: EngineStatus; multimodal: boolean }> {
    const lm = this.lm();
    if (!lm) {
      return {
        status: { state: 'unavailable', detail: 'Chrome Built-in AI (Prompt API) is not available in this browser' },
        multimodal: false,
      };
    }
    try {
      const availability = await lm.availability(TEXT_IO);
      let multimodal = false;
      if (availability === 'available' && !this.imageUnsupported) {
        try {
          multimodal = (await lm.availability(IMAGE_IO)) === 'available';
        } catch {
          multimodal = false;
        }
      }
      return { status: mapAvailability(availability, this.progress), multimodal };
    } catch (e) {
      return { status: { state: 'error', detail: `Prompt API error: ${(e as Error)?.message ?? e}` }, multimodal: false };
    }
  }

  private async createSession(io: object): Promise<LMSession> {
    const lm = this.lm();
    if (!lm) throw new Error('LanguageModel unavailable');
    return lm.create({
      ...io,
      ...(await samplingOptions(lm)),
      initialPrompts: [{ role: 'system', content: this.system }],
      monitor: progressMonitor((loaded) => {
        this.progress = loaded;
      }),
    });
  }

  private useSystem(system: string): void {
    if (system === this.system) return;
    this.system = system;
    const old = [this.base, this.imageBase];
    this.base = null;
    this.imageBase = null;
    for (const p of old) void p?.then((x) => x.destroy()).catch(() => undefined);
  }

  private session(image: boolean): Promise<LMSession> {
    if (image) {
      this.imageBase ??= this.createSession(IMAGE_IO).catch((e) => {
        this.imageBase = null;
        this.imageUnsupported = true;
        throw e;
      });
      return this.imageBase;
    }
    this.base ??= this.createSession(TEXT_IO).catch((e) => {
      this.base = null;
      throw e;
    });
    return this.base;
  }

  async download(): Promise<EngineStatus> {
    try {
      await this.session(false);
    } catch (e) {
      const s = (await this.status()).status;
      if (s.state === 'unavailable' && s.detail.startsWith(NANO_DOWNLOADABLE)) {
        return { state: 'unavailable', detail: `${NANO_DOWNLOADABLE}: click "Download Gemini Nano" in the popup` };
      }
      return s.state === 'ready' ? { state: 'error', detail: String((e as Error)?.message ?? e) } : s;
    }
    return (await this.status()).status;
  }

  async judge(input: JudgeInput, timeoutMs: number): Promise<Verdict | null> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      this.useSystem(systemPromptFor(input.customPrompt));
      const images = this.imageUnsupported ? [] : (input.images ?? []).slice(0, 2);
      const blobs = (await Promise.all(images.map(dataUrlToBlob))).filter((b): b is Blob => !!b);
      let base: LMSession;
      try {
        base = await this.session(blobs.length > 0);
      } catch (e) {
        if (!blobs.length) throw e;
        blobs.length = 0;
        base = await this.session(false);
      }

      const build = (maxTokens: number): unknown => {
        const p = buildPrompt({ ...input, images: blobs.length ? input.images : undefined }, { maxTokens });
        if (!blobs.length) return p.user;
        return [
          {
            role: 'user',
            content: [{ type: 'text', value: p.user }, ...blobs.map((b) => ({ type: 'image', value: b }))],
          },
        ];
      };

      let content = build(900);
      const measure = base.measureContextUsage ?? base.measureInputUsage;
      const windowSize = base.contextWindow ?? base.inputQuota;
      const used = base.contextUsage ?? base.inputUsage ?? 0;
      if (measure && typeof windowSize === 'number' && Number.isFinite(windowSize)) {
        try {
          const need = await measure.call(base, content);
          const room = windowSize - used - 200;
          if (need > room) content = build(Math.max(150, Math.floor(900 * (room / need) * 0.9)));
        } catch {
          content = build(400);
        }
      }

      const fork = await base.clone({ signal: ctrl.signal });
      try {
        let out: string;
        try {
          out = await fork.prompt(content, {
            responseConstraint: VERDICT_SCHEMA,
            omitResponseConstraintInput: true,
            signal: ctrl.signal,
          });
        } catch (e) {
          if (ctrl.signal.aborted || (e as Error)?.name === 'AbortError') throw e;
          out = await fork.prompt(content, { signal: ctrl.signal });
        }
        return parseVerdict(out, 'nano');
      } finally {
        try {
          fork.destroy();
        } catch {
          void 0;
        }
      }
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createNanoJudge(transport: OffscreenTransport | null, timeoutMs = 10_000): SlopJudge {
  let multimodal = false;
  return {
    id: 'nano',
    label: 'Chrome Nano',
    remote: false,
    get multimodal() {
      return multimodal;
    },
    async status(): Promise<EngineStatus> {
      if (!transport) return { state: 'unavailable', detail: 'Chrome Built-in AI is only available in desktop Chrome' };
      try {
        const r = await transport({ target: 'offscreen', op: 'nano-status' });
        multimodal = r.multimodal;
        return r.status;
      } catch (e) {
        return { state: 'error', detail: `Offscreen document error: ${(e as Error)?.message ?? e}` };
      }
    },
    async judge(input, signal) {
      if (!transport) return null;
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return transport({ target: 'offscreen', op: 'nano-judge', input, timeoutMs });
    },
  };
}

export async function startNanoDownload(onProgress?: (loaded: number) => void): Promise<EngineStatus> {
  const lm = getLanguageModel();
  if (!lm) return { state: 'unavailable', detail: 'Chrome Built-in AI is not available in this browser' };
  try {
    const session = await lm.create({ ...TEXT_IO, monitor: progressMonitor((loaded) => onProgress?.(loaded)) });
    session.destroy();
    return mapAvailability(await lm.availability(TEXT_IO));
  } catch (e) {
    return { state: 'error', detail: `Download failed: ${(e as Error)?.message ?? e}` };
  }
}
