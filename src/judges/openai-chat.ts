import type { EngineId, JudgeInput, JudgeUsage, Verdict } from '../shared/types';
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
  onUsage?(usage: JudgeUsage): void;
}

function responseFormat(mode: ResponseFormatMode): Record<string, unknown> | undefined {
  if (mode === 'json_schema')
    return { type: 'json_schema', json_schema: { name: 'slop_verdict', strict: true, schema: VERDICT_SCHEMA } };
  if (mode === 'json_object') return { type: 'json_object' };
  return undefined;
}

interface ChatResponse {
  choices?: { message?: { content?: unknown } }[];
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown; cost?: unknown };
}

const ESTIMATE_CHARS_PER_TOKEN = 4;

const nonNegativeNumber = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

export function readUsage(res: ChatResponse | null | undefined, sentChars: number, replyChars: number): JudgeUsage {
  const u = res?.usage;
  const input = nonNegativeNumber(u?.prompt_tokens);
  const output = nonNegativeNumber(u?.completion_tokens);
  const cost = nonNegativeNumber(u?.cost);
  if (input !== null && output !== null) {
    return cost !== null ? { inputTokens: input, outputTokens: output, costUsd: cost, estimated: false } : { inputTokens: input, outputTokens: output, estimated: false };
  }
  const estimate: JudgeUsage = {
    inputTokens: input ?? Math.ceil(sentChars / ESTIMATE_CHARS_PER_TOKEN),
    outputTokens: output ?? Math.ceil(replyChars / ESTIMATE_CHARS_PER_TOKEN),
    estimated: true,
  };
  if (cost !== null) return { ...estimate, costUsd: cost, estimated: false };
  return estimate;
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
      const usage = readUsage(res, p.system.length + p.user.length, text?.length ?? 0);
      o.onUsage?.(usage);
      const verdict = text == null ? null : parseVerdict(text, o.engine);
      return verdict ? { ...verdict, usage } : null;
    } catch (e) {
      if (e instanceof JudgeHttpError && (e.status === 400 || e.status === 422) && idx < ORDER.length - 1) continue;
      throw e;
    }
  }
  return null;
}
