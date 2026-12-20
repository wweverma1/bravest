import type { Request, ResponseMap } from './types';

/** Typed wrapper over runtime.sendMessage. Background replies with the matching ResponseMap shape. */
export async function send<T extends Request['type']>(
  req: Extract<Request, { type: T }>,
): Promise<ResponseMap[T]> {
  return chrome.runtime.sendMessage(req) as Promise<ResponseMap[T]>;
}
