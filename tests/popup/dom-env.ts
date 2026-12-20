import popupHtml from '../../src/popup/popup.html?raw';
import dashboardHtml from '../../src/dashboard/dashboard.html?raw';
import { JSDOM } from 'jsdom';

const GLOBALS = [
  'window', 'document', 'navigator', 'location', 'localStorage', 'sessionStorage', 'Event', 'KeyboardEvent',
  'MouseEvent', 'HTMLElement', 'HTMLInputElement', 'Node', 'requestAnimationFrame', 'cancelAnimationFrame', 'CSS',
] as const;

export const POPUP_HTML = popupHtml;
export const DASHBOARD_HTML = dashboardHtml;

export function installDom(url = 'http://localhost/popup.html', html = POPUP_HTML): JSDOM {
  const dom = new JSDOM(html, { url, pretendToBeVisual: true });
  const w = dom.window as unknown as Record<string, unknown>;
  w.matchMedia = (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} });
  w.open = () => null;
  w.close = () => undefined;
  for (const k of GLOBALS) {
    Object.defineProperty(globalThis, k, { value: w[k], configurable: true, writable: true });
  }
  Object.defineProperty(globalThis, 'matchMedia', { value: w.matchMedia, configurable: true, writable: true });
  return dom;
}

export const flush = async (n = 6): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
