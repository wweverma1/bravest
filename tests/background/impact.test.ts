import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  applyHidden,
  applyReview,
  buildReport,
  emptyImpact,
  ESTIMATED_SECONDS_SAVED_PER_ITEM,
  IMPACT_DAYS_KEPT,
  readImpact,
  recordHiddenImpact,
} from '../../src/background/impact';
import { platformOf } from '../../src/background/platform';
import { addToPool, samplePool, AUDIT_POOL_MAX } from '../../src/background/audit';
import { applyUsage, budgetExhausted, emptySpend, toCloudSpend, usageCostUsd } from '../../src/background/spend';
import { applyAuthorEvidence, authorKey, authorSnapshot, pruneAuthors } from '../../src/background/authors-store';
import { resetMemoryStorage } from '../../src/background/storage';
import type { HiddenEntry, ReasonCode } from '../../src/shared/types';
import { installChromeMock, uninstallChromeMock } from '../helpers/chrome-mock';

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();

function hidden(hash: string, domain = 'www.reddit.com', reasonCode: ReasonCode = 'template-opener', layer: 1 | 2 = 1, isSlop = true): HiddenEntry {
  return { hash, kind: 'post', domain, snippet: `snippet ${hash}`, verdict: { isSlop, confidence: 0.8, reasonCode, shortLabel: 'x', layer }, signals: ['template-opener'], ts: 1, authorId: 'u1' };
}

const spend = toCloudSpend(null, at(2026, 12, 20));

describe('platform derivation', () => {
  it.each([
    ['www.youtube.com', 'youtube'],
    ['m.youtube.com', 'youtube'],
    ['old.reddit.com', 'reddit'],
    ['www.linkedin.com', 'linkedin'],
    ['x.com', 'x'],
    ['twitter.com', 'x'],
    ['www.google.com', 'google'],
    ['www.google.co.uk', 'google'],
    ['medium.com', 'medium'],
    ['blog.medium.com', 'medium'],
    ['netflix.com', 'other'],
    ['notreddit.com', 'other'],
    ['google.evil.example', 'other'],
    ['', 'other'],
  ])('%s -> %s', (domain, platform) => expect(platformOf(domain)).toBe(platform));
});

describe('impact roll-up', () => {
  it('counts each hash once per local day, by platform, reason and layer', () => {
    const day1 = at(2026, 12, 20);
    let { store, firstSightingsToday } = applyHidden(
      emptyImpact('2026-12-20'),
      [hidden('a'), hidden('a'), hidden('b', 'x.com', 'model-judgement', 2), hidden('c', 'netflix.com', 'bogus' as ReasonCode), hidden('n', 'x.com', 'clean', 2, false)],
      day1,
    );
    expect(firstSightingsToday.map((e) => e.hash)).toEqual(['a', 'b', 'c']);
    ({ store } = applyHidden(store, [hidden('a'), hidden('b')], day1 + 1000));
    expect(store.allTime).toBe(3);
    expect(store.days).toHaveLength(1);
    expect(store.days[0]).toMatchObject({ day: '2026-12-20', total: 3, byPlatform: { reddit: 1, x: 1, other: 1 }, byLayer: { 1: 2, 2: 1 } });
    expect(store.days[0].byReason).toEqual({ 'template-opener': 1, 'model-judgement': 2 });
    ({ store } = applyHidden(store, [hidden('a')], at(2026, 12, 21)));
    expect(store.allTime).toBe(4);
    expect(store.days.map((d) => d.total)).toEqual([3, 1]);
  });

  it('keeps 90 days but all-time totals survive pruning', () => {
    let store = emptyImpact('2026-01-01');
    for (let i = 0; i < 100; i++) store = applyHidden(store, [hidden(`h${i}`)], at(2026, 1, 1) + i * 86_400_000).store;
    expect(store.days).toHaveLength(IMPACT_DAYS_KEPT);
    expect(store.allTime).toBe(100);
    expect(store.byPlatform.reddit).toBe(100);
  });

  it('marks milestones once with the time they were reached', () => {
    let store = emptyImpact('2026-12-20');
    const items = Array.from({ length: 120 }, (_, i) => hidden(`m${i}`));
    store = applyHidden(store, items.slice(0, 99), 1000).store;
    expect(store.milestones[100]).toBeUndefined();
    store = applyHidden(store, items.slice(99), 2000).store;
    expect(store.milestones[100]).toBe(2000);
    const report = buildReport(store, { spend, audit: { sampled: 0, correct: 0 } }, 2000);
    expect(report.milestones).toEqual([{ at: 100, reachedAt: 2000 }, { at: 1000 }, { at: 10000 }]);
    expect(report.timeSavedSeconds).toBe(120 * ESTIMATED_SECONDS_SAVED_PER_ITEM);
  });

  it('tallies reviews with flips and derives unreviewed', () => {
    let store = applyHidden(emptyImpact('d'), [hidden('a'), hidden('b'), hidden('c')], at(2026, 12, 20)).store;
    store = applyReview(store, 'a', 'slop');
    store = applyReview(store, 'b', 'not-slop');
    store = applyReview(store, 'b', 'slop');
    store = applyReview(store, 'b', 'slop');
    const r = buildReport(store, { spend, audit: { sampled: 2, correct: 1 } }, at(2026, 12, 20));
    expect(r.reviewed).toEqual({ confirmed: 2, rejected: 0, unreviewed: 1 });
    expect(r.audit).toEqual({ sampled: 2, correct: 1 });
    expect(r.totals).toMatchObject({ allTime: 3, today: 3 });
  });

  describe('persisted', () => {
    beforeEach(() => {
      resetMemoryStorage();
      installChromeMock();
    });
    afterEach(() => uninstallChromeMock());

    it('returns only first sightings and persists under impact', async () => {
      expect((await recordHiddenImpact([hidden('a'), hidden('b')], at(2026, 12, 20))).length).toBe(2);
      expect((await recordHiddenImpact([hidden('a')], at(2026, 12, 20, 13))).length).toBe(0);
      expect((await readImpact(at(2026, 12, 20))).allTime).toBe(2);
    });
  });
});

describe('audit pool', () => {
  it('keeps the newest 300 slop items with snippets and samples unaudited, undecided ones', () => {
    let pool = addToPool([], Array.from({ length: 310 }, (_, i) => hidden(`p${i}`)));
    pool = addToPool(pool, [hidden('clean', 'x.com', 'clean', 2, false)]);
    expect(pool).toHaveLength(AUDIT_POOL_MAX);
    expect(pool[0].hash).toBe('p10');
    expect(pool[0].snippet).toBe('snippet p10');
    pool[0] = { ...pool[0], audited: true };
    pool[1] = { ...pool[1], decision: 'slop' };
    const sample = samplePool(pool, 400, () => 0.5);
    expect(sample).toHaveLength(20);
    expect(sample.some((s) => s.hash === 'p10' || s.hash === 'p11')).toBe(false);
    expect(new Set(sample.map((s) => s.hash)).size).toBe(20);
    expect(Object.keys(sample[0]).sort()).toEqual(['domain', 'hash', 'kind', 'snippet', 'ts', 'verdict']);
    expect(samplePool(pool, 3).length).toBe(3);
  });
});

describe('cloud spend', () => {
  const settings = (over: Partial<{ inputPricePerMTok: number; outputPricePerMTok: number; dailyBudgetUsd: number }> = {}) => ({
    byok: { baseUrl: '', apiKey: '', model: '', inputPricePerMTok: 1, outputPricePerMTok: 4, dailyBudgetUsd: 0, ...over },
  });

  it('prices tokens unless the API reported a cost', () => {
    expect(usageCostUsd({ inputTokens: 1_000_000, outputTokens: 500_000, estimated: false }, settings().byok)).toBeCloseTo(3);
    expect(usageCostUsd({ inputTokens: 1_000_000, outputTokens: 500_000, costUsd: 0.01, estimated: false }, settings().byok)).toBe(0.01);
    expect(usageCostUsd({ inputTokens: 10, outputTokens: 10, estimated: true }, settings({ inputPricePerMTok: Number.NaN }).byok)).toBeCloseTo(0.00004);
  });

  it('accumulates today/month/all-time, flags estimates and rolls over', () => {
    const t1 = at(2026, 12, 20);
    let s = applyUsage(emptySpend(t1), { inputTokens: 1000, outputTokens: 100, estimated: false }, settings(), t1);
    s = applyUsage(s, { inputTokens: 1000, outputTokens: 100, estimated: true }, settings(), t1);
    let c = toCloudSpend(s, t1);
    expect(c).toMatchObject({ inputTokens: 2000, outputTokens: 200, cloudCalls: 2, estimated: true, budgetHitToday: false });
    expect(c.todayUsd).toBeCloseTo(0.0028);
    c = toCloudSpend(s, at(2026, 12, 21));
    expect(c.todayUsd).toBe(0);
    expect(c.monthUsd).toBeCloseTo(0.0028);
    c = toCloudSpend(s, at(2027, 1, 1));
    expect(c.monthUsd).toBe(0);
    expect(c.allTimeUsd).toBeCloseTo(0.0028);
  });

  it('cuts off at the daily budget until the next local day', () => {
    const t1 = at(2026, 12, 20);
    const cfg = settings({ dailyBudgetUsd: 0.01 });
    let s = applyUsage(emptySpend(t1), { inputTokens: 1, outputTokens: 1, costUsd: 0.004, estimated: false }, cfg, t1);
    expect(budgetExhausted(s, cfg, t1)).toBe(false);
    s = applyUsage(s, { inputTokens: 1, outputTokens: 1, costUsd: 0.007, estimated: false }, cfg, t1);
    expect(budgetExhausted(s, cfg, t1)).toBe(true);
    expect(toCloudSpend(s, t1).budgetHitToday).toBe(true);
    expect(budgetExhausted(s, cfg, at(2026, 12, 21))).toBe(false);
    expect(toCloudSpend(s, at(2026, 12, 21)).budgetHitToday).toBe(false);
    expect(budgetExhausted(s, settings({ dailyBudgetUsd: 0 }), t1)).toBe(false);
  });
});

describe('author memory', () => {
  const DAY = 86_400_000;
  it('keys by platform, decays old evidence and prunes least-recently updated', () => {
    expect(authorKey('old.reddit.com', 'u/spam')).toBe('reddit:u/spam');
    expect(authorKey('x.com', '  ')).toBeNull();
    let t = applyAuthorEvidence({}, [{ domain: 'x.com', authorId: 'a', slop: 0.8, clean: 0 }], 0);
    t = applyAuthorEvidence(t, [{ domain: 'twitter.com', authorId: 'a', slop: 0, clean: 3 }], 30 * DAY);
    expect(t['x:a'].slopEvidence).toBeCloseTo(0.4, 2);
    expect(t['x:a'].cleanEvidence).toBe(3);
    expect(applyAuthorEvidence(t, [{ domain: 'x.com', authorId: 'b', slop: 0, clean: 0 }], 1)).toBe(t);
    const many: Record<string, any> = {};
    for (let i = 0; i < 12; i++) many[`x:${i}`] = { slopEvidence: 1, cleanEvidence: 0, updatedAt: i };
    const pruned = pruneAuthors(many, 10);
    expect(Object.keys(pruned)).toHaveLength(10);
    expect(pruned['x:0']).toBeUndefined();
    expect(pruned['x:11']).toBeDefined();
    expect(Object.keys(authorSnapshot(many, 3)).sort()).toEqual(['x:10', 'x:11', 'x:9']);
  });
});
