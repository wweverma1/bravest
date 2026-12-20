import { encode } from './png.mjs';
import { C } from './marks.mjs';

export const GRID16 = [
  '................',
  '................',
  '.....4kkkk4.....',
  '...4kkkkkkkk4...',
  '..4kkkkkkkkkk4..',
  '..7kkkkkkkkkk7..',
  '..kkkkkkkkkkkk..',
  '..kbbbbbbbbbbk..',
  '..kbbbbbbbbbbk..',
  '..kkkkkbbkkkkk..',
  '..kkkkkbbkkkkk..',
  '..kkkkkkkkkkkk..',
  '..kkkk....kkkk..',
  '..kkkk....kkkk..',
  '..kkkk....kkkk..',
  '................'
];

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

function cover(x, y, s, r) {
  let n = 0;
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    const px = x + (i + .5) / 8, py = y + (j + .5) / 8;
    const cx = Math.min(Math.max(px, r), s - r), cy = Math.min(Math.max(py, r), s - r);
    if ((px - cx) ** 2 + (py - cy) ** 2 <= r * r) n++;
  }
  return n / 64;
}

export function pixel16(paused = false) {
  const tile = hex(paused ? C.pausedTile : C.crimson), ink = hex(C.ink), visor = hex(paused ? C.pausedVisor : C.bone);
  const d = Buffer.alloc(16 * 16 * 4);
  const lv = { k: 1, 7: .7, 4: .4, 2: .2 };
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const ch = GRID16[y][x], i = (y * 16 + x) * 4;
    let c = tile;
    if (ch === 'b') c = visor;
    else if (lv[ch]) c = tile.map((v, k) => Math.round(v * (1 - lv[ch]) + ink[k] * lv[ch]));
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = Math.round(cover(x, y, 16, 3.5) * 255);
  }
  return encode(16, 16, d);
}
