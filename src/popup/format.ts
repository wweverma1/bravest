import type { EngineId, EnginePref, EngineStatus } from '../shared/types';

export const ENGINE_LABEL: Record<EngineId, string> = {
  layer1: 'Layer 1 Only',
  nano: 'Chrome Nano',
  ollama: 'Local Ollama',
  llamacpp: 'llama.cpp',
  transformers: 'Transformers.js',
  byok: 'BYOK',
};

export const PREF_LABEL: Record<EnginePref, string> = { auto: 'Auto', ...ENGINE_LABEL };

export type Tone = 'ok' | 'warn' | 'bad' | 'off' | 'wait';

export function statusTone(s: EngineStatus | { state: string } | null | undefined): Tone {
  switch (s?.state) {
    case 'ready': return 'ok';
    case 'downloading':
    case 'downloadable': return 'warn';
    case 'error': return 'bad';
    case 'unavailable': return 'off';
    default: return 'wait';
  }
}

export function statusText(s: (EngineStatus & { progress?: number; model?: string }) | { state: string; detail?: string } | null | undefined): string {
  if (!s) return 'Checking…';
  const st = s as { state: string; detail?: string; progress?: number; model?: string };
  switch (st.state) {
    case 'ready': return st.model ? `Ready · ${st.model}` : st.detail || 'Ready';
    case 'downloading':
      return typeof st.progress === 'number' ? `Downloading ${Math.round(st.progress * 100)}%` : st.detail || 'Downloading…';
    case 'downloadable': return st.detail || 'Available to download';
    case 'unavailable': return st.detail || 'Not available';
    case 'error': return st.detail || 'Error';
    default: return st.detail || st.state;
  }
}

const nf = typeof Intl !== 'undefined' ? new Intl.NumberFormat('en-US') : null;
export const fmtInt = (n: number): string => (nf ? nf.format(Math.round(n)) : String(Math.round(n)));

export const pct = (x: number): string => `${Math.round(Math.max(0, Math.min(1, x)) * 100)}%`;

export function truncate(s: string, max: number): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}
