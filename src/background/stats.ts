import type { Stats } from '../shared/types';
import { readKey, updateKey } from './storage';
import { impactTotals } from './impact';
import { localDay } from './day';

export { localDay };

export const TAB_COUNTS_KEY = 'tabCounts';
export const STATS_KEY = 'stats';
export const BADGE_COLOR = '#7A1219';
export const BADGE_TEXT_COLOR = '#FFFFFF';

export function badgeText(n: number): string {
  if (n <= 0) return '';
  if (n > 999) return '999+';
  return String(n);
}

async function setBadge(tabId: number, n: number): Promise<void> {
  const action = (globalThis as { chrome?: typeof chrome }).chrome?.action;
  if (!action) return;
  try {
    await action.setBadgeBackgroundColor({ tabId, color: BADGE_COLOR });
    if (typeof action.setBadgeTextColor === 'function') await action.setBadgeTextColor({ tabId, color: BADGE_TEXT_COLOR });
    await action.setBadgeText({ tabId, text: badgeText(n) });
  } catch {
    void 0;
  }
}

export async function addCount(tabId: number | undefined, n: number): Promise<void> {
  const k = Math.max(0, Math.min(10_000, Math.floor(Number(n) || 0)));
  if (!k || tabId === undefined || tabId < 0) return;
  const counts = await updateKey<Record<string, number>>('session', TAB_COUNTS_KEY, {}, (c) => ({ ...c, [tabId]: (c[tabId] ?? 0) + k }));
  await setBadge(tabId, counts[tabId] ?? 0);
}

export async function getStats(tabId: number | undefined, now = new Date()): Promise<Stats> {
  const totals = await impactTotals(now.getTime());
  const counts = await readKey<Record<string, number>>('session', TAB_COUNTS_KEY, {});
  return { tab: tabId === undefined ? 0 : counts[tabId] ?? 0, today: totals.today, allTime: totals.allTime, day: localDay(now) };
}

export async function clearTabCount(tabId: number, resetBadge = true): Promise<void> {
  await updateKey<Record<string, number>>('session', TAB_COUNTS_KEY, {}, (c) => {
    if (!(tabId in c)) return c;
    const next = { ...c };
    delete next[tabId];
    return next;
  });
  if (resetBadge) await setBadge(tabId, 0);
}
