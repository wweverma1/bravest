import { DEFAULT_SETTINGS } from '../shared/settings';
import type { EngineId, EngineStatus, ProviderOption, Request, ResponseMap, Settings } from '../shared/types';
import { detectOS, OLLAMA_INSTALL, OPENROUTER_OPTION, pickOptions, type OS } from './engine';

export type Send = <T extends Request['type']>(req: Extract<Request, { type: T }>) => Promise<ResponseMap[T] | null>;

export interface LanguageModelLike {
  create(opts?: object): Promise<{ destroy?: () => void }>;
}

export interface Deps {
  send: Send;
  demo: boolean;
  still: boolean;
  params: URLSearchParams;
  os: OS;
  languageModel?: LanguageModelLike;
  requestOrigins(origins: string[]): Promise<boolean>;
  copy(text: string): Promise<boolean>;
  open(url: string): void;
  close(): void;
  later(fn: () => void, ms: number): number;
  cancel(id: number): void;
}

export async function detectProviders(deps: Pick<Deps, 'send'>): Promise<ProviderOption[]> {
  const r = await deps.send({ type: 'detect-providers' }).catch(() => null);
  if (r && Array.isArray(r.options) && r.options.length) return pickOptions(r, null);
  const eng = await deps.send({ type: 'engine-status' }).catch(() => null);
  return pickOptions(null, eng?.statuses);
}

const OLLAMA_READY: ProviderOption = { provider: 'ollama', engine: 'ollama', state: 'ready', title: 'Ollama', detail: 'Ready with qwen3:1.7b.', action: 'use', model: 'qwen3:1.7b' };
const LM_INSTALL: ProviderOption = { provider: 'lmstudio', engine: 'lmstudio', state: 'install', title: 'Install LM Studio', detail: 'A friendly app for running AI models locally.', action: 'open-url', url: 'https://lmstudio.ai/download' };

export function demoOptions(kind: string | null): ProviderOption[] {
  const tail = [OPENROUTER_OPTION];
  switch (kind) {
    case 'nano-ready': return [{ provider: 'nano', engine: 'nano', state: 'ready', title: 'Chrome built-in AI', detail: 'Ready.', action: 'use' }, OLLAMA_INSTALL, ...tail];
    case 'downloading': return [{ provider: 'nano', engine: 'nano', state: 'fixable', title: 'Chrome built-in AI', detail: 'Downloading.', action: 'retry' }, OLLAMA_INSTALL, ...tail];
    case 'local': case 'ollama': return [OLLAMA_READY, ...tail];
    case 'lmstudio': return [{ provider: 'lmstudio', engine: 'lmstudio', state: 'ready', title: 'LM Studio', detail: 'Ready with qwen2.5-3b.', action: 'use', model: 'qwen2.5-3b' }, ...tail];
    case 'ollama-fix': return [{ provider: 'ollama', engine: 'ollama', state: 'fixable', title: 'Ollama', detail: 'Ollama is running but blocks browser extensions.', fix: 'Run this once in a terminal, then quit and reopen Ollama.', action: 'copy-command', command: 'launchctl setenv OLLAMA_ORIGINS "chrome-extension://*,moz-extension://*"' }, LM_INSTALL, ...tail];
    case 'lmstudio-fix': return [{ provider: 'lmstudio', engine: 'lmstudio', state: 'fixable', title: 'LM Studio', detail: 'LM Studio is running but blocks browser extensions.', fix: 'In LM Studio: Developer tab → Settings → turn on Enable CORS', action: 'retry' }, OLLAMA_INSTALL, ...tail];
    case 'setup': return [OLLAMA_INSTALL, LM_INSTALL, ...tail];
    default: return [{ provider: 'nano', engine: 'nano', state: 'fixable', title: 'Chrome built-in AI', detail: 'One download.', action: 'nano-download' }, OLLAMA_INSTALL, LM_INSTALL, ...tail];
  }
}

export function demoSend(params: URLSearchParams): Send {
  const settings: Settings = structuredClone(DEFAULT_SETTINGS);
  const theme = params.get('theme');
  if (theme === 'spartan' || theme === 'vellum') settings.theme = theme;
  let options = demoOptions(params.get('engine'));
  let polls = 0;
  const handlers: Partial<Record<Request['type'], (m: Request) => unknown>> = {
    'get-settings': () => structuredClone(settings),
    'set-settings': (m) => { Object.assign(settings, (m as { patch: Partial<Settings> }).patch); return structuredClone(settings); },
    'engine-status': () => ({ active: 'layer1' as EngineId, statuses: {} }),
    'nano-download': () => ({ state: 'downloading', progress: 0 } as EngineStatus),
    'detect-providers': () => {
      if (params.get('arrive') === '1' && ++polls > 2) options = [OLLAMA_READY, OPENROUTER_OPTION];
      return { os: 'mac', options, checkedAt: Date.now() };
    },
    'openrouter-connect': () => ({ ok: true, model: 'meta-llama/llama-3.1-8b-instruct' }),
  };
  return (async (req: Request) => handlers[req.type]?.(req) ?? null) as Send;
}

function clean(r: unknown): unknown {
  if (r == null) return null;
  if (typeof r === 'object' && 'error' in (r as object) && Object.keys(r as object).length === 1) return null;
  return r;
}

export function hasExtension(): boolean {
  return typeof chrome !== 'undefined' && !!chrome.runtime?.id && typeof chrome.runtime.sendMessage === 'function';
}

export function browserDeps(): Deps {
  const params = new URLSearchParams(location.search);
  const demo = !hasExtension() || params.has('demo');
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const osParam = params.get('os');
  const os: OS = osParam === 'windows' || osParam === 'mac' || osParam === 'linux' ? osParam : detectOS(navigator as Navigator & { userAgentData?: { platform?: string } });
  const lm = (globalThis as { LanguageModel?: LanguageModelLike }).LanguageModel;
  const live = (async (req: Request) => { try { return clean(await chrome.runtime.sendMessage(req)); } catch { return null; } }) as Send;
  return {
    send: demo ? demoSend(params) : live,
    demo,
    still: reduced || params.get('still') === '1',
    params,
    os,
    languageModel: lm && typeof lm.create === 'function' ? lm : undefined,
    requestOrigins(origins) {
      try {
        if (typeof chrome === 'undefined' || !chrome.permissions?.request) return Promise.resolve(demo);
        return Promise.resolve(chrome.permissions.request({ origins })).catch(() => false);
      } catch {
        return Promise.resolve(false);
      }
    },
    copy(text) {
      try { return navigator.clipboard.writeText(text).then(() => true, () => false); } catch { return Promise.resolve(false); }
    },
    open(url) { try { window.open(url, '_blank', 'noopener'); } catch { void 0; } },
    close() { try { window.close(); } catch { void 0; } },
    later: (fn, ms) => window.setTimeout(fn, ms),
    cancel: (id) => window.clearTimeout(id),
  };
}
