import type { EngineId, EngineStatus, Request, ResponseMap, Settings, TabCommand } from '../shared/types';
import type { Registry } from '../judges/registry';
import type { JudgeQueue, VerdictStore } from './queue';
import { getSettings, redactForContentScript, sanitizePatchFromContentScript, setSettings } from './settings';
import { addCount, getStats } from './stats';
import { hiddenLog, logHidden } from './hidden-log';
import { recordDecision, sendTabCommand } from './decisions';
import { enableTab } from './generic';

export type ExtraRequest = { type: 'engine-models' } | { type: 'nano-download' };

export interface ExtraResponseMap {
  'engine-models': string[];
  'nano-download': EngineStatus;
}

export type AnyRequest = Request | ExtraRequest;
type AnyResponseMap = ResponseMap & ExtraResponseMap;

export interface RouterDeps {
  registry: Registry;
  queue: JudgeQueue;
  cache: () => VerdictStore;
  rulesInfo(): Promise<ResponseMap['get-rules-info']>;
  nanoDownload(): Promise<EngineStatus>;
  onSettingsChanged?(next: Settings, prev: Settings): void | Promise<void>;
  extensionOrigin?: string;
}

export interface SenderInfo {
  id?: string;
  url?: string;
  tab?: { id?: number };
}

const ENGINE_IDS: EngineId[] = ['layer1', 'nano', 'ollama', 'llamacpp', 'transformers', 'byok'];

export function isExtensionPage(sender: SenderInfo, origin?: string): boolean {
  if (!sender.url || !origin) return !sender.tab;
  return sender.url.startsWith(origin);
}

export function createRouter(deps: RouterDeps) {
  async function handle(msg: AnyRequest, sender: SenderInfo): Promise<AnyResponseMap[AnyRequest['type']] | undefined> {
    const trusted = isExtensionPage(sender, deps.extensionOrigin);
    const senderTab = sender.tab?.id;
    switch (msg.type) {
      case 'judge':
        return { verdicts: await deps.queue.judgeBatch(msg.items) };
      case 'cache-get': {
        const hashes = Array.isArray(msg.hashes) ? msg.hashes.slice(0, 500) : [];
        try {
          return { verdicts: await deps.cache().get(hashes) };
        } catch {
          return { verdicts: hashes.map(() => null) };
        }
      }
      case 'feedback':
        await recordDecision(deps.cache(), { hash: msg.hash, decision: msg.verdict === 'slop' ? 'slop' : 'not-slop', tabId: senderTab });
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
        return getStats(trusted ? msg.tabId ?? senderTab : senderTab);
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
        if (!trusted) return { ok: false, error: 'not allowed' };
        return enableTab(msg.tabId);
      case 'log-hidden':
        if (senderTab !== undefined && Array.isArray(msg.entries)) await logHidden(senderTab, msg.entries.slice(0, 100));
        return { ok: true };
      case 'hidden-log': {
        const tabId = trusted ? msg.tabId ?? senderTab : senderTab;
        return { entries: tabId === undefined ? [] : await hiddenLog(tabId) };
      }
      default:
        return undefined;
    }
  }

  function listener(msg: unknown, sender: chrome.runtime.MessageSender, sendResponse: (r: unknown) => void): boolean {
    if (!msg || typeof msg !== 'object') return false;
    if ('target' in msg && (msg as { target?: unknown }).target === 'offscreen') return false;
    if (typeof (msg as { type?: unknown }).type !== 'string') return false;
    if (sender.id && typeof chrome !== 'undefined' && chrome.runtime?.id && sender.id !== chrome.runtime.id) return false;
    handle(msg as AnyRequest, sender).then(
      (r) => sendResponse(r),
      (e: unknown) => sendResponse({ error: String((e as Error)?.message ?? e) }),
    );
    return true;
  }

  return { handle, listener };
}
