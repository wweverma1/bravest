import type { EngineId, EngineStatus, HostOs, ProviderOption, DetectReport } from '../shared/types';
import { fetchJson, JudgeHttpError, trimSlash, type FetchLike } from './http';
import { identify } from './llama-cpp';
import { LMSTUDIO_BASE_URL, LMSTUDIO_CORS_FIX, LMSTUDIO_ENGINE, probeLmStudio } from './lmstudio';
import { NANO_DOWNLOADABLE } from './chrome-nano';
import { pickOllamaModel } from './ollama';

export const DETECT_TIMEOUT_MS = 1500;
export const OLLAMA_DOWNLOAD_URL: Record<HostOs, string> = {
  mac: 'https://ollama.com/download/mac',
  windows: 'https://ollama.com/download/windows',
  linux: 'https://ollama.com/download/linux',
  other: 'https://ollama.com/download',
};
export const LMSTUDIO_DOWNLOAD_URL = 'https://lmstudio.ai/download';
export const SUGGESTED_OLLAMA_MODEL = 'qwen3:1.7b';

export type { HostOs, ProviderId, ProviderState, ProviderAction, ProviderOption, DetectReport } from '../shared/types';

export interface DetectDeps {
  fetchImpl: FetchLike;
  nanoStatus?(): Promise<EngineStatus>;
  ollamaBaseUrl?: string;
  llamacppBaseUrl?: string;
  lmstudioBaseUrl?: string;
  nav?: { userAgentData?: { platform?: string }; platform?: string; userAgent?: string };
  now?(): number;
  timeoutMs?: number;
}

export function detectOs(nav?: DetectDeps['nav']): HostOs {
  const raw = `${nav?.userAgentData?.platform ?? ''} ${nav?.platform ?? ''} ${nav?.userAgent ?? ''}`.toLowerCase();
  if (/mac|iphone|ipad|darwin/.test(raw)) return 'mac';
  if (/win/.test(raw)) return 'windows';
  if (/linux|x11|cros/.test(raw)) return 'linux';
  return 'other';
}

export function ollamaOriginsCommand(os: HostOs): string {
  switch (os) {
    case 'mac':
      return 'launchctl setenv OLLAMA_ORIGINS "chrome-extension://*,moz-extension://*"';
    case 'windows':
      return 'setx OLLAMA_ORIGINS "chrome-extension://*,moz-extension://*"';
    default:
      return "sudo mkdir -p /etc/systemd/system/ollama.service.d && printf '[Service]\\nEnvironment=\"OLLAMA_ORIGINS=chrome-extension://*,moz-extension://*\"\\n' | sudo tee /etc/systemd/system/ollama.service.d/bravest.conf && sudo systemctl daemon-reload && sudo systemctl restart ollama";
  }
}

function withDeadline<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p.catch(() => fallback),
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallback), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function probeNano(deps: DetectDeps, ms: number): Promise<ProviderOption | null> {
  if (!deps.nanoStatus) return null;
  const s = await withDeadline<EngineStatus | null>(deps.nanoStatus(), ms, null);
  if (!s) return null;
  if (s.state === 'ready') {
    return { provider: 'nano', engine: 'nano', state: 'ready', title: 'Chrome built-in AI', detail: 'Ready on this device. Private and free.', action: 'use', model: 'Gemini Nano' };
  }
  if (s.state === 'downloading') {
    return { provider: 'nano', engine: 'nano', state: 'fixable', title: 'Chrome built-in AI', detail: 'Downloading the on-device model now.', fix: 'Keep Chrome open; it finishes on its own.', action: 'retry' };
  }
  if (s.state === 'unavailable' && s.detail.startsWith(NANO_DOWNLOADABLE)) {
    return {
      provider: 'nano',
      engine: 'nano',
      state: 'fixable',
      title: 'Chrome built-in AI',
      detail: 'Your Chrome can run a private AI model on this device.',
      fix: 'One click downloads it (about 2 GB, once).',
      action: 'nano-download',
    };
  }
  return null;
}

async function probeOllama(deps: DetectDeps, os: HostOs, ms: number): Promise<ProviderOption | null> {
  const base = trimSlash(deps.ollamaBaseUrl || 'http://localhost:11434');
  try {
    const r = await fetchJson<{ models?: { name?: string; model?: string }[] }>(deps.fetchImpl, { url: `${base}/api/tags`, timeoutMs: ms });
    if (!r || !Array.isArray(r.models)) return null;
    const models = r.models.map((m) => m.name ?? m.model ?? '').filter(Boolean);
    const picked = pickOllamaModel(models, '');
    if (!picked) {
      return {
        provider: 'ollama',
        engine: 'ollama',
        state: 'fixable',
        title: 'Ollama',
        detail: 'Ollama is running but has no model yet.',
        fix: 'Run this once in a terminal, then try again.',
        action: 'copy-command',
        command: `ollama pull ${SUGGESTED_OLLAMA_MODEL}`,
      };
    }
    return { provider: 'ollama', engine: 'ollama', state: 'ready', title: 'Ollama', detail: `Ready with ${picked.model}.`, action: 'use', model: picked.model, models };
  } catch (e) {
    if (e instanceof JudgeHttpError && e.status === 403) {
      return {
        provider: 'ollama',
        engine: 'ollama',
        state: 'fixable',
        title: 'Ollama',
        detail: 'Ollama is running but blocks browser extensions.',
        fix: 'Run this once in a terminal, then quit and reopen Ollama.',
        action: 'copy-command',
        command: ollamaOriginsCommand(os),
      };
    }
    return null;
  }
}

async function probeLlamaCpp(deps: DetectDeps, ms: number): Promise<ProviderOption | null> {
  const base = trimSlash(deps.llamacppBaseUrl || 'http://localhost:8080');
  const get = (path: string) => fetchJson(deps.fetchImpl, { url: base + path, timeoutMs: ms });
  try {
    await get('/health');
  } catch (e) {
    if (e instanceof JudgeHttpError && e.status === 503) {
      return { provider: 'llamacpp', engine: 'llamacpp', state: 'fixable', title: 'llama.cpp', detail: 'llama-server is still loading its model.', fix: 'Wait a moment and try again.', action: 'retry' };
    }
    if (!(e instanceof JudgeHttpError) || e.status === 0) return null;
  }
  const [props, models] = await Promise.all([get('/props').catch(() => null), get('/v1/models').catch(() => null)]);
  const id = identify(props, models);
  if (!id.isLlamaServer) return null;
  const model = id.model?.split(/[\\/]/).pop();
  return { provider: 'llamacpp', engine: 'llamacpp', state: 'ready', title: 'llama.cpp', detail: model ? `Ready with ${model}.` : 'Ready.', action: 'use', model };
}

async function probeLm(deps: DetectDeps, ms: number): Promise<ProviderOption | null> {
  const p = await probeLmStudio(deps.fetchImpl, deps.lmstudioBaseUrl || LMSTUDIO_BASE_URL, ms);
  const base = { provider: 'lmstudio' as const, engine: LMSTUDIO_ENGINE, title: 'LM Studio' };
  switch (p.kind) {
    case 'ready':
      return { ...base, state: 'ready', detail: `Ready with ${p.model}.`, action: 'use', model: p.model, models: p.models.map((m) => m.id) };
    case 'cors-blocked':
      return { ...base, state: 'fixable', detail: 'LM Studio is running but blocks browser extensions.', fix: LMSTUDIO_CORS_FIX, action: 'retry' };
    case 'no-models':
      return { ...base, state: 'fixable', detail: 'LM Studio is running but has no model.', fix: 'In LM Studio, download a small model such as Qwen3 4B, then try again.', action: 'retry' };
    default:
      return null;
  }
}

function installOptions(os: HostOs): ProviderOption[] {
  const out: ProviderOption[] = [
    {
      provider: 'ollama',
      engine: 'ollama',
      state: 'install',
      title: 'Install Ollama',
      detail: os === 'mac' ? 'Free, private AI on your Mac. Runs great on Apple silicon.' : 'Free, private AI on your computer.',
      fix: `Install it, then run: ollama pull ${SUGGESTED_OLLAMA_MODEL}`,
      action: 'open-url',
      url: OLLAMA_DOWNLOAD_URL[os],
      command: os === 'linux' ? 'curl -fsSL https://ollama.com/install.sh | sh' : undefined,
    },
  ];
  out.push({
    provider: 'lmstudio',
    engine: LMSTUDIO_ENGINE,
    state: 'install',
    title: 'Install LM Studio',
    detail: 'A friendly app for running AI models locally.',
    fix: 'Install it, download a small model, start the server and turn on Enable CORS.',
    action: 'open-url',
    url: LMSTUDIO_DOWNLOAD_URL,
  });
  return out;
}

const CLOUD_OPTION: ProviderOption = {
  provider: 'openrouter',
  engine: 'byok',
  state: 'install',
  title: 'Sign in with OpenRouter',
  detail: 'Cloud AI, no install. Pay-as-you-go, usually cents per day, with a daily cap.',
  action: 'openrouter-connect',
};

export async function detectProviders(deps: DetectDeps): Promise<DetectReport> {
  const ms = deps.timeoutMs ?? DETECT_TIMEOUT_MS;
  const os = detectOs(deps.nav ?? (globalThis as { navigator?: DetectDeps['nav'] }).navigator);
  const hard = ms + 300;
  const [nano, ollama, llama, lm] = await Promise.all([
    probeNano(deps, ms),
    withDeadline(probeOllama(deps, os, ms), hard, null),
    withDeadline(probeLlamaCpp(deps, ms), hard, null),
    withDeadline(probeLm(deps, ms), hard, null),
  ]);
  const locals = [llama, ollama, lm].filter((x): x is ProviderOption => !!x);
  const options: ProviderOption[] = [];
  if (nano) options.push(nano);
  options.push(...locals.filter((o) => o.state === 'ready'));
  options.push(...locals.filter((o) => o.state === 'fixable'));
  if (!locals.some((o) => o.state === 'ready')) {
    const present = new Set(locals.map((o) => o.provider));
    options.push(...installOptions(os).filter((o) => !present.has(o.provider)));
  }
  options.push(CLOUD_OPTION);
  return { os, options, checkedAt: (deps.now ?? Date.now)() };
}
