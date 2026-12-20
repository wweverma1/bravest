import { h } from '../popup/dom';

export function illusSrc(name: string): string {
  const dark = document.documentElement.dataset.theme === 'spartan';
  return `assets/illustrations/${name}${dark ? '-spartan' : ''}.svg`;
}

export function illus(name: string, size: number, alt = '', fallback?: () => Node): HTMLImageElement {
  const img = h('img', { src: illusSrc(name), 'data-illus': name, width: String(size), height: String(size), alt, decoding: 'async', class: 'illus' });
  if (fallback) img.addEventListener('error', () => { if (img.isConnected) img.replaceWith(fallback()); }, { once: true });
  return img;
}

export function syncIllus(): void {
  for (const img of document.querySelectorAll<HTMLImageElement>('img[data-illus]')) {
    const want = illusSrc(img.dataset.illus!);
    if (!img.getAttribute('src')?.endsWith(want)) img.src = want;
  }
}
