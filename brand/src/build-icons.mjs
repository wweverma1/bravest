import { writeFileSync, copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { cloak } from './marks.mjs';
import { hinted } from './hinted.mjs';
import { pixel16 } from './pixel16.mjs';
import { shoot, doc, close, root } from './render.mjs';
import { decode, enlarge } from './png.mjs';

const out = join(root, 'brand', 'out', 'icons'), pub = join(root, 'public', 'assets');
mkdirSync(out, { recursive: true });
const block = s => s.replace('<svg ', '<svg style="display:block" ');

const near = (a, b, t = 6) => a.every((v, i) => Math.abs(v - b[i]) <= t);
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function expect(file, checks) {
  const p = decode(file);
  for (const [x, y, c] of checks) {
    const got = p.px(x, y), want = c === 'clear' ? null : [...hex(c), 255];
    if (want ? !near(got, want) : got[3] > 3) throw new Error(`${file} @${x},${y} = ${got} expected ${c}`);
  }
  return p;
}

async function small(size, paused) {
  const f = join(out, `icon${paused ? '-paused' : ''}-${size}.png`);
  if (size === 16) writeFileSync(f, pixel16(paused)); else await shoot(doc(block(hinted(size, paused))), f, size, size);
  return f;
}

async function large(size, paused, pad) {
  const f = join(out, `icon${paused ? '-paused' : ''}-${size}.png`), art = size - pad * 2;
  await shoot(doc(`<div style="padding:${pad}px"><div style="width:${art}px;height:${art}px">${block(cloak({ paused })).replace('<svg ', `<svg width="${art}" height="${art}" `)}</div></div>`), f, size, size);
  return f;
}

export async function build() {
  const files = [];
  for (const paused of [false, true]) {
    for (const s of [16, 32, 48]) files.push(await small(s, paused));
    files.push(await large(128, paused, 16));
  }
  const ink = '#0E0B0A', bone = '#F3E9D8', red = '#B3202B', grey = '#5C6270', gv = '#9AA0AC';
  expect(join(out, 'icon-16.png'), [[0, 0, 'clear'], [8, 1, red], [3, 7, bone], [12, 8, bone], [2, 7, ink], [13, 8, ink], [7, 9, bone], [8, 10, bone], [7, 11, ink], [8, 11, ink], [6, 9, ink], [9, 10, ink], [7, 13, red], [8, 12, red], [3, 13, ink], [12, 14, ink], [8, 15, red]]);
  expect(join(out, 'icon-paused-16.png'), [[0, 0, 'clear'], [5, 7, gv], [7, 9, gv], [7, 11, ink], [7, 13, grey]]);
  expect(join(out, 'icon-32.png'), [[16, 15, bone], [15, 18, bone], [15, 19, ink], [16, 20, ink], [16, 24, red], [5, 15, ink], [26, 15, ink], [7, 15, bone]]);
  expect(join(out, 'icon-48.png'), [[24, 22, bone], [24, 28, bone], [24, 30, ink], [24, 31, ink], [24, 36, red], [8, 23, ink], [39, 23, ink]]);
  const big = expect(join(out, 'icon-128.png'), [[0, 0, 'clear'], [15, 64, 'clear'], [112, 64, 'clear'], [64, 15, 'clear']]);
  if (big.px(64, 20)[3] !== 255) throw new Error('art does not start at 16px');
  for (const f of files) {
    const p = decode(f), n = p.w <= 16 ? 16 : p.w <= 48 ? 8 : 4;
    if (![16, 32, 48, 128].includes(p.w) || p.w !== p.h) throw new Error(`${f} is ${p.w}x${p.h}`);
    enlarge(f, f.replace('.png', '-x.png'), n);
    copyFileSync(f, join(pub, f.split(/[\\/]/).pop()));
  }
  copyFileSync(join(out, 'icon-128.png'), join(root, 'brand', 'out', 'store-icon-128.png'));
  await shoot(doc(block(cloak()).replace('<svg ', '<svg width="512" height="512" ')), join(out, 'icon-512.png'), 512, 512);
}

if (import.meta.main) { await build(); await close(); console.log('icons ok'); }
