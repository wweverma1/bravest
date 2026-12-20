export const HELMET_PATH = 'M64 12C39 12 20 31 20 58v48c0 4 3 7 7 7h19l3.6-26h28.8l3.6 26h19c4 0 7-3 7-7V58c0-27-19-46-44-46z';
export const VISOR_PATH = 'M31 53h66a7.5 7.5 0 0 1 0 15H74l-1.9 12h-16.2L54 68H31a7.5 7.5 0 0 1 0-15z';

export const CLOAK = { tile: '#B3202B', helmet: '#0E0B0A', visor: '#F3E9D8', pausedTile: '#6A645B' };

let seq = 0;

export interface HelmetOpts { size: number; scan?: 'once' | 'loop' | false; paused?: boolean; title?: string }

export function helmet(opts: HelmetOpts): SVGSVGElement {
  const id = `bh${++seq}`;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 128 128');
  svg.setAttribute('width', String(opts.size));
  svg.setAttribute('height', String(opts.size));
  svg.setAttribute('focusable', 'false');
  if (opts.title) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', opts.title); } else svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'helmet');
  svg.innerHTML =
    `<defs><clipPath id="${id}c"><path d="${VISOR_PATH}"/></clipPath>` +
    `<linearGradient id="${id}g" x1="0" x2="1" y1="0" y2="0">` +
    `<stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/>` +
    `<stop offset=".4" stop-color="#FFFFFF" stop-opacity="1"/>` +
    `<stop offset=".55" stop-color="#E9B86A" stop-opacity="1"/>` +
    `<stop offset=".7" stop-color="#FFF6E6" stop-opacity=".9"/>` +
    `<stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient></defs>` +
    `<rect class="helmet-tile" width="128" height="128" rx="30" fill="${opts.paused ? CLOAK.pausedTile : CLOAK.tile}"/>` +
    `<path class="helmet-shape" fill="${CLOAK.helmet}" d="${HELMET_PATH}"/>` +
    `<path class="helmet-visor" fill="${CLOAK.visor}" fill-opacity="${opts.paused ? '.55' : '1'}" d="${VISOR_PATH}"/>` +
    `<g clip-path="url(#${id}c)"><g transform="skewX(-18)"><rect class="helmet-sheen" x="-40" y="48" width="30" height="40" fill="url(#${id}g)"/></g></g>`;
  setScan(svg, opts.scan ?? false);
  return svg;
}

export function setScan(svg: Element | null, scan: 'once' | 'loop' | false): void {
  if (!svg) return;
  svg.classList.remove('scan-once', 'scan-loop');
  if (!scan) return;
  void (svg as SVGElement).getBoundingClientRect?.();
  svg.classList.add(scan === 'loop' ? 'scan-loop' : 'scan-once');
}

export function setPaused(svg: Element | null, paused: boolean): void {
  if (!svg) return;
  svg.querySelector('.helmet-tile')?.setAttribute('fill', paused ? CLOAK.pausedTile : CLOAK.tile);
  svg.querySelector('.helmet-visor')?.setAttribute('fill-opacity', paused ? '.55' : '1');
}
