export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const LOCAL_TIMEOUT_MS = 8_000;
export const CLOUD_TIMEOUT_MS = 15_000;
export const PROBE_TIMEOUT_MS = 2_500;

export class JudgeHttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'JudgeHttpError';
  }
}

export function withTimeout(ms: number, outer?: AbortSignal): { signal: AbortSignal; done: () => void } {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new DOMException('Timed out', 'TimeoutError')), ms);
  const onAbort = () => ctrl.abort(outer?.reason);
  if (outer) {
    if (outer.aborted) ctrl.abort(outer.reason);
    else outer.addEventListener('abort', onAbort, { once: true });
  }
  return {
    signal: ctrl.signal,
    done: () => {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onAbort);
    },
  };
}

export function redact(text: string, secrets: string[] = []): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join('[redacted]');
  return out
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]')
    .replace(/\b(sk|gsk|pk|rk|or|key)[-_][A-Za-z0-9._-]{8,}/gi, '[redacted]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[redacted]')
    .slice(0, 300);
}

export interface JsonRequest {
  url: string;
  method?: 'GET' | 'POST';
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs: number;
  signal?: AbortSignal;
  secrets?: string[];
}

export async function fetchJson<T = unknown>(fetchImpl: FetchLike, req: JsonRequest): Promise<T> {
  const t = withTimeout(req.timeoutMs, req.signal);
  try {
    let res: Response;
    try {
      res = await fetchImpl(req.url, {
        method: req.method ?? (req.body === undefined ? 'GET' : 'POST'),
        headers: {
          ...(req.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...req.headers,
        },
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
        signal: t.signal,
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      });
    } catch (e) {
      const name = (e as Error)?.name;
      const msg = name === 'TimeoutError' || t.signal.aborted ? 'timed out / aborted' : 'network error (not running or blocked)';
      throw new JudgeHttpError(msg, 0);
    }
    if (!res.ok) {
      let body = '';
      try {
        body = await res.text();
      } catch {
      }
      throw new JudgeHttpError(redact(`HTTP ${res.status}${body ? `: ${body}` : ''}`, req.secrets), res.status);
    }
    try {
      return (await res.json()) as T;
    } catch {
      throw new JudgeHttpError('invalid JSON response', res.status);
    }
  } finally {
    t.done();
  }
}

export function trimSlash(u: string): string {
  return u.trim().replace(/\/+$/, '');
}
