import type { EngineId, JudgeInput, Verdict } from '../shared/types';
import { buildPrompt, parseVerdict, VERDICT_SCHEMA } from './prompt';
import { fetchJson, JudgeHttpError, type FetchLike } from './http';

export type ResponseFormatMode = 'json_schema' | 'json_object' | 'none';
const ORDER: ResponseFormatMode[] = ['json_schema', 'json_object', 'none'];

export interface OpenAiChatOptions {
  fetchImpl: FetchLike;
  url: string;
  model?: string;
  headers?: Record<string, string>;
  secrets?: string[];
  timeoutMs: number;
  maxTokens?: number;
  engine: EngineId;
  images?: string[];
  formatMemo: { mode: ResponseFormatMode };
  extraBody?: Record<string, unknown>;
}

function responseFormat(mode: ResponseFormatMode): Record<string, unknown> | undefined {
  if (mode === 'json_schema')
    return { type: 'json_schema', json_schema: { name: 'slop_verdict', strict: true, schema: VERDICT_SCHEMA } };
  if (mode === 'json_object') return { type: 'json_object' };
  return undefined;
}

interface ChatResponse {
  choices?: { message?: { content?: unknown } }[];
}

function contentText(c: unknown): string | null {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('');
  return null;
}

export async function openAiChatJudge(input: JudgeInput, o: OpenAiChatOptions, signal?: AbortSignal): Promise<Verdict | null> {
  const p = buildPrompt(input, { maxTokens: 1200 });
  const userContent: unknown = o.images?.length
    ? [{ type: 'text', text: p.user }, ...o.images.map((url) => ({ type: 'image_url', image_url: { url } }))]
    : p.user;
  const messages = [
    { role: 'system', content: p.system },
    { role: 'user', content: userContent },
  ];

  let idx = ORDER.indexOf(o.formatMemo.mode);
  for (; idx < ORDER.length; idx++) {
    const mode = ORDER[idx];
    const body: Record<string, unknown> = {
      ...(o.model ? { model: o.model } : {}),
      messages,
      temperature: 0,
      max_tokens: o.maxTokens ?? 160,
      stream: false,
      ...o.extraBody,
    };
    const rf = responseFormat(mode);
    if (rf) body.response_format = rf;
    try {
      const res = await fetchJson<ChatResponse>(o.fetchImpl, {
        url: o.url,
        body,
        headers: o.headers,
        secrets: o.secrets,
        timeoutMs: o.timeoutMs,
        signal,
      });
      o.formatMemo.mode = mode;
      const text = contentText(res?.choices?.[0]?.message?.content);
      return text == null ? null : parseVerdict(text, o.engine);
    } catch (e) {
      if (e instanceof JudgeHttpError && (e.status === 400 || e.status === 422) && idx < ORDER.length - 1) continue;
      throw e;
    }
  }
  return null;
}
