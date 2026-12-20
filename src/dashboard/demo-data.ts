import type { AuditItem, ImpactDay, ImpactReport, ReasonCode } from '../shared/types';

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PLATFORMS: [string, number][] = [['youtube', 0.38], ['linkedin', 0.24], ['x', 0.17], ['reddit', 0.1], ['google', 0.07], ['medium', 0.04]];
const REASONS: [ReasonCode, number][] = [
  ['template-opener', 0.24], ['engagement-bait', 0.18], ['ai-voiceover', 0.14], ['model-judgement', 0.13],
  ['rule-domain', 0.1], ['template-cadence', 0.08], ['low-density', 0.06], ['ai-label', 0.04], ['rule-author', 0.03],
];

export const dayKey = (d: Date): string => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

function split<K extends string>(total: number, parts: [K, number][], r: () => number): Partial<Record<K, number>> {
  const out: Partial<Record<K, number>> = {};
  let left = total;
  parts.forEach(([k, w], i) => {
    const n = i === parts.length - 1 ? left : Math.min(left, Math.round(total * w * (0.75 + r() * 0.5)));
    if (n > 0) out[k] = n;
    left -= n;
  });
  return out;
}

export function demoImpact(opts: { now?: number; allTime?: number; fresh?: boolean } = {}): ImpactReport {
  const r = rng(20261220);
  const now = new Date(opts.now ?? Date.now());
  const days: ImpactDay[] = [];
  for (let i = 89; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const wk = d.getDay() === 0 || d.getDay() === 6 ? 1.35 : 1;
    const ramp = 0.55 + 0.45 * ((89 - i) / 89);
    const total = i === 0 ? 184 : Math.round((120 + r() * 90) * wk * ramp);
    const byPlatform = split(total, PLATFORMS, r) as Record<string, number>;
    const byReason = split(total, REASONS, r);
    const l2 = Math.round(total * (0.12 + r() * 0.08));
    days.push({ day: dayKey(d), total, byPlatform, byReason, byLayer: { 1: total - l2, 2: l2 } });
  }
  const byPlatform: Record<string, number> = {};
  const byReason: Partial<Record<ReasonCode, number>> = {};
  let sum = 0;
  for (const d of days) {
    sum += d.total;
    for (const [k, v] of Object.entries(d.byPlatform)) byPlatform[k] = (byPlatform[k] ?? 0) + v;
    for (const [k, v] of Object.entries(d.byReason) as [ReasonCode, number][]) byReason[k] = (byReason[k] ?? 0) + v;
  }
  const allTime = opts.allTime ?? 12873;
  const scale = allTime / sum;
  for (const k of Object.keys(byPlatform)) byPlatform[k] = Math.round(byPlatform[k] * scale);
  for (const k of Object.keys(byReason) as ReasonCode[]) byReason[k] = Math.round((byReason[k] ?? 0) * scale);
  const reached = (at: number) => (allTime >= at ? now.getTime() - (at === 10000 ? 6 : at === 1000 ? 48 : 80) * 86400000 : undefined);
  return {
    days,
    totals: { allTime, today: days[days.length - 1].total, byPlatform, byReason },
    reviewed: { confirmed: 41, rejected: 3, unreviewed: Math.max(0, allTime - 44) },
    audit: opts.fresh ? { sampled: 0, correct: 0 } : { sampled: 20, correct: 19 },
    spend: {
      todayUsd: 0.0123, monthUsd: 0.284, allTimeUsd: 0.912, inputTokens: 1_284_330, outputTokens: 41_208,
      estimated: true, cloudCalls: 2318, keptLocal: allTime - 2318, budgetHitToday: false,
    },
    timeSavedSeconds: Math.round(allTime * 4.2),
    milestones: [100, 1000, 10000].map((at) => ({ at, reachedAt: reached(at) })),
  };
}

const AUDIT: Omit<AuditItem, 'ts'>[] = [
  { hash: 'au1', domain: 'linkedin.com', kind: 'post', snippet: "I'm thrilled to announce that I've embarked on a transformative journey. Here are 7 lessons that will revolutionize your mindset 🚀", verdict: { isSlop: true, confidence: 0.94, reasonCode: 'template-opener', shortLabel: 'Generic AI template', layer: 1 } },
  { hash: 'au2', domain: 'youtube.com', kind: 'video', title: '10 SHOCKING Facts About the Ocean (AI Explained)', snippet: 'Narrated by a synthetic voice over stock footage, uploaded 4 times today.', verdict: { isSlop: true, confidence: 0.91, reasonCode: 'ai-voiceover', shortLabel: 'AI voiceover compilation', layer: 1 } },
  { hash: 'au3', domain: 'x.com', kind: 'post', snippet: 'Great question! In today\'s fast-paced digital landscape, it\'s important to note that every journey begins with a single step.', verdict: { isSlop: true, confidence: 0.88, reasonCode: 'template-cadence', shortLabel: 'Template cadence', layer: 1 } },
  { hash: 'au4', domain: 'reddit.com', kind: 'comment', snippet: 'Honestly the bit about torque specs on the 2014 model saved me an afternoon. Thanks for the photos.', verdict: { isSlop: true, confidence: 0.61, reasonCode: 'model-judgement', shortLabel: 'Likely AI reply', layer: 2, engine: 'ollama' } },
  { hash: 'au5', domain: 'medium.com', kind: 'article', title: 'Unlocking the Power of Synergy: A Comprehensive Guide', snippet: 'In this article, we will delve into the multifaceted tapestry of modern productivity.', verdict: { isSlop: true, confidence: 0.86, reasonCode: 'low-density', shortLabel: 'Low information density', layer: 1 } },
];

export function demoAudit(n: number, now = Date.now()): AuditItem[] {
  return AUDIT.slice(0, n).map((a, i) => ({ ...a, ts: now - (i + 1) * 3_600_000 }));
}
