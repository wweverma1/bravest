import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { HELMET, VISOR, CUT, C, themes, cloak } from './marks.mjs';
import { root } from './render.mjs';

let t = themes.vellum;
const cast = { Vellum: '#3C2814', Spartan: '#C9A15B' };
const dir = join(root, 'public', 'assets', 'illustrations');
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>\n`;
const place = (cx, bottom, s) => `translate(${cx - 64 * s} ${bottom - 113 * s}) scale(${s})`;

function emptyState() {
  const s = .6, cx = 120, g = 134;
  return svg(240, 170, `<defs><radialGradient id="es" cx=".5" cy="1" r=".9"><stop offset="0" stop-color="${t.bronze}" stop-opacity=".22"/><stop offset=".7" stop-color="${t.bronze}" stop-opacity=".04"/><stop offset="1" stop-color="${t.bronze}" stop-opacity="0"/></radialGradient><radialGradient id="eg" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${cast[t.name]}" stop-opacity=".14"/><stop offset="1" stop-color="${cast[t.name]}" stop-opacity="0"/></radialGradient></defs>
<path d="M58 ${g}a62 62 0 0 1 124 0z" fill="url(#es)"/>
<path d="M58 ${g}a62 62 0 0 1 124 0" stroke="${t.bronze}" stroke-width="1.5" stroke-dasharray="1 6" opacity=".7"/>
<g stroke="${t.bronze}" stroke-width="1.5" opacity=".55"><path d="M120 54v-8M76 72l-5-5M164 72l5-5M60 106h-8M180 106h8"/></g>
<ellipse cx="${cx}" cy="${g + 1}" rx="40" ry="5" fill="url(#eg)"/>
<path d="M24 ${g}h192" stroke="${t.line}" stroke-width="2"/>
<g transform="${place(cx, g, s)}"><path d="${HELMET}" fill="${t.surface}" stroke="${t.text}" stroke-width="${2.2 / s}"/><path d="${VISOR}" fill="${t.text}"/><path d="M36 40c6-10 16-17 28-19" stroke="${t.line}" stroke-width="${2.4 / s}"/></g>
<g><rect x="30" y="${g + 14}" width="10" height="4" rx="2" fill="${t.crimson}"/><path d="M46 ${g + 16}h60" stroke="${t.crimson}" stroke-opacity=".35" stroke-width="1"/><rect x="134" y="${g + 14}" width="10" height="4" rx="2" fill="${t.crimson}" opacity=".6"/><path d="M150 ${g + 16}h56" stroke="${t.crimson}" stroke-opacity=".2" stroke-width="1"/></g>`);
}

function engineOff() {
  const s = .6, cx = 106, g = 134;
  return svg(240, 170, `<defs><radialGradient id="og" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${cast[t.name]}" stop-opacity=".10"/><stop offset="1" stop-color="${cast[t.name]}" stop-opacity="0"/></radialGradient></defs>
<ellipse cx="${cx}" cy="${g + 1}" rx="40" ry="5" fill="url(#og)"/>
<path d="M24 ${g}h192" stroke="${t.line}" stroke-width="2"/>
<g transform="${place(cx, g, s)}"><path d="${HELMET}" fill="${t.bg}" stroke="${t.muted}" stroke-width="${2 / s}"/><path d="${VISOR}" fill="${t.surface}" stroke="${t.muted}" stroke-width="${2 / s}" stroke-dasharray="${4 / s} ${5 / s}"/></g>
<g transform="translate(160 106)"><rect width="46" height="26" rx="13" fill="${t.line}" stroke="${t.muted}" stroke-width="1.5"/><circle cx="13" cy="13" r="9" fill="${t.surface}" stroke="${t.muted}" stroke-width="1.5"/></g>
<path d="M183 72a12 12 0 1 0 12 16 10 10 0 0 1-12-16z" fill="${t.bg}" stroke="${t.muted}" stroke-width="1.5"/>
<g fill="${t.muted}" opacity=".6"><circle cx="160" cy="62" r="1.3"/><circle cx="206" cy="58" r="1"/><circle cx="54" cy="70" r="1.3"/></g>`);
}

const metal = (id, a, b, c) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>`;

function medal(tier) {
  const cx = 80, cy = 80, enamel = tier === 3;
  const face = enamel ? ['#D2343E', '#B3202B', '#7E141B'] : ['#E6CB93', '#B8914C', '#86652C'];
  const rings = [56, 52, 48].slice(0, tier).map((r, i) => `<circle cx="${cx}" cy="${cy}" r="${r}" stroke="${enamel ? '#E9C98A' : '#7A5B26'}" stroke-opacity="${enamel ? .75 : .55}" stroke-width="${i === 0 ? 1.4 : .9}"/>`).join('');
  const mill = tier > 1 ? Array.from({ length: 72 }, (_, i) => { const a = i * Math.PI / 36, r1 = 66.5, r2 = 70; return `M${(cx + r1 * Math.cos(a)).toFixed(2)} ${(cy + r1 * Math.sin(a)).toFixed(2)}L${(cx + r2 * Math.cos(a)).toFixed(2)} ${(cy + r2 * Math.sin(a)).toFixed(2)}`; }).join('') : '';
  const s = .5, hx = cx - 64 * s, hy = cy - 4 - 62.5 * s;
  const tr = (dx, dy) => `translate(${hx + dx} ${hy + dy}) scale(${s})`;
  const helmFill = enamel ? 'url(#mh)' : 'url(#mf2)';
  const visor = tier === 1 ? '' : `<path transform="${tr(0, 0)}" d="${VISOR}" fill="${enamel ? C.bone : '#B3202B'}"/>`;
  const dots = Array.from({ length: tier }, (_, i) => `<circle cx="${cx + (i - (tier - 1) / 2) * 9}" cy="${cy + 40}" r="2.2" fill="${enamel ? '#E9C98A' : '#7A5B26'}" fill-opacity="${enamel ? 1 : .8}"/>`).join('');
  const glow = enamel ? `<circle cx="${cx}" cy="${cy}" r="74" fill="url(#mg)"/>` : '';
  return svg(160, 160, `<defs>${metal('mr', '#F0D9A6', '#B48C45', '#6B4F1F')}${metal('mf', ...face)}${metal('mf2', '#D9BA7E', '#A8823F', '#7C5D27')}${metal('mh', '#F0D9A6', '#C9A15B', '#8E6C30')}<linearGradient id="mb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></linearGradient><radialGradient id="ms" cx=".32" cy=".22" r=".6"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient><radialGradient id="mg" cx=".5" cy=".5" r=".5"><stop offset=".8" stop-color="#E0303A" stop-opacity=".28"/><stop offset="1" stop-color="#E0303A" stop-opacity="0"/></radialGradient></defs>
${glow}<circle cx="${cx}" cy="${cy + 2}" r="70" fill="${cast[t.name]}" opacity=".14"/>
<circle cx="${cx}" cy="${cy}" r="70" fill="url(#mr)"/>
${mill ? `<path d="${mill}" stroke="#6B4F1F" stroke-opacity=".45" stroke-width="1.1"/>` : ''}
<circle cx="${cx}" cy="${cy}" r="70" stroke="url(#mb)" stroke-width="1.5"/>
<circle cx="${cx}" cy="${cy}" r="61" fill="url(#mf)"/>
<circle cx="${cx}" cy="${cy}" r="61" stroke="url(#mb)" stroke-width="2" transform="rotate(180 ${cx} ${cy})"/>
${rings}
<path transform="${tr(1.2, 1.6)}" d="${CUT}" fill-rule="evenodd" fill="#2A1A0C" opacity="${enamel ? .45 : .35}"/>
<path transform="${tr(-.8, -.9)}" d="${CUT}" fill-rule="evenodd" fill="#FFF3D6" opacity="${enamel ? .5 : .65}"/>
<path transform="${tr(0, 0)}" d="${CUT}" fill-rule="evenodd" fill="${helmFill}"/>
${visor}${dots}
<circle cx="${cx}" cy="${cy}" r="69" fill="url(#ms)"/>`);
}

function auditComplete() {
  const R = 74, cy = 110;
  const pt = f => [100 + R * Math.cos(f * Math.PI / 180), cy - R * Math.sin(f * Math.PI / 180)];
  const branch = side => {
    const leaves = [], from = 256, to = 128, n = 9;
    for (let i = 0; i < n; i++) {
      const f = from - (from - to) * i / (n - 1), [x, y] = pt(f), r = f * Math.PI / 180;
      const dir = Math.atan2(R * Math.cos(r), R * Math.sin(r)) * 180 / Math.PI, k = 1 - i * .045;
      const leaf = (rot, o) => `<path transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${(dir + rot).toFixed(1)}) scale(${k.toFixed(3)})" d="M0 0Q8-6.5 19 0Q8 6.5 0 0z" fill="url(#al)" stroke="${t.bronze}" stroke-width="1" opacity="${o}"/>`;
      leaves.push(leaf(-38, 1), leaf(34, .92));
    }
    const [x0, y0] = pt(from), [x1, y1] = pt(to - 4);
    const g = `<path d="M${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}" stroke="${t.bronze}" stroke-width="1.6"/>` + leaves.join('');
    return side < 0 ? `<g transform="translate(200 0) scale(-1 1)">${g}</g>` : g;
  };
  const rays = Array.from({ length: 9 }, (_, i) => { const a = (50 + i * 10) * Math.PI / 180, r1 = 94, r2 = i % 2 ? 98 : 102; return `<path d="M${(100 + r1 * Math.cos(a)).toFixed(1)} ${(108 - r1 * Math.sin(a)).toFixed(1)}L${(100 + r2 * Math.cos(a)).toFixed(1)} ${(cy - r2 * Math.sin(a)).toFixed(1)}" stroke="${i % 2 ? t.bronze : t.crimson}" stroke-width="1.8" opacity="${i % 2 ? .7 : .9}"/>`; }).join('');
  const tile = cloak({ sheenAt: 80 }).replace('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">', '<svg x="60" y="70" width="80" height="80" viewBox="0 0 128 128">');
  return svg(200, 200, `<defs><linearGradient id="al" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E9D3A4"/><stop offset="1" stop-color="#C9A15B"/></linearGradient><radialGradient id="ah" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#C42531" stop-opacity=".22"/><stop offset="1" stop-color="#C42531" stop-opacity="0"/></radialGradient><radialGradient id="ag" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="${cast[t.name]}" stop-opacity=".22"/><stop offset="1" stop-color="${cast[t.name]}" stop-opacity="0"/></radialGradient></defs>
<circle cx="100" cy="110" r="66" fill="url(#ah)"/>
${rays}${branch(1)}${branch(-1)}
<ellipse cx="100" cy="154" rx="36" ry="5" fill="url(#ag)"/>
${tile}`);
}

export function build() {
  mkdirSync(dir, { recursive: true });
  const names = [];
  for (const [theme, suffix] of [[themes.vellum, ''], [themes.spartan, '-spartan']]) {
    t = theme;
    const files = { 'empty-state': emptyState(), 'engine-off': engineOff(), 'medal-100': medal(1), 'medal-1000': medal(2), 'medal-10000': medal(3), 'audit-complete': auditComplete() };
    for (const [f, svgText] of Object.entries(files)) { writeFileSync(join(dir, f + suffix + '.svg'), svgText); names.push(f + suffix + '.svg'); }
  }
  t = themes.vellum;
  return names;
}

if (import.meta.main) { build(); console.log('illustrations ok'); }
