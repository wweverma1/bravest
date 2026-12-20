import type { ByokConfig, EngineStatus, JudgeInput, JudgeUsage, SlopJudge, Verdict } from '../shared/types';
import { CLOUD_TIMEOUT_MS, fetchJson, JudgeHttpError, trimSlash, type FetchLike } from './http';
import { openAiChatJudge, type ResponseFormatMode } from './openai-chat';

export interface OpenAiCompatDeps {
  fetchImpl?: FetchLike;
  hasOrigin?: (originPattern: string) => Promise<boolean>;
  onUsage?: (usage: JudgeUsage) => void;
}

export function originPattern(baseUrl: string): string | null {
  try {
    const u = new URL(baseUrl);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname))) return null;
    return `${u.protocol}//${u.hostname}/*`;
  } catch {
    return null;
  }
}

export function createOpenAiCompatJudge(cfg: ByokConfig, deps: OpenAiCompatDeps = {}): SlopJudge {
  const fetchImpl = deps.fetchImpl ?? fetch.bind(globalThis);
  const base = trimSlash(cfg.baseUrl || '');
  const formatMemo: { mode: ResponseFormatMode } = { mode: 'json_schema' };
  const headers = { Authorization: `Bearer ${cfg.apiKey}` };
  const secrets = [cfg.apiKey];

  function configError(): EngineStatus | null {
    if (!base || !cfg.apiKey || !cfg.model) return { state: 'unavailable', detail: 'Enter Base URL, API key and model' };
    if (!originPattern(base)) return { state: 'error', detail: 'Base URL must be https:// (or http://localhost)' };
    return null;
  }

  const judge: SlopJudge = {
    id: 'byok',
    label: 'BYOK Cloud',
    remote: true,
    multimodal: false,

    async status(): Promise<EngineStatus> {
      const ce = configError();
      if (ce) return ce;
      const pat = originPattern(base)!;
      if (deps.hasOrigin && !(await deps.hasOrigin(pat)))
        return { state: 'unavailable', detail: `Permission for ${pat.replace('/*', '')} not granted; save the BYOK form again` };
      try {
        await fetchJson(fetchImpl, { url: `${base}/models`, headers, secrets, timeoutMs: 6_000 });
        return { state: 'ready', model: cfg.model };
      } catch (e) {
        const st = e instanceof JudgeHttpError ? e.status : -1;
        if (st === 401 || st === 403) return { state: 'error', detail: 'API key rejected (HTTP ' + st + ')' };
        if (st === 404 || st === 405) return { state: 'ready', model: cfg.model, detail: 'Endpoint has no /models; not verified' };
        if (st === 0) return { state: 'error', detail: 'Endpoint unreachable' };
        return { state: 'error', detail: e instanceof Error ? e.message : 'error' };
      }
    },

    async judge(input: JudgeInput, signal?: AbortSignal): Promise<Verdict | null> {
      if (configError()) throw new Error('BYOK not configured');
      try {
        return await openAiChatJudge(
          input,
          {
            fetchImpl,
            url: `${base}/chat/completions`,
            model: cfg.model,
            headers,
            secrets,
            timeoutMs: CLOUD_TIMEOUT_MS,
            engine: 'byok',
            formatMemo,
            onUsage: deps.onUsage,
          },
          signal,
        );
      } catch (e) {
        const msg = e instanceof JudgeHttpError ? e.message : 'BYOK request failed';
        throw new JudgeHttpError(msg, e instanceof JudgeHttpError ? e.status : 0);
      }
    },
  };
  return judge;
}
