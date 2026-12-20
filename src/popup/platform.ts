import type { Request, ResponseMap, TabCommand } from '../shared/types';
import { demoBackend, demoTab, DEMO_MATCHES } from './demo';

export const isDemo = (): boolean =>
  typeof chrome === 'undefined' || !chrome.runtime?.id;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}

export async function callRaw<R = unknown>(msg: { type: string; [k: string]: unknown }, ms = 5000): Promise<R | null> {
  try {
    const p = isDemo() ? demoBackend(msg) : chrome.runtime.sendMessage(msg);
    const res = await withTimeout(Promise.resolve(p), ms);
    return (res ?? null) as R | null;
  } catch {
    return null;
  }
}

export function call<T extends Request['type']>(req: Extract<Request, { type: T }>, ms?: number): Promise<ResponseMap[T] | null> {
  return callRaw<ResponseMap[T]>(req as unknown as { type: string }, ms);
}

export async function tabSend(tabId: number | undefined, cmd: TabCommand): Promise<boolean> {
  if (isDemo()) return true;
  if (tabId == null) return false;
  try { await withTimeout(Promise.resolve(chrome.tabs.sendMessage(tabId, cmd)), 3000); return true; } catch { return false; }
}

export async function tabAsk<R>(tabId: number | undefined, cmd: TabCommand, ms = 1500): Promise<R | null> {
  if (tabId == null) return null;
  if (isDemo()) return (cmd.type === 'page-stats' ? { checked: 48, asked: 6, hidden: 3, last: { text: 'Just some background info first: my husband and I', ms: 1400, slop: false } } : null) as R | null;
  try {
    const r = await withTimeout(Promise.resolve(chrome.tabs.sendMessage(tabId, cmd)), ms);
    return (r ?? null) as R | null;
  } catch {
    return null;
  }
}

export interface TabInfo { id?: number; url?: string; title?: string }

export async function activeTab(): Promise<TabInfo | null> {
  if (isDemo()) return demoTab();
  try {
    const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
    return t ? { id: t.id, url: t.url ?? t.pendingUrl, title: t.title } : null;
  } catch { return null; }
}

export function openUrl(url: string): void {
  if (isDemo()) { window.open(url, '_blank', 'noopener'); return; }
  try { void chrome.tabs.create({ url }); } catch { window.open(url, '_blank', 'noopener'); }
}

export function extensionUrl(path: string): string {
  if (isDemo()) return path;
  try { return chrome.runtime.getURL(path); } catch { return path; }
}

export function openDashboard(hash = ''): void {
  openUrl(extensionUrl('dashboard.html') + (hash ? `#${hash}` : ''));
}

export function requestOrigins(origins: string[]): Promise<boolean> {
  if (isDemo()) return Promise.resolve(true);
  try { return Promise.resolve(chrome.permissions.request({ origins })).catch(() => false); } catch { return Promise.resolve(false); }
}

export async function hasOrigins(origins: string[]): Promise<boolean> {
  if (isDemo()) return false;
  try { return await chrome.permissions.contains({ origins }); } catch { return false; }
}

export function manifestInfo(): { version: string; matches: string[] } {
  const fallback = typeof __VERSION__ !== 'undefined' ? __VERSION__ : '0.0.0';
  if (isDemo()) return { version: fallback, matches: DEMO_MATCHES };
  try {
    const m = chrome.runtime.getManifest();
    return { version: m.version || fallback, matches: (m.content_scripts ?? []).flatMap((c) => c.matches ?? []) };
  } catch { return { version: fallback, matches: [] }; }
}

export function onStorageChange(cb: () => void): void {
  if (isDemo()) return;
  try { chrome.storage.onChanged.addListener(() => cb()); } catch { return; }
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { void 0; }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.append(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  } catch { return false; }
}
