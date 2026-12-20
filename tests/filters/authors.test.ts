import { applyAuthorPrior, AUTHOR_HALF_LIFE_MS, AUTHOR_PRIOR_MAX, authorPrior, updateAuthor } from '../../src/filters/authors';
import { SENSITIVITY_THRESHOLD } from '../../src/shared/types';

const NOW = Date.UTC(2026, 11, 20);

describe('updateAuthor', () => {
  it('accumulates evidence from nothing', () => {
    expect(updateAuthor(undefined, { slop: 1, clean: 0 }, NOW)).toEqual({ slopEvidence: 1, cleanEvidence: 0, updatedAt: NOW });
  });

  it('halves old evidence after one half-life', () => {
    const s = updateAuthor({ slopEvidence: 4, cleanEvidence: 2, updatedAt: NOW - AUTHOR_HALF_LIFE_MS }, { slop: 1, clean: 0 }, NOW);
    expect(s.slopEvidence).toBeCloseTo(3);
    expect(s.cleanEvidence).toBeCloseTo(1);
  });

  it('ignores negative, NaN and future timestamps safely', () => {
    const s = updateAuthor({ slopEvidence: NaN, cleanEvidence: -3, updatedAt: NOW + 1e9 }, { slop: -1, clean: NaN }, NOW);
    expect(s).toEqual({ slopEvidence: 0, cleanEvidence: 0, updatedAt: NOW });
  });
});

describe('authorPrior', () => {
  it('is zero without enough evidence', () => {
    expect(authorPrior(undefined, NOW)).toBe(0);
    expect(authorPrior({ slopEvidence: 2, cleanEvidence: 0, updatedAt: NOW }, NOW)).toBe(0);
  });

  it('is positive for repeat slop authors and capped', () => {
    const p = authorPrior({ slopEvidence: 50, cleanEvidence: 0, updatedAt: NOW }, NOW);
    expect(p).toBe(AUTHOR_PRIOR_MAX);
    expect(authorPrior({ slopEvidence: 3, cleanEvidence: 0, updatedAt: NOW }, NOW)).toBeGreaterThan(0);
  });

  it('is negative for consistently clean authors', () => {
    expect(authorPrior({ slopEvidence: 0, cleanEvidence: 10, updatedAt: NOW }, NOW)).toBeLessThan(0);
  });

  it('fades as evidence decays below the minimum', () => {
    const stats = { slopEvidence: 4, cleanEvidence: 0, updatedAt: NOW - 3 * AUTHOR_HALF_LIFE_MS };
    expect(authorPrior(stats, NOW)).toBe(0);
  });
});

describe('applyAuthorPrior', () => {
  it('never crosses the strictest slop threshold on its own', () => {
    expect(applyAuthorPrior(0, AUTHOR_PRIOR_MAX)).toBe(0);
    expect(applyAuthorPrior(0.1, AUTHOR_PRIOR_MAX)).toBeLessThan(SENSITIVITY_THRESHOLD.strict.slop);
    expect(applyAuthorPrior(0.3, AUTHOR_PRIOR_MAX)).toBeLessThan(SENSITIVITY_THRESHOLD.strict.slop);
  });

  it('pushes uncertain items over the balanced threshold', () => {
    expect(applyAuthorPrior(0.55, AUTHOR_PRIOR_MAX)).toBeGreaterThanOrEqual(SENSITIVITY_THRESHOLD.balanced.slop);
  });

  it('dampens scores for clean authors', () => {
    expect(applyAuthorPrior(0.6, -0.15)).toBeCloseTo(0.51);
  });
});
