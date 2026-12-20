import { NanoEngine } from '../judges/chrome-nano';
import { TransformersEngine } from '../judges/transformers';
import { isOffscreenRequest, type OffscreenReply, type OffscreenRequest } from '../judges/offscreen-protocol';

const nano = new NanoEngine();
const transformers = new TransformersEngine();

export async function handleOffscreen(req: OffscreenRequest): Promise<unknown> {
  switch (req.op) {
    case 'ping':
      return { ok: true };
    case 'nano-status':
      return nano.status();
    case 'nano-download':
      return nano.download();
    case 'nano-judge':
      return nano.judge(req.input, req.timeoutMs);
    case 'tf-status':
      return transformers.status(!!req.load);
    case 'tf-judge':
      return transformers.judge(req.input, req.timeoutMs);
    default:
      throw new Error('unknown op');
  }
}

chrome.runtime.onMessage.addListener((msg: unknown, sender, sendResponse: (r: OffscreenReply) => void) => {
  if (!isOffscreenRequest(msg) || sender.id !== chrome.runtime.id) return false;
  handleOffscreen(msg).then(
    (result) => sendResponse({ ok: true, result }),
    (e: unknown) => sendResponse({ ok: false, error: String((e as Error)?.message ?? e) }),
  );
  return true;
});
