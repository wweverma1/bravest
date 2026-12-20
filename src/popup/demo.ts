import { DEFAULT_SETTINGS } from '../shared/settings';
import type { EngineStatus, HiddenEntry, Settings } from '../shared/types';

export const DEMO_MATCHES = [
  'https://www.youtube.com/*', 'https://m.youtube.com/*', 'https://www.reddit.com/*', 'https://old.reddit.com/*',
  'https://www.linkedin.com/*', 'https://x.com/*', 'https://twitter.com/*', 'https://www.google.com/search*', 'https://medium.com/*',
];

export const demoParams = (): URLSearchParams => {
  try { return new URLSearchParams(location.search); } catch { return new URLSearchParams(); }
};

export function demoTab() {
  return { id: 1, url: demoParams().get('url') || 'https://www.youtube.com/results?search_query=ai+news', title: 'Demo tab' };
}

const now = Date.now();
const hidden: HiddenEntry[] = [
  {
    hash: 'a1f9c03e', kind: 'video', domain: 'youtube.com', authorId: 'UC9xQ_demo_faceless',
    title: '10 SHOCKING Facts About Space That Will BLOW Your Mind (AI Explained)',
    snippet: 'In this video we delve into the mysteries of the cosmos…',
    verdict: { isSlop: true, confidence: 0.93, reasonCode: 'ai-voiceover', shortLabel: 'AI voiceover compilation', layer: 1 },
    signals: ['ai-voiceover', 'engagement-bait', 'template-opener'], ruleIds: ['author:UC9xQ_demo_faceless'], ts: now - 60_000, decision: 'slop',
  },
  {
    hash: 'b27d11aa', kind: 'comment', domain: 'youtube.com',
    snippet: "Great video! It's important to note that this is a testament to the ever-evolving landscape of science.",
    verdict: { isSlop: true, confidence: 0.88, reasonCode: 'template-opener', shortLabel: 'Generic AI template', layer: 1 },
    signals: ['template-opener', 'low-density'], ruleIds: ['pattern:testament-to'], ts: now - 45_000,
  },
  {
    hash: 'c3e4f512', kind: 'video', domain: 'youtube.com', authorId: 'UCdemo_history_daily',
    title: 'The Untold Story of the Roman Empire — Full Documentary',
    snippet: 'Narrated by a synthetic voice over stock footage…',
    verdict: { isSlop: true, confidence: 0.71, reasonCode: 'model-judgement', shortLabel: 'Likely AI narration', layer: 2, engine: 'ollama' },
    signals: ['ai-voiceover'], ts: now - 30_000,
  },
  {
    hash: 'd4a0b9c7', kind: 'comment', domain: 'youtube.com',
    snippet: 'This tutorial saved my weekend, the bit at 4:12 about cable management was exactly what I needed.',
    verdict: { isSlop: true, confidence: 0.58, reasonCode: 'template-cadence', shortLabel: 'Listicle cadence', layer: 1 },
    signals: ['template-cadence'], ts: now - 12_000, decision: 'not-slop',
  },
];

let settings: Settings = { ...DEFAULT_SETTINGS };
const statuses: Record<string, EngineStatus | { state: string; detail?: string }> = {
  nano: { state: 'downloadable', detail: 'Gemini Nano can be downloaded (about 2 GB)' },
  ollama: { state: 'ready', model: 'qwen3:1.7b' },
  llamacpp: { state: 'unavailable', detail: 'Not running on :8080' },
  transformers: { state: 'unavailable', detail: 'Experimental · needs WebGPU' },
  byok: { state: 'unavailable', detail: 'Not configured' },
  layer1: { state: 'ready', detail: 'Rules + heuristics' },
};

const wait = <T>(v: T, ms = 120): Promise<T> => new Promise((r) => setTimeout(() => r(v), ms));

export function demoBackend(msg: { type: string; [k: string]: unknown }): Promise<unknown> {
  switch (msg.type) {
    case 'get-settings': return wait({ ...settings });
    case 'set-settings': settings = { ...settings, ...(msg.patch as Partial<Settings>) }; return wait({ ...settings }, 40);
    case 'get-stats': return wait({ tab: 23, today: 184, allTime: 12873, day: new Date().toISOString().slice(0, 10) }, 200);
    case 'engine-status': return wait({ active: 'ollama', statuses }, 300);
    case 'engine-test': return wait(statuses[msg.engine as string] ?? { state: 'unavailable', detail: 'Unknown engine' }, 700);
    case 'engine-models': return wait({ models: ['qwen3:1.7b', 'gemma3:1b', 'llama3.2:3b', 'qwen2.5vl:3b'] });
    case 'get-rules-info': return wait({ version: '2026.12.20-1', counts: { domains: 1342, authors: 418, patterns: 96 } });
    case 'hidden-log': return wait({ entries: hidden.map((e) => ({ ...e })) }, 160);
    case 'decide': {
      const e = hidden.find((x) => x.hash === msg.hash);
      if (e) e.decision = msg.decision as HiddenEntry['decision'];
      return wait({ ok: true }, 40);
    }
    case 'enable-tab': return wait({ ok: true }, 200);
    case 'nano-download': statuses.nano = { state: 'downloading', progress: 0.05 }; return wait({ ok: true });
    default: return wait(null);
  }
}
