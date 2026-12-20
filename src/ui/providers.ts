import type { DetectReport, EngineId, ProviderOption, Settings } from '../shared/types';

export type { ProviderOption };

export function adaptReport(raw: unknown): { os?: string; options: ProviderOption[] } {
  const r = raw as Partial<DetectReport> | null | undefined;
  const list = Array.isArray(r) ? (r as unknown[]) : Array.isArray(r?.options) ? r!.options : [];
  const options = list.filter((o): o is ProviderOption => !!o && typeof o === 'object'
    && typeof (o as ProviderOption).provider === 'string' && typeof (o as ProviderOption).action === 'string');
  return { os: typeof r?.os === 'string' ? r.os : undefined, options };
}

export const SHORT_NAME: Record<string, string> = { nano: 'Chrome AI', ollama: 'Ollama', llamacpp: 'llama.cpp', lmstudio: 'LM Studio', openrouter: 'OpenRouter' };

export function isOneClick(o: ProviderOption | null | undefined): boolean {
  if (!o) return false;
  return (o.state === 'ready' && o.action === 'use') || o.action === 'nano-download' || o.action === 'openrouter-connect';
}

export function isUsing(o: ProviderOption, s: Settings | null | undefined, active?: string): boolean {
  if (!s || o.state !== 'ready') return false;
  if (o.provider === 'openrouter') return s.engine === 'byok' && /openrouter\.ai/.test(s.byok.baseUrl);
  return s.engine === o.engine || (s.engine === 'auto' && active === o.engine);
}

export function actionLabel(o: ProviderOption): string {
  switch (o.action) {
    case 'use': return 'Use it';
    case 'nano-download': return 'Turn it on';
    case 'open-url': return 'Download';
    case 'openrouter-connect': return 'Sign in with OpenRouter';
    case 'copy-command': return 'Copy command';
    case 'retry': return 'Check again';
  }
}

export function originOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? `${u.origin}/*` : null;
  } catch { return null; }
}

export interface ProviderDeps {
  requestOrigins: (o: string[]) => Promise<boolean>;
  patchSettings: (p: Partial<Settings>) => Promise<void>;
  send: (msg: { type: string; [k: string]: unknown }, ms?: number) => Promise<unknown>;
  openUrl: (url: string) => void;
  copy: (text: string) => Promise<boolean>;
}

export interface ApplyResult { ok: boolean; message: string; waiting?: boolean }

const LOCAL_ENGINES: EngineId[] = ['ollama', 'llamacpp', 'lmstudio'];
export const DECLARED_ORIGINS = ['http://localhost:11434/*', 'http://127.0.0.1:11434/*', 'http://localhost:8080/*', 'http://127.0.0.1:8080/*'];

export function needsPermission(o: ProviderOption): boolean {
  if (o.action === 'openrouter-connect') return true;
  if (o.action !== 'use' || !LOCAL_ENGINES.includes(o.engine)) return false;
  const origin = originOf(o.url);
  return !!origin && !DECLARED_ORIGINS.includes(origin);
}

export function applyProvider(o: ProviderOption, deps: ProviderDeps): Promise<ApplyResult> {
  const name = SHORT_NAME[o.provider] ?? o.title;
  switch (o.action) {
    case 'openrouter-connect': {
      const granted = deps.requestOrigins(['https://openrouter.ai/*']);
      return granted.then(async (ok) => {
        if (!ok) return { ok: false, message: 'OpenRouter needs your OK to connect.' };
        const r = (await deps.send({ type: 'openrouter-connect' }, 180000)) as { ok?: boolean; error?: string } | null;
        return r?.ok ? { ok: true, message: 'Connected to OpenRouter.' } : { ok: false, message: r?.error ?? "Couldn't finish signing in." };
      });
    }
    case 'nano-download':
      return deps.patchSettings({ engine: 'nano' }).then(async () => {
        const st = (await deps.send({ type: 'nano-download' }, 10000)) as { state?: string; detail?: string } | null;
        if (!st || st.state === 'error' || st.state === 'unavailable') return { ok: false, message: st?.detail ?? "Couldn't start the download." };
        return { ok: true, message: st.state === 'ready' ? "Chrome's AI is on." : 'Downloading. It turns on by itself.', waiting: st.state !== 'ready' };
      });
    case 'open-url':
      if (o.url) deps.openUrl(o.url);
      return Promise.resolve({ ok: true, message: 'Install it, then come back. This page checks by itself.', waiting: true });
    case 'copy-command':
      return deps.copy(o.command ?? '').then((ok) => (ok
        ? { ok: true, message: 'Copied! Paste it and press Return.', waiting: true }
        : { ok: false, message: "Couldn't copy. Select the command and copy it by hand." }));
    case 'retry':
      return Promise.resolve({ ok: true, message: 'Checking again…', waiting: true });
    case 'use': {
      const origin = needsPermission(o) ? originOf(o.url) : null;
      const granted = origin ? deps.requestOrigins([origin]) : Promise.resolve(true);
      return granted.then(async (ok) => {
        if (!ok) return { ok: false, message: `${name} needs your OK to connect.` };
        await deps.patchSettings({ engine: o.engine });
        return { ok: true, message: `Using ${name}.` };
      });
    }
  }
}
