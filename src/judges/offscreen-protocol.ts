import type { EngineStatus, JudgeInput, Verdict } from '../shared/types';

export type OffscreenRequest =
  | { target: 'offscreen'; op: 'ping' }
  | { target: 'offscreen'; op: 'nano-status' }
  | { target: 'offscreen'; op: 'nano-download' }
  | { target: 'offscreen'; op: 'nano-judge'; input: JudgeInput; timeoutMs: number }
  | { target: 'offscreen'; op: 'tf-status'; load?: boolean }
  | { target: 'offscreen'; op: 'tf-judge'; input: JudgeInput; timeoutMs: number };

export interface OffscreenResults {
  ping: { ok: true };
  'nano-status': { status: EngineStatus; multimodal: boolean };
  'nano-download': EngineStatus;
  'nano-judge': Verdict | null;
  'tf-status': EngineStatus;
  'tf-judge': Verdict | null;
}

export type OffscreenReply<T = unknown> = { ok: true; result: T } | { ok: false; error: string };

export type OffscreenTransport = <K extends OffscreenRequest['op']>(
  req: Extract<OffscreenRequest, { op: K }>,
) => Promise<OffscreenResults[K]>;

export function isOffscreenRequest(m: unknown): m is OffscreenRequest {
  return !!m && typeof m === 'object' && (m as { target?: unknown }).target === 'offscreen';
}
