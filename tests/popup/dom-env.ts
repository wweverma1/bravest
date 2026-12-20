import popupHtml from '../../src/popup/popup.html?raw';
import { JSDOM } from 'jsdom';

const GLOBALS = [
  'window', 'document', 'navigator', 'location', 'localStorage', 'sessionStorage', 'Event', 'KeyboardEvent',
  'MouseEvent', 'HTMLElement', 'HTMLInputElement', 'Node', 'requestAnimationFrame', 'cancelAnimationFrame', 'CSS',
] as const;

export const POPUP_HTML = popupHtml;

export function installDom(url = 'http://localhost/popup.html'): JSDOM {
  const dom = new JSDOM(POPUP_HTML, { url, pretendToBeVisual: true });
  const w = dom.window as unknown as Record<string, unknown>;
  w.matchMedia = (q: string) => ({ matches: q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} });
  w.open = () => null;
  for (const k of GLOBALS) {
    Object.defineProperty(globalThis, k, { value: w[k], configurable: true, writable: true });
  }
  Object.defineProperty(globalThis, 'matchMedia', { value: w.matchMedia, configurable: true, writable: true });
  return dom;
}

export const flush = async (n = 6): Promise<void> => {
  for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0));
};
