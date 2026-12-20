import type { EngineId, EngineStatus, JudgeInput, SlopJudge, Verdict } from '../shared/types';
import { fetchJson, JudgeHttpError, LOCAL_TIMEOUT_MS, PROBE_TIMEOUT_MS, trimSlash, withTimeout, type FetchLike } from './http';
import { openAiChatJudge, type ResponseFormatMode } from './openai-chat';
import { PREFERRED_OLLAMA_MODELS } from './ollama';

export const LMSTUDIO_ENGINE: EngineId = 'lmstudio';
export const LMSTUDIO_BASE_URL = 'http://localhost:1234/v1';
export const LMSTUDIO_CORS_PREFIX = 'cors-blocked';
export const LMSTUDIO_CORS_FIX = 'In LM Studio: Developer tab → Settings → turn on Enable CORS';

export interface LmStudioModel {
  id: string;
  loaded: boolean;
}

interface V0Models {
  data?: { id?: unknown; type?: unknown; state?: unknown }[];
}

const familyKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9.]/g, '').replace(/\./g, '');

function isChatModel(id: string, type?: unknown): boolean {
  if (type === 'embeddings' || type === 'embedding') return false;
  return !/embed/i.test(id);
}

export function pickLmStudioModel(models: LmStudioModel[]): string | null {
  const chat = models.filter((m) => m.id);
  if (!chat.length) return null;
  const prefer = (list: LmStudioModel[]): string | undefined => {
    for (const pref of PREFERRED_OLLAMA_MODELS) {
      const key = familyKey(pref);
      const hit = list.find((m) => familyKey(m.id.split('/').pop() ?? m.id).includes(key));
      if (hit) return hit.id;
    }
    return undefined;
  };
  const loaded = chat.filter((m) => m.loaded);
  return prefer(loaded) ?? loaded[0]?.id ?? prefer(chat) ?? chat[0].id;
}

export function corsBlockedStatus(): EngineStatus {
  return { state: 'error', detail: `${LMSTUDIO_CORS_PREFIX}: ${LMSTUDIO_CORS_FIX}` };
}

async function portAnswers(fetchImpl: FetchLike, url: string, timeoutMs: number): Promise<boolean> {
  const t = withTimeout(timeoutMs);
  try {
    await fetchImpl(url, { mode: 'no-cors', credentials: 'omit', cache: 'no-store', signal: t.signal });
    return true;
  } catch {
    return false;
  } finally {
    t.done();
  }
}

export type LmStudioProbe =
  | { kind: 'ready'; models: LmStudioModel[]; model: string }
  | { kind: 'no-models' }
  | { kind: 'cors-blocked' }
  | { kind: 'absent' }
  | { kind: 'error'; detail: string };

export async function probeLmStudio(fetchImpl: FetchLike, baseUrl = LMSTUDIO_BASE_URL, timeoutMs = PROBE_TIMEOUT_MS): Promise<LmStudioProbe> {
  const base = trimSlash(baseUrl);
  const root = base.replace(/\/v1$/, '');
  let models: LmStudioModel[] | null = null;
  try {
    const v0 = await fetchJson<V0Models>(fetchImpl, { url: `${root}/api/v0/models`, timeoutMs });
    if (Array.isArray(v0?.data)) {
      models = v0.data
        .filter((m) => typeof m?.id === 'string' && isChatModel(m.id as string, m.type))
        .map((m) => ({ id: m.id as string, loaded: m.state === 'loaded' }));
    }
  } catch (e) {
    if (e instanceof JudgeHttpError && e.status === 0) {
      return (await portAnswers(fetchImpl, `${base}/models`, timeoutMs)) ? { kind: 'cors-blocked' } : { kind: 'absent' };
    }
  }
  if (!models) {
    try {
      const v1 = await fetchJson<V0Models>(fetchImpl, { url: `${base}/models`, timeoutMs });
      if (!Array.isArray(v1?.data)) return { kind: 'error', detail: `Something is running at ${root}, but it is not LM Studio` };
      models = v1.data.filter((m) => typeof m?.id === 'string' && isChatModel(m.id as string)).map((m) => ({ id: m.id as string, loaded: false }));
    } catch (e) {
      if (e instanceof JudgeHttpError && e.status === 0) {
        return (await portAnswers(fetchImpl, `${base}/models`, timeoutMs)) ? { kind: 'cors-blocked' } : { kind: 'absent' };
      }
      return { kind: 'error', detail: `LM Studio: ${(e as Error)?.message ?? 'error'}` };
    }
  }
  const model = pickLmStudioModel(models);
  return model ? { kind: 'ready', models, model } : { kind: 'no-models' };
}

export function createLmStudioJudge(cfg: { baseUrl?: string } = {}, fetchImpl: FetchLike = fetch.bind(globalThis)): SlopJudge {
  const base = trimSlash(cfg.baseUrl || LMSTUDIO_BASE_URL);
  const formatMemo: { mode: ResponseFormatMode } = { mode: 'json_schema' };
  let model: string | null = null;

  const judge: SlopJudge = {
    id: LMSTUDIO_ENGINE,
    label: 'LM Studio',
    remote: false,
    multimodal: false,

    async status(): Promise<EngineStatus> {
      const p = await probeLmStudio(fetchImpl, base);
      switch (p.kind) {
        case 'ready':
          model = p.model;
          return { state: 'ready', model: p.model };
        case 'no-models':
          return { state: 'unavailable', detail: 'LM Studio is running but has no model. Download one in LM Studio (e.g. Qwen3 4B)' };
        case 'cors-blocked':
          return corsBlockedStatus();
        case 'absent':
          return { state: 'unavailable', detail: `LM Studio not detected at ${base.replace(/\/v1$/, '')}` };
        default:
          return { state: 'error', detail: p.detail };
      }
    },

    async judge(input: JudgeInput, signal?: AbortSignal): Promise<Verdict | null> {
      if (!model) {
        const s = await judge.status();
        if (s.state !== 'ready') throw new Error(s.detail ?? 'LM Studio unavailable');
      }
      return openAiChatJudge(
        input,
        {
          fetchImpl,
          url: `${base}/chat/completions`,
          model: model ?? undefined,
          timeoutMs: LOCAL_TIMEOUT_MS,
          engine: LMSTUDIO_ENGINE,
          formatMemo,
        },
        signal,
      );
    },
  };
  return judge;
}
