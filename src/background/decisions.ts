import type { Verdict } from '../shared/types';
import type { VerdictStore } from './queue';
import { setDecision } from './hidden-log';
import { recordSignalDecision, type Decision } from './learning';

export function overrideVerdict(decision: Decision): Verdict {
  return decision === 'not-slop'
    ? { isSlop: false, confidence: 1, reasonCode: 'user-override', shortLabel: 'You marked: not slop', layer: 1 }
    : { isSlop: true, confidence: 1, reasonCode: 'user-override', shortLabel: 'You marked: slop', layer: 1 };
}

export interface DecisionInput {
  hash: string;
  decision: Decision;
  tabId?: number;
}

export async function recordDecision(cache: VerdictStore, input: DecisionInput): Promise<void> {
  if (typeof input.hash !== 'string' || !input.hash || input.hash.length > 128) return;
  try {
    await cache.put([{ hash: input.hash, verdict: overrideVerdict(input.decision) }]);
  } catch {
    void 0;
  }
  const { entry, previous } = await setDecision(input.tabId, input.hash, input.decision);
  const signals = entry?.signals ?? [];
  if (signals.length) await recordSignalDecision(signals, input.decision, previous);
}

export async function sendTabCommand(tabId: number | undefined, command: unknown): Promise<void> {
  if (tabId === undefined || tabId < 0) return;
  try {
    await chrome.tabs.sendMessage(tabId, command);
  } catch {
    void 0;
  }
}
