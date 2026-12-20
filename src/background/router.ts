import type { ContentItem, EngineId, EngineStatus, QuipSet, Request, ResponseMap, Settings, TabCommand, Verdict } from '../shared/types';
import { CUSTOM_PROMPT_MAX_CHARS } from '../shared/types';
import type { Registry } from '../judges/registry';
import type { JudgeQueue, VerdictStore } from './queue';
import { getSettings, redactForContentScript, sanitizePatchFromContentScript, setSettings } from './settings';
import { addCount, getStats } from './stats';
import { hiddenLog } from './hidden-log';
import { ingestHidden, recordDecision, sendTabCommand } from './decisions';
import { enableTab } from './generic';
import { buildReport, readImpact } from './impact';
import { readSpend, isBudgetExhausted } from './spend';
import { auditSample, findPoolEntry, markPool, readAuditStats, recordAuditTally } from './audit';
import { getAuthorSnapshot } from './authors-store';
import { activeQuips } from './quips';
import { hostFromUrl } from './platform';
import type { DetectReport } from '../judges/detect';
import type { ConnectResult } from './openrouter';
import { LMSTUDIO_ENGINE } from '../judges/lmstudio';


export interface PendingResponseMap {
  'detect-providers': DetectReport;
  'openrouter-connect': ConnectResult;
}

export type RouterRequest = Request;
type RouterResponseMap = ResponseMap & PendingResponseMap;

export const LOG_HIDDEN_MAX_PER_MESSAGE = 500;
export const TEST_PROMPT_SAMPLE_MAX_CHARS = 4000;
export const TEST_PROMPT_TIMEOUT_MS = 25_000;

export interface RouterDeps {
  registry: Registry;
  queue: JudgeQueue;
  cache: () => VerdictStore;
  rulesInfo(): Promise<ResponseMap['get-rules-info']>;
  nanoDownload(): Promise<EngineStatus>;
  quips?(): Promise<QuipSet>;
  onSettingsChanged?(next: Settings, prev: Settings): void | Promise<void>;
  onTabSeen?(tabId: number, host: string | null): void;
  detectProviders?(): Promise<DetectReport>;
  openRouterConnect?(): Promise<ConnectResult>;
  extensionOrigin?: string;
  now?(): number;
  random?(): number;
}

export interface SenderInfo {
  id?: string;
  url?: string;
  tab?: { id?: number };
}

const ENGINE_IDS: EngineId[] = ['layer1', 'nano', 'ollama', 'llamacpp', 'transformers', 'byok', LMSTUDIO_ENGINE];

export function isExtensionPage(sender: SenderInfo, origin?: string): boolean {
  if (!sender.url || !origin) return !sender.tab;
  return sender.url.startsWith(origin);
}

const PRIVILEGED = new Set<RouterRequest['type']>(['enable-tab', 'get-impact', 'audit-sample', 'audit-answer', 'test-prompt', 'detect-providers', 'openrouter-connect']);

export function testItem(sample: string): ContentItem {
  const text = String(sample ?? '').slice(0, TEST_PROMPT_SAMPLE_MAX_CHARS);
  return { hash: `test-prompt-${text.length}`, kind: 'post', domain: 'example.com', text };
}

export function createRouter(deps: RouterDeps) {
  const now = () => (deps.now ? deps.now() : Date.now());

  async function testPrompt(customPrompt: string, sample: string): Promise<ResponseMap['test-prompt']> {
    const settings = await getSettings();
    const prompt = String(customPrompt ?? '').slice(0, CUSTOM_PROMPT_MAX_CHARS);
    if (!String(sample ?? '').trim()) return { verdict: null, engine: 'layer1', error: 'Paste a sample post to test with' };
    const judge = await deps.registry.resolve(settings);
    if (!judge) return { verdict: null, engine: 'layer1', error: 'No AI engine is ready; only the built-in rules are active' };
    if (judge.remote && (await isBudgetExhausted(settings, now()))) {
      return { verdict: null, engine: judge.id, error: "Today's cloud budget is used up" };
    }
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const verdict = await Promise.race<Verdict | null>([
        judge.judge(
          { item: testItem(sample), heuristics: { score: 0, signals: [], decisive: false }, customPrompt: prompt || undefined },
          ctrl.signal,
        ),
        new Promise<null>((_, reject) => {
          timer = setTimeout(() => {
            ctrl.abort();
            reject(new Error('timed out'));
          }, TEST_PROMPT_TIMEOUT_MS);
        }),
      ]);
      if (!verdict) return { verdict: null, engine: judge.id, error: 'The engine did not return a usable answer' };
      return { verdict: { ...verdict, layer: 2, engine: verdict.engine ?? judge.id }, engine: judge.id };
    } catch (e) {
      return { verdict: null, engine: judge.id, error: String((e as Error)?.message ?? e).slice(0, 300) };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function auditAnswer(hash: string, correct: boolean): Promise<void> {
    if (typeof hash !== 'string' || !hash) return;
    const entry = await findPoolEntry(hash);
    if (!entry || entry.audited) return;
    await markPool(hash, { audited: true });
    await recordAuditTally(correct === true);
    const saidSlop = entry.verdict.isSlop;
    const decision = correct === true ? (saidSlop ? 'slop' : 'not-slop') : saidSlop ? 'not-slop' : 'slop';
    await recordDecision(deps.cache(), { hash, decision, domain: entry.domain, authorId: entry.authorId });
  }

  async function handle(msg: RouterRequest, sender: SenderInfo): Promise<RouterResponseMap[RouterRequest['type']] | undefined> {
    const trusted = isExtensionPage(sender, deps.extensionOrigin);
    const senderTab = sender.tab?.id;
    if (!trusted && PRIVILEGED.has(msg.type)) {
      if (msg.type === 'enable-tab') return { ok: false, error: 'not allowed' };
      throw new Error('not allowed');
    }
    if (!trusted && senderTab !== undefined) deps.onTabSeen?.(senderTab, hostFromUrl(sender.url));
    switch (msg.type) {
      case 'judge':
        return { verdicts: await deps.queue.judgeBatch(msg.items, { tabId: trusted ? undefined : senderTab }) };
      case 'cache-get': {
        const hashes = Array.isArray(msg.hashes) ? msg.hashes.slice(0, 500) : [];
        try {
          return { verdicts: await deps.cache().get(hashes) };
        } catch {
          return { verdicts: hashes.map(() => null) };
        }
      }
      case 'feedback':
        await recordDecision(deps.cache(), {
          hash: msg.hash,
          decision: msg.verdict === 'slop' ? 'slop' : 'not-slop',
          tabId: senderTab,
          domain: typeof msg.domain === 'string' ? msg.domain : undefined,
          authorId: typeof msg.authorId === 'string' ? msg.authorId : undefined,
        });
        return { ok: true };
      case 'decide': {
        const tabId = trusted ? msg.tabId ?? senderTab : senderTab;
        const decision = msg.decision === 'slop' ? 'slop' : 'not-slop';
        await recordDecision(deps.cache(), { hash: msg.hash, decision, tabId });
        const command: TabCommand = decision === 'not-slop' ? { type: 'reveal', hash: msg.hash } : { type: 'rehide', hash: msg.hash };
        await sendTabCommand(tabId, command);
        return { ok: true };
      }
      case 'count':
        await addCount(senderTab, msg.n);
        return { ok: true };
      case 'get-settings': {
        const s = await getSettings();
        return trusted ? s : redactForContentScript(s);
      }
      case 'set-settings': {
        const prev = await getSettings();
        const patch = trusted ? msg.patch : sanitizePatchFromContentScript(msg.patch ?? {});
        const next = await setSettings(patch ?? {});
        await deps.onSettingsChanged?.(next, prev);
        return trusted ? next : redactForContentScript(next);
      }
      case 'get-stats':
        return getStats(trusted ? msg.tabId ?? senderTab : senderTab, new Date(now()));
      case 'engine-status':
        return deps.registry.overview();
      case 'engine-test':
        if (!ENGINE_IDS.includes(msg.engine)) return { state: 'error', detail: 'unknown engine' };
        return deps.registry.test(msg.engine);
      case 'engine-models':
        return deps.registry.ollamaModels();
      case 'nano-download':
        deps.registry.invalidate();
        return deps.nanoDownload();
      case 'get-rules-info':
        return deps.rulesInfo();
      case 'enable-tab':
        return enableTab(msg.tabId);
      case 'log-hidden':
        if (senderTab !== undefined && Array.isArray(msg.entries)) await ingestHidden(senderTab, msg.entries.slice(0, LOG_HIDDEN_MAX_PER_MESSAGE), now());
        return { ok: true };
      case 'hidden-log': {
        const tabId = trusted ? msg.tabId ?? senderTab : senderTab;
        return { entries: tabId === undefined ? [] : await hiddenLog(tabId) };
      }
      case 'get-quips':
        return deps.quips ? deps.quips() : activeQuips();
      case 'get-impact': {
        const t = now();
        const [store, spend, audit] = await Promise.all([readImpact(t), readSpend(t), readAuditStats()]);
        return buildReport(store, { spend, audit }, t);
      }
      case 'audit-sample':
        return { items: await auditSample(msg.n, deps.random) };
      case 'audit-answer':
        await auditAnswer(msg.hash, msg.correct);
        return { ok: true };
      case 'test-prompt':
        return testPrompt(msg.customPrompt, msg.sample);
      case 'get-author-snapshot':
        return getAuthorSnapshot();
      case 'detect-providers':
        if (!deps.detectProviders) throw new Error('not available');
        return deps.detectProviders();
      case 'openrouter-connect':
        if (!deps.openRouterConnect) return { ok: false, error: 'not available' };
        return deps.openRouterConnect();
      default:
        return undefined;
    }
  }

  function listener(msg: unknown, sender: chrome.runtime.MessageSender, sendResponse: (r: unknown) => void): boolean {
    if (!msg || typeof msg !== 'object') return false;
    if ('target' in msg && (msg as { target?: unknown }).target === 'offscreen') return false;
    if (typeof (msg as { type?: unknown }).type !== 'string') return false;
    if (sender.id && typeof chrome !== 'undefined' && chrome.runtime?.id && sender.id !== chrome.runtime.id) return false;
    handle(msg as RouterRequest, sender).then(
      (r) => sendResponse(r),
      (e: unknown) => sendResponse({ error: String((e as Error)?.message ?? e) }),
    );
    return true;
  }

  return { handle, listener };
}
