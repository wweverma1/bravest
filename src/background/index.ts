import type { EngineStatus, Settings, SlopJudge } from '../shared/types';
import { VerdictCache } from '../filters/cache';
import { loadBundledRules, validateRules } from '../filters/rules';
import { createRegistry, type Registry } from '../judges/registry';
import { createOffscreenTransport } from './offscreen-client';
import { getSettings, initSettings, setSettings } from './settings';
import { JudgeQueue, type VerdictStore } from './queue';
import { fetchThumbnails } from './images';
import { createRouter } from './router';
import { clearTabCount } from './stats';
import { clearTabLog } from './hidden-log';
import {
  activeRules,
  checkIfStale,
  checkRules,
  configureRuleSync,
  isRuleAlarm,
  RULE_RETRY_ALARM,
  RULE_SYNC_ALARM,
  rulesInfo,
  type RuleDeps,
} from './rule-sync';
import { checkQuips, checkQuipsIfStale, QUIP_RETRY_ALARM } from './quips';
import { syncGenericContentScript } from './generic';
import { createContextMenus, menuPatch } from './menus';
import { createFingerprintedStore } from './fingerprint';
import { isBudgetExhausted, markBudgetHit, recordKeptLocal, recordUsage } from './spend';
import { createIconController } from './icon';
import { readKey, writeKey } from './storage';
import { detectProviders } from '../judges/detect';
import { connectOpenRouter } from './openrouter';

export const TAB_HOSTS_KEY = 'tabHosts';

export const ONBOARDING_PATH = 'onboarding.html';

const ruleDeps: RuleDeps = { validateRules, loadBundledRules };

let rulesVersionMemo: { at: number; version: string } | null = null;
async function currentRulesVersion(): Promise<string> {
  if (rulesVersionMemo && Date.now() - rulesVersionMemo.at < 60_000) return rulesVersionMemo.version;
  const version = (await activeRules(ruleDeps)).rules.version;
  rulesVersionMemo = { at: Date.now(), version };
  return version;
}

let rawCacheInstance: VerdictCache | null = null;
const rawCache = () => (rawCacheInstance ??= new VerdictCache());
const fingerprinted: VerdictStore = createFingerprintedStore(rawCache, async () => ({
  settings: await getSettings(),
  rulesVersion: await currentRulesVersion(),
}));
const cache = () => fingerprinted;

const offscreen = createOffscreenTransport();

const icons = createIconController({
  getSettings,
  setIcon: async (details) => {
    await chrome.action?.setIcon?.(details as chrome.action.TabIconDetails);
  },
  loadHosts: () => readKey<Record<string, string>>('session', TAB_HOSTS_KEY, {}),
  saveHosts: (hosts) => writeKey('session', TAB_HOSTS_KEY, hosts),
});

let registryInstance: Registry | null = null;
const registry = () =>
  (registryInstance ??= createRegistry({
    getSettings,
    offscreen,
    hasOrigin: (pattern) => chrome.permissions.contains({ origins: [pattern] }),
    onUsage: (usage, settings) => {
      void recordUsage(usage, settings).catch(() => undefined);
    },
  }));

async function allowJudge(judge: SlopJudge, settings: Settings): Promise<boolean> {
  if (!judge.remote) return true;
  if (!(await isBudgetExhausted(settings))) return true;
  await markBudgetHit().catch(() => undefined);
  return false;
}

let queueInstance: JudgeQueue | null = null;
const queue = () =>
  (queueInstance ??= new JudgeQueue({
    getSettings,
    cache,
    resolveJudge: (s) => registry().resolve(s),
    fetchImages: (urls) => fetchThumbnails(urls),
    allowJudge,
    onKeptLocal: (n) => void recordKeptLocal(n).catch(() => undefined),
    onActivity: (tabId, state) => icons.activity(tabId, state),
  }));

async function nanoDownload(): Promise<EngineStatus> {
  if (!offscreen) return { state: 'unavailable', detail: 'Chrome Built-in AI is only available in desktop Chrome' };
  try {
    return await offscreen({ target: 'offscreen', op: 'nano-download' });
  } catch (e) {
    return { state: 'error', detail: String((e as Error)?.message ?? e) };
  }
}

async function syncAll(isRetry = false): Promise<void> {
  await Promise.allSettled([checkRules(ruleDeps, { isRetry }), checkQuips({}, { isRetry })]);
  rulesVersionMemo = null;
}

async function onSettingsChanged(next: Settings, prev: Settings): Promise<void> {
  registry().invalidate();
  if (next.ruleSync !== prev.ruleSync) {
    await configureRuleSync(next.ruleSync).catch(() => undefined);
    rulesVersionMemo = null;
    if (next.ruleSync) void syncAll().catch(() => undefined);
  }
  if (next.enabled !== prev.enabled || next.pausedDomains.join('\n') !== prev.pausedDomains.join('\n')) {
    void icons.refreshAll().catch(() => undefined);
  }
}

const router = createRouter({
  get registry() {
    return registry();
  },
  get queue() {
    return queue();
  },
  cache,
  rulesInfo: () => rulesInfo(ruleDeps),
  nanoDownload,
  onSettingsChanged,
  onTabSeen: (tabId, host) => {
    icons.setHost(tabId, host);
  },
  detectProviders: async () => {
    const s = await getSettings();
    const nano = registry().judgeFor('nano', s);
    return detectProviders({
      fetchImpl: (input, init) => fetch(input, init),
      nanoStatus: nano ? () => nano.status() : undefined,
      ollamaBaseUrl: s.ollama.baseUrl,
      llamacppBaseUrl: s.llamacpp.baseUrl,
    });
  },
  openRouterConnect: () =>
    connectOpenRouter({
      getSettings,
      setSettings: async (patch) => {
        const prev = await getSettings();
        const next = await setSettings(patch);
        await onSettingsChanged(next, prev);
        return next;
      },
    }),
  extensionOrigin: chrome.runtime.getURL(''),
});

async function startup(): Promise<Settings> {
  const s = await initSettings();
  await Promise.allSettled([configureRuleSync(s.ruleSync), syncGenericContentScript()]);
  void icons.refreshAll().catch(() => undefined);
  if (s.ruleSync) await syncAll().catch(() => undefined);
  return s;
}

function lazySync(): void {
  void getSettings()
    .then((s) => Promise.allSettled([checkIfStale(ruleDeps, s.ruleSync), checkQuipsIfStale({}, s.ruleSync)]))
    .catch(() => undefined);
}

async function openOnboarding(): Promise<void> {
  const s = await getSettings();
  if (s.onboardingDone) return;
  await chrome.tabs?.create?.({ url: chrome.runtime.getURL(ONBOARDING_PATH) });
}

chrome.runtime.onMessage.addListener((msg: unknown, sender, sendResponse) => {
  const handled = router.listener(msg, sender, sendResponse);
  if (handled) lazySync();
  return handled;
});

chrome.runtime.onInstalled.addListener((details?: { reason?: string }) => {
  createContextMenus();
  void startup()
    .then(async () => {
      if (details?.reason === 'install') await openOnboarding().catch(() => undefined);
      await registry().overview().catch(() => undefined);
    })
    .catch(() => undefined);
});

chrome.runtime.onStartup.addListener(() => {
  void startup();
});

chrome.alarms?.onAlarm.addListener((alarm) => {
  if (!isRuleAlarm(alarm.name)) return;
  void getSettings().then(async (s) => {
    if (!s.ruleSync) return;
    if (alarm.name === RULE_SYNC_ALARM) await syncAll();
    else if (alarm.name === RULE_RETRY_ALARM) await checkRules(ruleDeps, { isRetry: true });
    else if (alarm.name === QUIP_RETRY_ALARM) await checkQuips({}, { isRetry: true });
    rulesVersionMemo = null;
  });
});

function onPermissionsChanged(): void {
  void syncGenericContentScript().catch(() => undefined);
  registry().invalidate();
}

chrome.permissions?.onAdded?.addListener(onPermissionsChanged);
chrome.permissions?.onRemoved?.addListener(onPermissionsChanged);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) registry().invalidate();
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    icons.forget(tabId);
    void clearTabCount(tabId);
    void clearTabLog(tabId);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  icons.forget(tabId);
  void clearTabCount(tabId, false);
  void clearTabLog(tabId);
});

chrome.contextMenus?.onClicked.addListener((info, tab) => {
  const url = info.menuItemId === 'bravest-mark-domain' && info.linkUrl ? info.linkUrl : info.pageUrl ?? tab?.url;
  void getSettings().then(async (s) => {
    const patch = menuPatch(info.menuItemId, url, s);
    if (!patch) return;
    const next = await setSettings(patch);
    await onSettingsChanged(next, s);
  });
});
