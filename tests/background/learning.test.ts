import { describe, expect, it } from 'vitest';
import { applyDecision, MAX_MULTIPLIER, MIN_MULTIPLIER, signalAdjustments } from '../../src/background/learning';

describe('signalAdjustments', () => {
  it('ignores signals with fewer than 5 decisions', () => {
    expect(signalAdjustments({ 'template-opener': { slop: 4, notSlop: 0 } })).toEqual({});
  });

  it('boosts confirmed signals up to 1.2 and dampens rejected ones down to 0.5', () => {
    const adj = signalAdjustments({
      'template-opener': { slop: 100, notSlop: 0 },
      'engagement-bait': { slop: 0, notSlop: 100 },
      'low-density': { slop: 5, notSlop: 5 },
    });
    expect(adj['template-opener']).toBeLessThanOrEqual(MAX_MULTIPLIER);
    expect(adj['template-opener']).toBeGreaterThan(1.18);
    expect(adj['engagement-bait']).toBeGreaterThanOrEqual(MIN_MULTIPLIER);
    expect(adj['engagement-bait']).toBeLessThan(0.52);
    expect(adj['low-density']).toBeCloseTo(0.85, 2);
  });

  it('uses Laplace smoothing for small samples', () => {
    expect(signalAdjustments({ 'low-density': { slop: 5, notSlop: 0 } })['low-density'] as number).toBeCloseTo(0.5 + 0.7 * (6 / 7), 3);
  });

  it('tolerates junk input', () => {
    expect(signalAdjustments({ a: { slop: NaN, notSlop: -4 } as any })).toEqual({});
  });
});

describe('applyDecision', () => {
  it('tallies each distinct signal once and moves counts when a decision flips', () => {
    let s = applyDecision({}, ['a', 'a', 'b'], 'slop');
    expect(s).toEqual({ a: { slop: 1, notSlop: 0 }, b: { slop: 1, notSlop: 0 } });
    s = applyDecision(s, ['a', 'b'], 'not-slop', 'slop');
    expect(s).toEqual({ a: { slop: 0, notSlop: 1 }, b: { slop: 0, notSlop: 1 } });
    expect(applyDecision(s, ['a'], 'not-slop', 'not-slop')).toEqual(s);
  });
});
