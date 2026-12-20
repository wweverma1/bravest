import type { OffscreenReply, OffscreenRequest, OffscreenTransport } from '../judges/offscreen-protocol';

export const OFFSCREEN_PATH = 'offscreen.html';

let creating: Promise<void> | null = null;

async function hasOffscreenDocument(): Promise<boolean> {
  const url = chrome.runtime.getURL(OFFSCREEN_PATH);
  const runtime = chrome.runtime as typeof chrome.runtime & {
    getContexts?: (filter: { contextTypes: string[]; documentUrls: string[] }) => Promise<unknown[]>;
  };
  if (typeof runtime.getContexts === 'function') {
    const contexts = await runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT'], documentUrls: [url] });
    return contexts.length > 0;
  }
  const sw = globalThis as unknown as { clients?: { matchAll(): Promise<{ url: string }[]> } };
  const all = (await sw.clients?.matchAll()) ?? [];
  return all.some((c) => c.url === url);
}

export async function ensureOffscreenDocument(): Promise<void> {
  if (await hasOffscreenDocument()) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      reasons: ['WORKERS' as chrome.offscreen.Reason],
      justification: 'Runs on-device AI models (Chrome Built-in AI, ONNX) to classify page content locally.',
    })
    .catch((e: unknown) => {
      if (!/single offscreen|already/i.test(String((e as Error)?.message ?? e))) throw e;
    })
    .finally(() => {
      creating = null;
    });
  await creating;
}

export async function closeOffscreenDocument(): Promise<void> {
  try {
    if (await hasOffscreenDocument()) await chrome.offscreen.closeDocument();
  } catch {
    void 0;
  }
}

export function offscreenSupported(): boolean {
  if (typeof __TARGET__ !== 'undefined' && __TARGET__ === 'firefox') return false;
  const c = (globalThis as { chrome?: typeof chrome }).chrome;
  return !!c?.offscreen?.createDocument;
}

export function createOffscreenTransport(): OffscreenTransport | null {
  if (!offscreenSupported()) return null;
  const transport = async (req: OffscreenRequest) => {
    await ensureOffscreenDocument();
    const reply = (await chrome.runtime.sendMessage(req)) as OffscreenReply | undefined;
    if (!reply) throw new Error('offscreen document did not reply');
    if (!reply.ok) throw new Error(reply.error);
    return reply.result;
  };
  return transport as OffscreenTransport;
}
