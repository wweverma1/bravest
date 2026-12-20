import { writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { cloak, glyph, C, HELMET, CUT } from './marks.mjs';
import { hinted } from './hinted.mjs';
import { WORDMARK as W } from './wordmark.mjs';
import { root } from './render.mjs';

const dir = join(root, 'brand', 'logo'), pub = join(root, 'public', 'assets');
mkdirSync(dir, { recursive: true });
const put = (f, s) => writeFileSync(join(dir, f), s + '\n');
const label = (s, t) => s.replace('<svg ', `<svg role="img" aria-label="${t}" `);

export const INK = '#14110F';
export const wordmark = fill => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.w} ${W.h}"><path fill="${fill}" d="${W.d}"/></svg>`;

const I = 102, G = 30, top = W.baseline / 2 - I / 2;
export const LOCKUP = { w: I + G + W.w, h: I, top };
const inner = s => s.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
export function lockup(text, mono = null) {
  const mark = mono
    ? `<g transform="translate(${(I - 88 * I / 101) / 2} ${top}) scale(${I / 101}) translate(-20 -12)"><path fill="${mono}" fill-rule="evenodd" d="${CUT}"/></g>`
    : `<svg x="0" y="${top}" width="${I}" height="${I}" viewBox="0 0 128 128">${inner(cloak())}</svg>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${top.toFixed(2)} ${LOCKUP.w.toFixed(2)} ${I}">${mark}<path fill="${text}" transform="translate(${I + G} 0)" d="${W.d}"/></svg>`;
}

export function build() {
  put('mark.svg', label(cloak(), 'Bravest'));
  put('mark-paused.svg', label(cloak({ paused: true }), 'Bravest, paused'));
  put('mark-scan.svg', label(cloak({ scan: true }), 'Bravest'));
  put('mark-glyph.svg', label(glyph(C.bone), 'Bravest'));
  put('mark-ink.svg', label(glyph(INK), 'Bravest'));
  for (const s of [16, 32, 48]) { put(`mark-${s}.svg`, hinted(s)); put(`mark-${s}-paused.svg`, hinted(s, true)); }
  put('wordmark-ink.svg', label(wordmark(INK), 'Bravest'));
  put('wordmark-bone.svg', label(wordmark(C.bone), 'Bravest'));
  put('lockup-ink.svg', label(lockup(INK), 'Bravest'));
  put('lockup-bone.svg', label(lockup(C.bone), 'Bravest'));
  put('lockup-mono-ink.svg', label(lockup(INK, INK), 'Bravest'));
  put('lockup-mono-bone.svg', label(lockup(C.bone, C.bone), 'Bravest'));
  copyFileSync(join(dir, 'mark.svg'), join(pub, 'logo.svg'));
  copyFileSync(join(dir, 'lockup-ink.svg'), join(pub, 'logo-wordmark.svg'));
  copyFileSync(join(dir, 'lockup-bone.svg'), join(pub, 'logo-wordmark-bone.svg'));
  copyFileSync(join(dir, 'mark-scan.svg'), join(pub, 'mark-scan.svg'));
}

if (import.meta.main) { build(); console.log('logo ok'); }
