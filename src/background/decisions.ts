import type { HiddenEntry, Verdict } from '../shared/types';
import type { VerdictStore } from './queue';
import { logHidden, setDecision } from './hidden-log';
import { recordSignalDecision, type Decision } from './learning';
import { recordHiddenImpact, recordReview } from './impact';
import { addHiddenToPool, markPool } from './audit';
import { decisionEvidence, recordAuthorEvidence, type AuthorEvidence } from './authors-store';
import { recordKeptLocal } from './spend';

export function overrideVerdict(decision: Decision): Verdict {
  return decision === 'not-slop'
    ? { isSlop: false, confidence: 1, reasonCode: 'user-override', shortLabel: 'You marked: not slop', layer: 1 }
    : { isSlop: true, confidence: 1, reasonCode: 'user-override', shortLabel: 'You marked: slop', layer: 1 };
}

export interface DecisionInput {
  hash: string;
  decision: Decision;
  tabId?: number;
  domain?: string;
  authorId?: string;
}

export async function recordDecision(cache: VerdictStore, input: DecisionInput): Promise<void> {
  if (typeof input.hash !== 'string' || !input.hash || input.hash.length > 128) return;
  try {
    await cache.put([{ hash: input.hash, verdict: overrideVerdict(input.decision) }]);
  } catch {
    void 0;
  }
  const { entry, previous } = await setDecision(input.tabId, input.hash, input.decision);
  const pooled = await markPool(input.hash, { decision: input.decision });
  const signals = entry?.signals ?? pooled?.signals ?? [];
  const prior = previous ?? pooled?.decision;
  if (signals.length) await recordSignalDecision(signals, input.decision, prior);
  await recordReview(input.hash, input.decision);
  if (prior !== input.decision) {
    const domain = entry?.domain ?? pooled?.domain ?? input.domain ?? '';
    const authorId = entry?.authorId ?? pooled?.authorId ?? input.authorId;
    if (authorId) await recordAuthorEvidence([{ domain, authorId, ...decisionEvidence(input.decision) }]);
  }
}

export async function ingestHidden(tabId: number, raw: unknown[], now = Date.now()): Promise<void> {
  const clean = await logHidden(tabId, raw);
  if (!clean.length) return;
  const firstSightingsToday = await recordHiddenImpact(clean, now);
  if (!firstSightingsToday.length) return;
  await addHiddenToPool(firstSightingsToday);
  const evidence: AuthorEvidence[] = firstSightingsToday
    .filter((e): e is HiddenEntry & { authorId: string } => !!e.authorId && e.verdict.isSlop && e.verdict.reasonCode !== 'user-override')
    .map((e) => ({ domain: e.domain, authorId: e.authorId, slop: clampConfidence(e.verdict.confidence), clean: 0 }));
  await recordAuthorEvidence(evidence, now);
  const layerOne = firstSightingsToday.filter((e) => e.verdict.layer !== 2).length;
  if (layerOne) await recordKeptLocal(layerOne, now);
}

function clampConfidence(c: unknown): number {
  const n = Number(c);
  return Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0;
}

export async function sendTabCommand(tabId: number | undefined, command: unknown): Promise<void> {
  if (tabId === undefined || tabId < 0) return;
  try {
    await chrome.tabs.sendMessage(tabId, command);
  } catch {
    void 0;
  }
}
