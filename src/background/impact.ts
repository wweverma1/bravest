import type { HiddenEntry, ImpactDay, ImpactReport, ReasonCode, CloudSpend } from '../shared/types';
import { readKey, updateKey } from './storage';
import { knownReason, platformOf } from './platform';
import { localDay } from './day';

export const IMPACT_KEY = 'impact';
export const LEGACY_STATS_KEY = 'stats';
export const IMPACT_DAYS_KEPT = 90;
export const ESTIMATED_SECONDS_SAVED_PER_ITEM = 6;
export const MILESTONES = [100, 1000, 10000] as const;
export const MAX_UNIQUE_HASHES_PER_DAY = 20_000;
export const MAX_REMEMBERED_DECISIONS = 5_000;

export type Decision = 'slop' | 'not-slop';

export interface ImpactStore {
  schema: 1;
  days: ImpactDay[];
  allTime: number;
  byPlatform: Record<string, number>;
  byReason: Partial<Record<ReasonCode, number>>;
  milestones: Record<string, number>;
  uniqueHashesToday: { day: string; hashes: string[] };
  reviewed: { confirmed: number; rejected: number };
  decisionByHash: Record<string, Decision>;
}

export function emptyImpact(day: string): ImpactStore {
  return {
    schema: 1,
    days: [],
    allTime: 0,
    byPlatform: {},
    byReason: {},
    milestones: {},
    uniqueHashesToday: { day, hashes: [] },
    reviewed: { confirmed: 0, rejected: 0 },
    decisionByHash: {},
  };
}

function isImpactStore(v: unknown): v is ImpactStore {
  return !!v && typeof v === 'object' && (v as ImpactStore).schema === 1 && Array.isArray((v as ImpactStore).days);
}

async function seededImpact(current: unknown, now: number): Promise<ImpactStore> {
  const day = localDay(new Date(now));
  if (isImpactStore(current)) return current;
  const store = emptyImpact(day);
  const legacy = await readKey<{ today?: number; allTime?: number; day?: string } | null>('local', LEGACY_STATS_KEY, null);
  const allTime = Math.max(0, Math.floor(Number(legacy?.allTime) || 0));
  if (allTime > 0) {
    store.allTime = allTime;
    store.byPlatform = { other: allTime };
    for (const at of MILESTONES) if (allTime >= at) store.milestones[at] = now;
    const today = legacy?.day === day ? Math.max(0, Math.min(allTime, Math.floor(Number(legacy?.today) || 0))) : 0;
    if (today > 0) store.days.push({ day, total: today, byPlatform: { other: today }, byReason: {}, byLayer: { 1: 0, 2: 0 } });
  }
  return store;
}

function bump<K extends string>(rec: Partial<Record<K, number>>, key: K, by = 1): void {
  rec[key] = (rec[key] ?? 0) + by;
}

export function applyHidden(store: ImpactStore, entries: HiddenEntry[], now: number): { store: ImpactStore; firstSightingsToday: HiddenEntry[] } {
  const day = localDay(new Date(now));
  const next: ImpactStore = structuredClone(store);
  if (next.uniqueHashesToday.day !== day) next.uniqueHashesToday = { day, hashes: [] };
  const uniqueToday = new Set(next.uniqueHashesToday.hashes);
  const firstSightingsToday: HiddenEntry[] = [];
  let bucket = next.days.find((d) => d.day === day);
  for (const e of entries) {
    if (!e.verdict?.isSlop || uniqueToday.has(e.hash)) continue;
    if (uniqueToday.size >= MAX_UNIQUE_HASHES_PER_DAY) break;
    uniqueToday.add(e.hash);
    firstSightingsToday.push(e);
    if (!bucket) {
      bucket = { day, total: 0, byPlatform: {}, byReason: {}, byLayer: { 1: 0, 2: 0 } };
      next.days.push(bucket);
    }
    const platform = platformOf(e.domain);
    const reason = knownReason(e.verdict.reasonCode);
    const layer = e.verdict.layer === 2 ? 2 : 1;
    bucket.total += 1;
    bump(bucket.byPlatform, platform);
    bump(bucket.byReason, reason);
    bucket.byLayer[layer] += 1;
    next.allTime += 1;
    bump(next.byPlatform, platform);
    bump(next.byReason, reason);
    for (const at of MILESTONES) if (next.allTime >= at && next.milestones[at] === undefined) next.milestones[at] = now;
  }
  next.uniqueHashesToday.hashes = [...uniqueToday];
  next.days.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  if (next.days.length > IMPACT_DAYS_KEPT) next.days = next.days.slice(next.days.length - IMPACT_DAYS_KEPT);
  return { store: next, firstSightingsToday };
}

export function applyReview(store: ImpactStore, hash: string, decision: Decision): ImpactStore {
  const next: ImpactStore = { ...store, reviewed: { ...store.reviewed }, decisionByHash: { ...store.decisionByHash } };
  const previous = next.decisionByHash[hash];
  if (previous === decision) return store;
  if (previous === 'slop') next.reviewed.confirmed = Math.max(0, next.reviewed.confirmed - 1);
  if (previous === 'not-slop') next.reviewed.rejected = Math.max(0, next.reviewed.rejected - 1);
  if (decision === 'slop') next.reviewed.confirmed += 1;
  else next.reviewed.rejected += 1;
  delete next.decisionByHash[hash];
  next.decisionByHash[hash] = decision;
  const keys = Object.keys(next.decisionByHash);
  for (let i = 0; i < keys.length - MAX_REMEMBERED_DECISIONS; i++) delete next.decisionByHash[keys[i]];
  return next;
}

export async function recordHiddenImpact(entries: HiddenEntry[], now = Date.now()): Promise<HiddenEntry[]> {
  let fresh: HiddenEntry[] = [];
  await updateKey<unknown>('local', IMPACT_KEY, null, async (current) => {
    const result = applyHidden(await seededImpact(current, now), entries, now);
    fresh = result.firstSightingsToday;
    return result.store;
  });
  return fresh;
}

export async function recordReview(hash: string, decision: Decision, now = Date.now()): Promise<void> {
  await updateKey<unknown>('local', IMPACT_KEY, null, async (current) => applyReview(await seededImpact(current, now), hash, decision));
}

export async function readImpact(now = Date.now()): Promise<ImpactStore> {
  return seededImpact(await readKey<unknown>('local', IMPACT_KEY, null), now);
}

export async function impactTotals(now = Date.now()): Promise<{ today: number; allTime: number; day: string }> {
  const day = localDay(new Date(now));
  const store = await readImpact(now);
  return { today: store.days.find((d) => d.day === day)?.total ?? 0, allTime: store.allTime, day };
}

export function buildReport(
  store: ImpactStore,
  extras: { spend: CloudSpend; audit: { sampled: number; correct: number } },
  now: number,
): ImpactReport {
  const day = localDay(new Date(now));
  const { confirmed, rejected } = store.reviewed;
  return {
    days: store.days.map((d) => structuredClone(d)),
    totals: {
      allTime: store.allTime,
      today: store.days.find((d) => d.day === day)?.total ?? 0,
      byPlatform: { ...store.byPlatform },
      byReason: { ...store.byReason },
    },
    reviewed: { confirmed, rejected, unreviewed: Math.max(0, store.allTime - confirmed - rejected) },
    audit: { ...extras.audit },
    spend: extras.spend,
    timeSavedSeconds: store.allTime * ESTIMATED_SECONDS_SAVED_PER_ITEM,
    milestones: MILESTONES.map((at) => {
      const reachedAt = store.milestones[at];
      return reachedAt === undefined ? { at } : { at, reachedAt };
    }),
  };
}
