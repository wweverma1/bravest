import type { Settings, TabCommand } from '../shared/types';
import { send } from '../shared/messaging';
import { pickAdapter } from '../adapters/index';
import { hashItem } from '../filters/hash';
import { scoreItem, toVerdict } from '../filters/layer1';
import { loadBundledRules } from '../filters/rules';
import { SessionTemplateIndex } from '../filters/session';
import { Runtime, isInvalidationError, withDefaults } from './runtime';

const FLAG = '__bravestContentLoaded';
const TAB_COMMANDS = new Set(['reveal', 'rehide', 'open-review', 'page-stats']);

function contextValid(): boolean {
  try {
    return !!chrome.runtime?.id;
  } catch {
    return false;
  }
}

async function fetchSettings(): Promise<Settings> {
  try {
    return withDefaults(await send({ type: 'get-settings' }));
  } catch (e) {
    if (isInvalidationError(e)) throw e;
    return withDefaults(undefined);
  }
}

export async function main(): Promise<Runtime | null> {
  const w = window as unknown as Record<string, unknown>;
  if (w[FLAG]) return null;
  w[FLAG] = true;
  if (!contextValid()) return null;

  let settings: Settings;
  try {
    settings = await fetchSettings();
  } catch {
    return null;
  }

  const runtime = new Runtime(
    {
      adapter: pickAdapter(location),
      rawSend: send,
      hashItem,
      scoreItem,
      toVerdict,
      rules: loadBundledRules(),
      makeSession: () => new SessionTemplateIndex(),
      isContextValid: contextValid,
    },
    settings,
  );

  const onStorage = (changes: Record<string, chrome.storage.StorageChange>) => {
    if (!('settings' in changes)) return;
    if (!contextValid()) {
      runtime.shutdown();
      return;
    }
    void fetchSettings()
      .then((s) => runtime.applySettings(s))
      .catch(() => runtime.shutdown());
  };
  const onMessage = (msg: unknown, _sender: chrome.runtime.MessageSender, sendResponse: (r: unknown) => void) => {
    const cmd = msg as TabCommand;
    if (!cmd || typeof cmd !== 'object' || !TAB_COMMANDS.has((cmd as { type?: string }).type ?? '')) return false;
    if (cmd.type === 'page-stats') sendResponse(runtime.pageStats());
    else sendResponse({ ok: runtime.handleCommand(cmd) });
    return false;
  };

  try {
    chrome.storage.onChanged.addListener(onStorage);
    chrome.runtime.onMessage.addListener(onMessage);
  } catch {
    return null;
  }
  runtime.onShutdown(() => {
    try {
      chrome.storage.onChanged.removeListener(onStorage);
      chrome.runtime.onMessage.removeListener(onMessage);
    } catch {
      return;
    }
  });
  runtime.start();
  return runtime;
}

void main();
