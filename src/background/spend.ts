import type { CloudSpend, JudgeUsage, Settings } from '../shared/types';
import { readKey, updateKey } from './storage';
import { localDay, localMonth } from './day';

export const SPEND_KEY = 'spend';
export const CHARS_PER_TOKEN_ESTIMATE = 4;

export interface SpendStore {
  day: string;
  month: string;
  todayUsd: number;
  monthUsd: number;
  allTimeUsd: number;
  inputTokens: number;
  outputTokens: number;
  estimated: boolean;
  cloudCalls: number;
  keptLocal: number;
  budgetHitDay?: string;
}

export function emptySpend(now: number): SpendStore {
  const d = new Date(now);
  return {
    day: localDay(d),
    month: localMonth(d),
    todayUsd: 0,
    monthUsd: 0,
    allTimeUsd: 0,
    inputTokens: 0,
    outputTokens: 0,
    estimated: false,
    cloudCalls: 0,
    keptLocal: 0,
  };
}

const finite = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0);

export function rollSpend(s: SpendStore | null | undefined, now: number): SpendStore {
  const base = s && typeof s === 'object' && typeof s.day === 'string' ? s : emptySpend(now);
  const d = new Date(now);
  const day = localDay(d);
  const month = localMonth(d);
  return {
    ...base,
    day,
    month,
    todayUsd: base.day === day ? base.todayUsd : 0,
    monthUsd: base.month === month ? base.monthUsd : 0,
  };
}

export function estimateTokens(chars: number): number {
  return Math.max(0, Math.ceil(finite(chars) / CHARS_PER_TOKEN_ESTIMATE));
}

export function usageCostUsd(u: JudgeUsage, byok: Pick<Settings['byok'], 'inputPricePerMTok' | 'outputPricePerMTok'>): number {
  if (typeof u.costUsd === 'number' && Number.isFinite(u.costUsd) && u.costUsd >= 0) return u.costUsd;
  return (finite(u.inputTokens) * finite(byok.inputPricePerMTok) + finite(u.outputTokens) * finite(byok.outputPricePerMTok)) / 1e6;
}

export function applyUsage(s: SpendStore, u: JudgeUsage, settings: Pick<Settings, 'byok'>, now: number): SpendStore {
  const r = rollSpend(s, now);
  const cost = usageCostUsd(u, settings.byok);
  const next: SpendStore = {
    ...r,
    todayUsd: r.todayUsd + cost,
    monthUsd: r.monthUsd + cost,
    allTimeUsd: r.allTimeUsd + cost,
    inputTokens: r.inputTokens + Math.round(finite(u.inputTokens)),
    outputTokens: r.outputTokens + Math.round(finite(u.outputTokens)),
    estimated: r.estimated || !!u.estimated,
    cloudCalls: r.cloudCalls + 1,
  };
  const budget = finite(settings.byok.dailyBudgetUsd);
  if (budget > 0 && next.todayUsd >= budget) next.budgetHitDay = next.day;
  return next;
}

export function budgetExhausted(s: SpendStore | null | undefined, settings: Pick<Settings, 'byok'>, now: number): boolean {
  const budget = finite(settings.byok.dailyBudgetUsd);
  if (budget <= 0) return false;
  return rollSpend(s, now).todayUsd >= budget;
}

export function toCloudSpend(s: SpendStore | null | undefined, now: number): CloudSpend {
  const r = rollSpend(s, now);
  return {
    todayUsd: r.todayUsd,
    monthUsd: r.monthUsd,
    allTimeUsd: r.allTimeUsd,
    inputTokens: r.inputTokens,
    outputTokens: r.outputTokens,
    estimated: r.estimated,
    cloudCalls: r.cloudCalls,
    keptLocal: r.keptLocal,
    budgetHitToday: r.budgetHitDay === r.day,
  };
}

export function recordUsage(u: JudgeUsage, settings: Pick<Settings, 'byok'>, now = Date.now()): Promise<SpendStore> {
  return updateKey<SpendStore | null>('local', SPEND_KEY, null, (s) => applyUsage(rollSpend(s, now), u, settings, now)) as Promise<SpendStore>;
}

export async function recordKeptLocal(n: number, now = Date.now()): Promise<void> {
  const k = Math.max(0, Math.floor(Number(n) || 0));
  if (!k) return;
  await updateKey<SpendStore | null>('local', SPEND_KEY, null, (s) => {
    const r = rollSpend(s, now);
    return { ...r, keptLocal: r.keptLocal + k };
  });
}

export async function isBudgetExhausted(settings: Pick<Settings, 'byok'>, now = Date.now()): Promise<boolean> {
  return budgetExhausted(await readKey<SpendStore | null>('local', SPEND_KEY, null), settings, now);
}

export async function markBudgetHit(now = Date.now()): Promise<void> {
  await updateKey<SpendStore | null>('local', SPEND_KEY, null, (s) => {
    const r = rollSpend(s, now);
    return { ...r, budgetHitDay: r.day };
  });
}

export async function readSpend(now = Date.now()): Promise<CloudSpend> {
  return toCloudSpend(await readKey<SpendStore | null>('local', SPEND_KEY, null), now);
}
