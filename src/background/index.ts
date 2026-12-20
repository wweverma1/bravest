import type { EngineStatus, Settings } from '../shared/types';
import { VerdictCache } from '../filters/cache';
import { loadBundledRules, validateRules } from '../filters/rules';
import { createRegistry, type Registry } from '../judges/registry';
import { createOffscreenTransport } from './offscreen-client';
import { getSettings, initSettings, setSettings } from './settings';
import { JudgeQueue } from './queue';
import { fetchThumbnails } from './images';
import { createRouter } from './router';
import { clearTabCount } from './stats';
import { clearTabLog } from './hidden-log';
import { checkIfStale, checkRules, configureRuleSync, isRuleAlarm, RULE_RETRY_ALARM, rulesInfo, type RuleDeps } from './rule-sync';
import { syncGenericContentScript } from './generic';
import { createContextMenus, menuPatch } from './menus';

const ruleDeps: RuleDeps = { validateRules, loadBundledRules };

let cacheInstance: VerdictCache | null = null;
const cache = () => (cacheInstance ??= new VerdictCache());

const offscreen = createOffscreenTransport();

let registryInstance: Registry | null = null;
const registry = () =>
  (registryInstance ??= createRegistry({
    getSettings,
    offscreen,
    hasOrigin: (pattern) => chrome.permissions.contains({ origins: [pattern] }),
  }));

let queueInstance: JudgeQueue | null = null;
const queue = () =>
  (queueInstance ??= new JudgeQueue({
    getSettings,
    cache,
    resolveJudge: (s) => registry().resolve(s),
    fetchImages: (urls) => fetchThumbnails(urls),
  }));

async function nanoDownload(): Promise<EngineStatus> {
  if (!offscreen) return { state: 'unavailable', detail: 'Chrome Built-in AI is only available in desktop Chrome' };
  try {
    return await offscreen({ target: 'offscreen', op: 'nano-download' });
  } catch (e) {
    return { state: 'error', detail: String((e as Error)?.message ?? e) };
  }
}

async function onSettingsChanged(next: Settings, prev: Settings): Promise<void> {
  registry().invalidate();
  if (next.ruleSync !== prev.ruleSync) {
    await configureRuleSync(next.ruleSync).catch(() => undefined);
    if (next.ruleSync) void checkRules(ruleDeps).catch(() => undefined);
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
  extensionOrigin: chrome.runtime.getURL(''),
});

async function startup(): Promise<void> {
  const s = await initSettings();
  await Promise.allSettled([configureRuleSync(s.ruleSync), syncGenericContentScript()]);
  if (s.ruleSync) await checkRules(ruleDeps).catch(() => undefined);
}

function lazyRuleCheck(): void {
  void getSettings()
    .then((s) => checkIfStale(ruleDeps, s.ruleSync))
    .catch(() => undefined);
}

chrome.runtime.onMessage.addListener((msg: unknown, sender, sendResponse) => {
  const handled = router.listener(msg, sender, sendResponse);
  if (handled) lazyRuleCheck();
  return handled;
});

chrome.runtime.onInstalled.addListener(() => {
  createContextMenus();
  void startup().then(() => registry().overview().catch(() => undefined));
});

chrome.runtime.onStartup.addListener(() => {
  void startup();
});

chrome.alarms?.onAlarm.addListener((alarm) => {
  if (!isRuleAlarm(alarm.name)) return;
  void getSettings().then((s) => (s.ruleSync ? checkRules(ruleDeps, { isRetry: alarm.name === RULE_RETRY_ALARM }) : undefined));
});

chrome.permissions?.onAdded?.addListener(() => {
  void syncGenericContentScript().catch(() => undefined);
  registry().invalidate();
});

chrome.permissions?.onRemoved?.addListener(() => {
  void syncGenericContentScript().catch(() => undefined);
  registry().invalidate();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.settings) registry().invalidate();
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading') {
    void clearTabCount(tabId);
    void clearTabLog(tabId);
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void clearTabCount(tabId, false);
  void clearTabLog(tabId);
});

chrome.contextMenus?.onClicked.addListener((info, tab) => {
  const url = info.menuItemId === 'bravest-mark-domain' && info.linkUrl ? info.linkUrl : info.pageUrl ?? tab?.url;
  void getSettings().then(async (s) => {
    const patch = menuPatch(info.menuItemId, url, s);
    if (patch) await setSettings(patch);
  });
});

