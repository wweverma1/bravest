import type { EngineStatus, JudgeInput, SlopJudge, Verdict } from '../shared/types';
import { fetchJson, JudgeHttpError, LOCAL_TIMEOUT_MS, PROBE_TIMEOUT_MS, trimSlash, type FetchLike } from './http';
import { openAiChatJudge, type ResponseFormatMode } from './openai-chat';

export interface LlamaCppConfig {
  baseUrl: string;
}

interface PropsResponse {
  total_slots?: number;
  build_info?: string;
  model_path?: string;
  modalities?: { vision?: boolean };
}
interface ModelsResponse {
  object?: string;
  data?: { id?: string; owned_by?: string; architecture?: { input_modalities?: string[] } }[];
}

export interface Identity {
  isLlamaServer: boolean;
  model?: string;
  vision: boolean;
}

export function identify(props: unknown, models: unknown): Identity {
  const p = (props && typeof props === 'object' ? props : {}) as PropsResponse;
  const m = (models && typeof models === 'object' ? models : {}) as ModelsResponse;
  const entry = Array.isArray(m.data) ? m.data.find((d) => d && d.owned_by === 'llamacpp') : undefined;
  const propsOk = typeof p.total_slots === 'number' && (typeof p.build_info === 'string' || typeof p.model_path === 'string');
  const modelsOk = m.object === 'list' && !!entry;
  const vision = p.modalities?.vision === true || !!entry?.architecture?.input_modalities?.includes('image');
  return { isLlamaServer: propsOk || modelsOk, model: entry?.id, vision };
}

export function createLlamaCppJudge(cfg: LlamaCppConfig, fetchImpl: FetchLike = fetch.bind(globalThis)): SlopJudge {
  const base = trimSlash(cfg.baseUrl || 'http://localhost:8080');
  const formatMemo: { mode: ResponseFormatMode } = { mode: 'json_schema' };
  let ident: Identity | null = null;

  const get = (path: string) =>
    fetchJson(fetchImpl, { url: base + path, timeoutMs: PROBE_TIMEOUT_MS }).catch((e: unknown) => {
      if (e instanceof JudgeHttpError && e.status === 503) throw e;
      return null;
    });

  const judge: SlopJudge = {
    id: 'llamacpp',
    label: 'llama.cpp',
    remote: false,
    get multimodal() {
      return ident?.vision ?? false;
    },

    async status(): Promise<EngineStatus> {
      try {
        await fetchJson(fetchImpl, { url: `${base}/health`, timeoutMs: PROBE_TIMEOUT_MS });
      } catch (e) {
        if (e instanceof JudgeHttpError && e.status === 503) return { state: 'downloading', detail: 'llama-server is loading the model' };
        if (e instanceof JudgeHttpError && e.status === 0) return { state: 'unavailable', detail: `llama-server not detected at ${base}` };
      }
      let props: unknown = null;
      let models: unknown = null;
      try {
        [props, models] = await Promise.all([get('/props'), get('/v1/models')]);
      } catch {
        return { state: 'downloading', detail: 'llama-server is loading the model' };
      }
      const id = identify(props, models);
      if (!id.isLlamaServer) {
        ident = null;
        return { state: 'unavailable', detail: `Something is running at ${base}, but it is not llama-server` };
      }
      ident = id;
      return { state: 'ready', model: id.model?.split(/[\\/]/).pop() };
    },

    async judge(input: JudgeInput, signal?: AbortSignal): Promise<Verdict | null> {
      if (!ident) {
        const s = await judge.status();
        if (s.state !== 'ready') throw new Error(s.detail ?? 'llama-server unavailable');
      }
      return openAiChatJudge(
        input,
        {
          fetchImpl,
          url: `${base}/v1/chat/completions`,
          model: ident?.model,
          timeoutMs: LOCAL_TIMEOUT_MS,
          engine: 'llamacpp',
          images: ident?.vision ? input.images : undefined,
          formatMemo,
          extraBody: { cache_prompt: true, chat_template_kwargs: { enable_thinking: false } },
        },
        signal,
      );
    },
  };
  return judge;
}
