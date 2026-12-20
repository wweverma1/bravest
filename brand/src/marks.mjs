export const HELMET = 'M64 12C39 12 20 31 20 58v48c0 4 3 7 7 7h19l3.6-26h28.8l3.6 26h19c4 0 7-3 7-7V58c0-27-19-46-44-46z';
export const VISOR = 'M31 53h66a7.5 7.5 0 0 1 0 15H74l-1.9 12h-16.2L54 68H31a7.5 7.5 0 0 1 0-15z';
export const CUT = HELMET + VISOR;

export const C = {
  crimson: '#B3202B', crimsonHi: '#C42531', crimsonLo: '#9E1C26', ink: '#0E0B0A', bone: '#F3E9D8',
  pausedTile: '#5C6270', pausedVisor: '#9AA0AC'
};

export const themes = {
  vellum: {
    name: 'Vellum', bg: '#F6F3EE', surface: '#FFFFFF', line: '#E3DDD3', text: '#14110F', muted: '#6A645B',
    crimson: '#B3202B', crimson2: '#C42531', bronze: '#A8823F', slop: '#D9D3C9', slop2: '#E8E3DA',
    shadow: 'rgba(60,40,20,.06)', shadow2: 'rgba(60,40,20,.10)', highlight: 'rgba(255,255,255,.9)', halo: 'rgba(196,37,49,.16)', sheen: 'rgba(168,130,63,.10)'
  },
  spartan: {
    name: 'Spartan', bg: '#120E0C', surface: '#18130F', line: '#2C231D', text: '#F3E9D8', muted: '#A8998A',
    crimson: '#E0303A', crimson2: '#FF6A52', bronze: '#C9A15B', slop: '#2E2620', slop2: '#251E19',
    shadow: 'rgba(0,0,0,.35)', shadow2: 'rgba(0,0,0,.5)', highlight: 'rgba(243,233,216,.06)', halo: 'rgba(224,48,58,.30)', sheen: 'rgba(201,161,91,.10)'
  }
};

const svg = (body, vb = '0 0 128 128', extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}"${extra}>${body}</svg>`;

const tileDefs = (id, hi, mid, lo) => `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hi}"/><stop offset=".55" stop-color="${mid}"/><stop offset="1" stop-color="${lo}"/></linearGradient><linearGradient id="${id}e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".25" stop-color="#fff" stop-opacity="0"/></linearGradient>`;

export function cloak({ paused = false, flat = false, scan = false, sheenAt = null } = {}) {
  const [hi, mid, lo, visor] = paused ? ['#666C79', C.pausedTile, '#535866', C.pausedVisor] : [C.crimsonHi, C.crimson, C.crimsonLo, C.bone];
  const fill = flat ? mid : 'url(#bt)';
  const defs = flat ? '' : tileDefs('bt', hi, mid, lo);
  const edge = flat ? '' : `<rect x=".75" y=".75" width="126.5" height="126.5" rx="29.25" fill="none" stroke="url(#bte)" stroke-width="1.5"/>`;
  let sheen = '', sheenDefs = '', css = '';
  if (scan || sheenAt !== null) {
    sheenDefs = `<clipPath id="bv"><path d="${VISOR}"/></clipPath><linearGradient id="bs" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFF6E5" stop-opacity="0"/><stop offset=".3" stop-color="#FFF6E5" stop-opacity=".7"/><stop offset=".5" stop-color="#fff"/><stop offset=".7" stop-color="#FFF6E5" stop-opacity=".7"/><stop offset="1" stop-color="#FFF6E5" stop-opacity="0"/></linearGradient><filter id="bg" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4.5"/></filter>`;
    const x = sheenAt ?? -40;
    const band = `<rect x="-22" y="40" width="44" height="56" fill="url(#bs)" transform="skewX(-16)"/>`;
    sheen = `<g filter="url(#bg)"><g clip-path="url(#bv)"><g class="bsw" transform="translate(${x} 0)">${band}</g></g></g><g clip-path="url(#bv)"><g class="bsw" transform="translate(${x} 0)">${band}</g></g>`;
    if (scan) css = `<style>.bsw{animation:bsw 3.6s cubic-bezier(.65,0,.35,1) infinite}@keyframes bsw{0%{transform:translate(-40px,0)}55%,100%{transform:translate(168px,0)}}@media (prefers-reduced-motion:reduce){.bsw{animation:none;transform:translate(-40px,0)}}</style>`;
  }
  return svg(`${css}<defs>${defs}${sheenDefs}</defs><rect width="128" height="128" rx="30" fill="${fill}"/>${edge}<path fill="${C.ink}" d="${HELMET}"/><path fill="${visor}" d="${VISOR}"/>${sheen}`);
}

export const glyph = (fill, w) => svg(`<path fill="${fill}" fill-rule="evenodd" d="${CUT}"/>`, '20 12 88 101', w ? ` width="${w}"` : '');
