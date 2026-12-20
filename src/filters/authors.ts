import type { AuthorStats } from '../shared/types';

export const AUTHOR_HALF_LIFE_MS = 30 * 24 * 60 * 60 * 1000;
export const AUTHOR_MIN_EVIDENCE = 3;
export const AUTHOR_PRIOR_MAX = 0.25;
export const AUTHOR_PRIOR_MIN = -0.15;
const PRIOR_ALPHA = 1;
const PRIOR_BETA = 4;
export const AUTHOR_BASE_RATE = PRIOR_ALPHA / (PRIOR_ALPHA + PRIOR_BETA);

function decay(stats: AuthorStats, now: number): { slop: number; clean: number } {
  const dt = Math.max(0, now - (Number.isFinite(stats.updatedAt) ? stats.updatedAt : now));
  const f = Math.pow(0.5, dt / AUTHOR_HALF_LIFE_MS);
  const slop = Number.isFinite(stats.slopEvidence) ? Math.max(0, stats.slopEvidence) : 0;
  const clean = Number.isFinite(stats.cleanEvidence) ? Math.max(0, stats.cleanEvidence) : 0;
  return { slop: slop * f, clean: clean * f };
}

export function updateAuthor(prev: AuthorStats | undefined, evidence: { slop: number; clean: number }, now: number): AuthorStats {
  const base = prev ? decay(prev, now) : { slop: 0, clean: 0 };
  const add = (x: number) => (Number.isFinite(x) ? Math.max(0, x) : 0);
  return { slopEvidence: base.slop + add(evidence.slop), cleanEvidence: base.clean + add(evidence.clean), updatedAt: now };
}

export function authorPrior(stats: AuthorStats | undefined, now: number): number {
  if (!stats) return 0;
  const { slop, clean } = decay(stats, now);
  if (slop + clean < AUTHOR_MIN_EVIDENCE) return 0;
  const mean = (slop + PRIOR_ALPHA) / (slop + clean + PRIOR_ALPHA + PRIOR_BETA);
  const prior = mean - AUTHOR_BASE_RATE;
  return Math.max(AUTHOR_PRIOR_MIN, Math.min(AUTHOR_PRIOR_MAX, prior));
}

export function applyAuthorPrior(score: number, prior: number): number {
  if (!prior || score <= 0) return score;
  if (prior < 0) return Math.max(0, score * (1 + prior));
  return Math.min(1, score + (prior * score) / (score + 0.25));
}
