import type { EngineId, EnginePref, EngineStatus } from '../shared/types';

export const ENGINE_LABEL: Record<EngineId, string> = {
  layer1: 'Layer 1 Only',
  nano: 'Chrome Nano',
  ollama: 'Local Ollama',
  llamacpp: 'llama.cpp',
  lmstudio: 'LM Studio',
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

export function fmtUsd(n: number): string {
  const v = Math.max(0, n || 0);
  if (v === 0) return '$0.00';
  if (v < 0.01) return `$${v.toFixed(4)}`;
  if (v < 100) return `$${v.toFixed(2)}`;
  return `$${fmtInt(v)}`;
}

export function fmtCompact(n: number): string {
  const v = Math.round(n || 0);
  if (Math.abs(v) < 10000) return fmtInt(v);
  if (Math.abs(v) < 1_000_000) return `${(v / 1000).toFixed(v < 100000 ? 1 : 0).replace(/\.0$/, '')}k`;
  return `${(v / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds || 0));
  if (s < 60) return `${s} sec`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = s / 3600;
  return h < 10 ? `${h.toFixed(1).replace(/\.0$/, '')} hours` : `${fmtInt(h)} hours`;
}

export const PLATFORM_LABEL: Record<string, string> = {
  youtube: 'YouTube', reddit: 'Reddit', linkedin: 'LinkedIn', x: 'X', twitter: 'X', google: 'Google Search',
  medium: 'Medium', generic: 'Other sites',
};

const HOST_PLATFORM: [RegExp, string][] = [
  [/(^|\.)youtube\.com$/, 'youtube'], [/(^|\.)reddit\.com$/, 'reddit'], [/(^|\.)linkedin\.com$/, 'linkedin'],
  [/(^|\.)(x|twitter)\.com$/, 'x'], [/(^|\.)google\.[a-z.]+$/, 'google'], [/(^|\.)medium\.com$/, 'medium'],
];

export function platformOf(host: string): string {
  const h = host.toLowerCase().replace(/^www\./, '');
  return HOST_PLATFORM.find(([re]) => re.test(h))?.[1] ?? h;
}

export function platformLabel(key: string): string {
  return PLATFORM_LABEL[key] ?? PLATFORM_LABEL[platformOf(key)] ?? key;
}

export const REASON_LABEL: Record<string, string> = {
  'rule-domain': 'Known slop site', 'rule-author': 'Known slop account', 'rule-pattern': 'Community pattern match',
  'rule-template': 'Known template', 'ai-label': 'Labelled as AI by the platform', 'template-opener': 'Stock AI opener',
  'template-cadence': 'Listicle / template cadence', 'engagement-bait': 'Engagement bait', 'low-density': 'Says little in many words',
  'ai-voiceover': 'AI voiceover compilation', 'model-judgement': 'AI engine judgement', 'user-override': 'You marked it',
  'template-cluster': 'Copy-paste swarm', 'ungrounded-reply': 'Reply ignores the post', 'author-history': 'Account with slop history',
  'lm-likelihood': 'Statistically machine-like', provenance: 'AI provenance metadata', 'paste-artifact': 'Pasted chatbot artefacts',
  'crowd-callout': 'Others called it AI', clean: 'Clean',
};

export const reasonLabel = (code: string): string => REASON_LABEL[code] ?? code;

export interface Accuracy { right: number; n: number; pct: number | null; source: 'audit' | 'self' | 'none' }

export function accuracyOf(impact: { audit: { sampled: number; correct: number }; reviewed: { confirmed: number; rejected: number } } | null | undefined): Accuracy {
  if (!impact) return { right: 0, n: 0, pct: null, source: 'none' };
  const a = impact.audit;
  if (a && a.sampled > 0) return { right: a.correct, n: a.sampled, pct: a.correct / a.sampled, source: 'audit' };
  const n = (impact.reviewed?.confirmed ?? 0) + (impact.reviewed?.rejected ?? 0);
  if (n > 0) return { right: impact.reviewed.confirmed, n, pct: impact.reviewed.confirmed / n, source: 'self' };
  return { right: 0, n: 0, pct: null, source: 'none' };
}
