import type { ReasonCode } from '../shared/types';
import { readKey, updateKey } from './storage';

export const SIGNAL_STATS_KEY = 'signalStats';
export const MIN_DECISIONS = 5;
export const MIN_MULTIPLIER = 0.5;
export const MAX_MULTIPLIER = 1.2;

export type SignalTally = { slop: number; notSlop: number };
export type SignalStats = Record<string, SignalTally>;
export type Decision = 'slop' | 'not-slop';

export function signalAdjustments(stats: SignalStats): Partial<Record<ReasonCode, number>> {
  const out: Partial<Record<ReasonCode, number>> = {};
  for (const [code, tally] of Object.entries(stats ?? {})) {
    const slop = Math.max(0, Number(tally?.slop) || 0);
    const notSlop = Math.max(0, Number(tally?.notSlop) || 0);
    const n = slop + notSlop;
    if (n < MIN_DECISIONS) continue;
    const precision = (slop + 1) / (n + 2);
    const m = MIN_MULTIPLIER + (MAX_MULTIPLIER - MIN_MULTIPLIER) * precision;
    out[code as ReasonCode] = Math.round(Math.min(MAX_MULTIPLIER, Math.max(MIN_MULTIPLIER, m)) * 1000) / 1000;
  }
  return out;
}

export function applyDecision(stats: SignalStats, signals: string[], decision: Decision, previous?: Decision): SignalStats {
  const next: SignalStats = { ...stats };
  const field = (d: Decision): keyof SignalTally => (d === 'slop' ? 'slop' : 'notSlop');
  for (const code of new Set(signals)) {
    if (!code || typeof code !== 'string' || code.length > 48) continue;
    if (previous === decision) continue;
    const tally: SignalTally = { slop: next[code]?.slop ?? 0, notSlop: next[code]?.notSlop ?? 0 };
    if (previous) tally[field(previous)] = Math.max(0, tally[field(previous)] - 1);
    tally[field(decision)] += 1;
    next[code] = tally;
  }
  return next;
}

export function getSignalStats(): Promise<SignalStats> {
  return readKey<SignalStats>('local', SIGNAL_STATS_KEY, {});
}

export function recordSignalDecision(signals: string[], decision: Decision, previous?: Decision): Promise<SignalStats> {
  return updateKey<SignalStats>('local', SIGNAL_STATS_KEY, {}, (s) => applyDecision(s, signals, decision, previous));
}
