import type { Stats } from '../shared/types';
import { readKey, updateKey } from './storage';

export const TAB_COUNTS_KEY = 'tabCounts';
export const STATS_KEY = 'stats';
export const BADGE_COLOR = '#FF5C35';

type Totals = { today: number; allTime: number; day: string };

export function localDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function badgeText(n: number): string {
  if (n <= 0) return '';
  if (n > 999) return '999+';
  return String(n);
}

function rollDay(t: Totals, day: string): Totals {
  return t.day === day ? t : { today: 0, allTime: t.allTime, day };
}

async function setBadge(tabId: number, n: number): Promise<void> {
  const action = (globalThis as { chrome?: typeof chrome }).chrome?.action;
  if (!action) return;
  try {
    await action.setBadgeBackgroundColor({ tabId, color: BADGE_COLOR });
    if (typeof action.setBadgeTextColor === 'function') await action.setBadgeTextColor({ tabId, color: '#FFFFFF' });
    await action.setBadgeText({ tabId, text: badgeText(n) });
  } catch {
    void 0;
  }
}

export async function addCount(tabId: number | undefined, n: number, now = new Date()): Promise<void> {
  const k = Math.max(0, Math.min(10_000, Math.floor(Number(n) || 0)));
  if (!k) return;
  const day = localDay(now);
  await updateKey<Totals>('local', STATS_KEY, { today: 0, allTime: 0, day }, (t) => {
    const r = rollDay(t, day);
    return { today: r.today + k, allTime: r.allTime + k, day };
  });
  if (tabId === undefined || tabId < 0) return;
  const counts = await updateKey<Record<string, number>>('session', TAB_COUNTS_KEY, {}, (c) => ({ ...c, [tabId]: (c[tabId] ?? 0) + k }));
  await setBadge(tabId, counts[tabId] ?? 0);
}

export async function getStats(tabId: number | undefined, now = new Date()): Promise<Stats> {
  const day = localDay(now);
  const totals = rollDay(await readKey<Totals>('local', STATS_KEY, { today: 0, allTime: 0, day }), day);
  const counts = await readKey<Record<string, number>>('session', TAB_COUNTS_KEY, {});
  return { tab: tabId === undefined ? 0 : counts[tabId] ?? 0, today: totals.today, allTime: totals.allTime, day };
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
