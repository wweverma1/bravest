import type { DetectReport, EngineId, EngineStatus, ProviderOption, Settings } from '../shared/types';

export type OS = 'windows' | 'mac' | 'linux';

export type Statuses = Partial<Record<EngineId, EngineStatus>>;

export const LOCAL_PROVIDERS = ['ollama', 'lmstudio', 'llamacpp'] as const;

export function isLocal(o: ProviderOption): boolean {
  return (LOCAL_PROVIDERS as readonly string[]).includes(o.provider);
}

export function isReadyLocal(o: ProviderOption): boolean {
  return isLocal(o) && o.state === 'ready';
}

export function isSetup(o: ProviderOption): boolean {
  return o.provider === 'ollama' && o.state === 'install';
}

export function watches(o: ProviderOption | null): boolean {
  return !!o && o.provider !== 'nano' && o.provider !== 'openrouter' && (o.state === 'install' || o.state === 'fixable');
}

export function nanoDownloadable(s: EngineStatus | undefined): boolean {
  return !!s && (s.state === 'downloadable' || (s.state === 'unavailable' && /^downloadable/i.test(s.detail ?? '')));
}

export const OPENROUTER_OPTION: ProviderOption = {
  provider: 'openrouter', engine: 'byok', state: 'install', title: 'Sign in with OpenRouter',
  detail: 'Cloud AI, no install.', action: 'openrouter-connect',
};

export const OLLAMA_INSTALL: ProviderOption = {
  provider: 'ollama', engine: 'ollama', state: 'install', title: 'Install Ollama',
  detail: 'Free, private AI on your computer.', action: 'open-url', url: 'https://ollama.com/download',
};

export function optionsFromStatuses(statuses: Statuses | null | undefined): ProviderOption[] {
  const st = statuses ?? {};
  const out: ProviderOption[] = [];
  const n = st.nano;
  if (n?.state === 'ready') out.push({ provider: 'nano', engine: 'nano', state: 'ready', title: 'Chrome built-in AI', detail: 'Ready.', action: 'use' });
  else if (n?.state === 'downloading') out.push({ provider: 'nano', engine: 'nano', state: 'fixable', title: 'Chrome built-in AI', detail: 'Downloading.', action: 'retry' });
  else if (nanoDownloadable(n)) out.push({ provider: 'nano', engine: 'nano', state: 'fixable', title: 'Chrome built-in AI', detail: 'One download.', action: 'nano-download' });
  if (st.llamacpp?.state === 'ready') out.push({ provider: 'llamacpp', engine: 'llamacpp', state: 'ready', title: 'llama.cpp', detail: 'Ready.', action: 'use' });
  if (st.ollama?.state === 'ready') out.push({ provider: 'ollama', engine: 'ollama', state: 'ready', title: 'Ollama', detail: 'Ready.', action: 'use', model: st.ollama.model });
  if (!out.some(isReadyLocal)) out.push(OLLAMA_INSTALL);
  out.push(OPENROUTER_OPTION);
  return out;
}

export function pickOptions(report: DetectReport | null | undefined, statuses: Statuses | null | undefined): ProviderOption[] {
  const list = report && Array.isArray(report.options) ? report.options.filter((o) => o && typeof o.provider === 'string') : [];
  return list.length ? list : optionsFromStatuses(statuses);
}

export function usePatch(o: ProviderOption, current: Settings | null): Partial<Settings> {
  if (o.provider === 'ollama' && o.model) {
    const base = current?.ollama ?? { baseUrl: 'http://localhost:11434', model: o.model };
    return { engine: o.engine, ollama: { ...base, model: o.model } };
  }
  return { engine: o.engine };
}

export function detectOS(nav: { userAgent?: string; platform?: string; userAgentData?: { platform?: string } | null } | undefined): OS {
  const hint = `${nav?.userAgentData?.platform ?? ''} ${nav?.platform ?? ''} ${nav?.userAgent ?? ''}`.toLowerCase();
  if (/mac|darwin|iphone|ipad/.test(hint)) return 'mac';
  if (/win/.test(hint)) return 'windows';
  return 'linux';
}

const RAW = 'https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/';

export const WINDOWS_SETUP_URL = 'https://github.com/wweverma1/bravest/releases/latest/download/Bravest-LocalAI-Setup.bat';

export function setupCommand(os: OS): string | null {
  if (os === 'windows') return null;
  return `curl -fsSL ${RAW}${os === 'mac' ? 'setup-mac.sh' : 'setup-linux.sh'} | bash`;
}

export const OPENROUTER_ORIGIN = 'https://openrouter.ai/*';

export const KEY_PRESETS: { name: string; baseUrl: string; model: string }[] = [
  { name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', model: 'meta-llama/llama-3.1-8b-instruct' },
  { name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.1-8b-instant' },
  { name: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.0-flash-lite' },
  { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
];

export interface KeyForm { baseUrl: string; apiKey: string; model: string }

export type KeyCheck =
  | { ok: true; origin: string; value: KeyForm }
  | { ok: false; field: keyof KeyForm; message: string };

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])$/;

export function checkKeyForm(form: KeyForm): KeyCheck {
  const raw = form.baseUrl.trim();
  let url: URL | null = null;
  try { url = new URL(raw); } catch { url = null; }
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    return { ok: false, field: 'baseUrl', message: 'Enter the address, like https://openrouter.ai/api/v1' };
  }
  const local = LOCAL_HOST.test(url.hostname);
  if (url.protocol === 'http:' && !local) {
    return { ok: false, field: 'baseUrl', message: 'Use an https:// address so your key stays private.' };
  }
  const apiKey = form.apiKey.trim();
  if (!apiKey && !local) return { ok: false, field: 'apiKey', message: 'Paste your key.' };
  if (/\s/.test(apiKey)) return { ok: false, field: 'apiKey', message: 'That key has spaces in it. Paste it again.' };
  const model = form.model.trim();
  if (!model) return { ok: false, field: 'model', message: 'Name the model to use.' };
  return { ok: true, origin: `${url.origin}/*`, value: { baseUrl: raw.replace(/\/+$/, ''), apiKey, model } };
}

export function keyPatch(current: Settings['byok'] | undefined, value: KeyForm): Pick<Settings, 'byok' | 'engine'> {
  const base: Settings['byok'] = current ?? { baseUrl: '', apiKey: '', model: '', inputPricePerMTok: 0, outputPricePerMTok: 0, dailyBudgetUsd: 0 };
  return { byok: { ...base, ...value }, engine: 'byok' };
}
