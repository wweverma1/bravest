import type { EngineStatus, JudgeInput, SlopJudge, Verdict } from '../shared/types';
import { buildPrompt, dataUrlToBase64, parseVerdict, VERDICT_SCHEMA } from './prompt';
import { fetchJson, JudgeHttpError, LOCAL_TIMEOUT_MS, PROBE_TIMEOUT_MS, trimSlash, type FetchLike } from './http';

export interface OllamaConfig {
  baseUrl: string;
  model: string;
}

export interface OllamaJudge extends SlopJudge {
  models(): Promise<string[]>;
  deepTest(): Promise<EngineStatus>;
}

export const OLLAMA_ORIGINS_HINT =
  'Ollama refused this extension (HTTP 403). Set OLLAMA_ORIGINS=chrome-extension://*,moz-extension://* and restart Ollama (the Bravest setup script does this).';

interface TagsResponse {
  models?: { name?: string; model?: string }[];
}

const norm = (m: string) => (m.includes(':') ? m : `${m}:latest`);

export const PREFERRED_OLLAMA_MODELS = ['qwen3:4b', 'qwen3:1.7b', 'gemma3:4b', 'qwen3:0.6b'];

export function pickOllamaModel(installed: string[], configured: string): { model: string; fallback: boolean } | null {
  if (!installed.length) return null;
  const wanted = configured ? installed.find((m) => norm(m) === norm(configured)) : undefined;
  if (wanted) return { model: wanted, fallback: false };
  for (const pref of PREFERRED_OLLAMA_MODELS) {
    const hit = installed.find((m) => norm(m) === norm(pref));
    if (hit) return { model: hit, fallback: true };
  }
  return { model: installed[0], fallback: true };
}

export function createOllamaJudge(cfg: OllamaConfig, fetchImpl: FetchLike = fetch.bind(globalThis)): OllamaJudge {
  const base = trimSlash(cfg.baseUrl || 'http://localhost:11434');
  let chosenModel: string | null = null;
  let vision = false;
  let thinkSupported = true;

  async function listModels(): Promise<string[]> {
    const r = await fetchJson<TagsResponse>(fetchImpl, { url: `${base}/api/tags`, timeoutMs: PROBE_TIMEOUT_MS });
    if (!r || !Array.isArray(r.models)) throw new JudgeHttpError('not an Ollama server', 0);
    return r.models.map((m) => m.name ?? m.model ?? '').filter(Boolean);
  }

  function describe(e: unknown): EngineStatus {
    if (e instanceof JudgeHttpError && e.status === 403) return { state: 'error', detail: OLLAMA_ORIGINS_HINT };
    if (e instanceof JudgeHttpError && e.status === 0) return { state: 'unavailable', detail: `Ollama not detected at ${base}` };
    return { state: 'error', detail: `Ollama: ${(e as Error)?.message ?? 'unknown error'}` };
  }

  async function detectVision(model: string): Promise<void> {
    try {
      const r = await fetchJson<{ capabilities?: string[] }>(fetchImpl, {
        url: `${base}/api/show`,
        body: { model },
        timeoutMs: PROBE_TIMEOUT_MS,
      });
      vision = Array.isArray(r?.capabilities) && r.capabilities.includes('vision');
    } catch {
      vision = false;
    }
  }

  const judge: OllamaJudge = {
    id: 'ollama',
    label: 'Local Ollama',
    remote: false,
    get multimodal() {
      return vision;
    },

    async models() {
      try {
        return await listModels();
      } catch {
        return [];
      }
    },

    async status(): Promise<EngineStatus> {
      let models: string[];
      try {
        models = await listModels();
      } catch (e) {
        return describe(e);
      }
      if (!models.length) return { state: 'unavailable', detail: 'Ollama is running but has no models. Run: ollama pull ' + cfg.model };
      const picked = pickOllamaModel(models, cfg.model)!;
      const model = picked.model;
      if (model !== chosenModel) {
        chosenModel = model;
        await detectVision(model);
      }
      return {
        state: 'ready',
        model,
        detail: !picked.fallback ? undefined : cfg.model ? `${cfg.model} not installed; auto-picked ${model}` : `Auto-picked ${model}`,
      };
    },

    async deepTest(): Promise<EngineStatus> {
      const s = await judge.status();
      if (s.state !== 'ready') return s;
      try {
        await chat([{ role: 'user', content: 'Reply with {"ok":true}' }], undefined, 20_000);
        return s;
      } catch (e) {
        return describe(e);
      }
    },

    async judge(input: JudgeInput, signal?: AbortSignal): Promise<Verdict | null> {
      if (!chosenModel) {
        const s = await judge.status();
        if (s.state !== 'ready') throw new Error(s.detail ?? 'Ollama unavailable');
      }
      const p = buildPrompt(input, { maxTokens: 1200 });
      const images = vision ? (input.images ?? []).map(dataUrlToBase64).filter((x): x is string => !!x) : [];
      const content = await chat(
        [
          { role: 'system', content: p.system },
          { role: 'user', content: p.user, ...(images.length ? { images } : {}) },
        ],
        signal,
      );
      return content == null ? null : parseVerdict(content, 'ollama');
    },
  };

  async function chat(messages: unknown[], signal?: AbortSignal, timeoutMs = LOCAL_TIMEOUT_MS): Promise<string | null> {
    const body = (withThink: boolean) => ({
      model: chosenModel ?? cfg.model,
      messages,
      stream: false,
      format: VERDICT_SCHEMA,
      keep_alive: '30m',
      ...(withThink ? { think: false } : {}),
      options: { temperature: 0, num_ctx: 4096, num_predict: 160 },
    });
    try {
      const r = await fetchJson<{ message?: { content?: string } }>(fetchImpl, {
        url: `${base}/api/chat`,
        body: body(thinkSupported),
        timeoutMs,
        signal,
      });
      return typeof r?.message?.content === 'string' ? r.message.content : null;
    } catch (e) {
      if (thinkSupported && e instanceof JudgeHttpError && e.status === 400) {
        thinkSupported = false;
        const r = await fetchJson<{ message?: { content?: string } }>(fetchImpl, {
          url: `${base}/api/chat`,
          body: body(false),
          timeoutMs,
          signal,
        });
        return typeof r?.message?.content === 'string' ? r.message.content : null;
      }
      throw e;
    }
  }

  return judge;
}
