import { C } from './marks.mjs';
import { GRID16 } from './pixel16.mjs';

const specs = {
  32: { rx: 7.5, helmet: 'M5 14.5C5 7.9 9.9 3 16 3s11 4.9 11 11.5V26.5c0 .9-.6 1.5-1.5 1.5H20v-7h-8v7H6.5C5.6 28 5 27.4 5 26.5z', visor: 'M8 13h16a2 2 0 0 1 0 4h-6v2h-4v-2H8a2 2 0 0 1 0-4z' },
  48: { rx: 11.25, helmet: 'M8 21.75C8 11.6 15 4.5 24 4.5s16 7.1 16 17.25V39.5c0 1.5-1 2.5-2.5 2.5H30.75L29.5 32h-11l-1.25 10H10.5C9 42 8 41 8 39.5z', visor: 'M12 20h24a3 3 0 0 1 0 6h-8.5l-.5 3h-6l-.5-3H12a3 3 0 0 1 0-6z' }
};

function grid16(paused) {
  const tile = paused ? C.pausedTile : C.crimson, visor = paused ? C.pausedVisor : C.bone;
  const run = ch => GRID16.flatMap((row, y) => [...row].map((c, x) => c === ch ? `M${x} ${y}h1v1h-1z` : '')).join('');
  const op = { 4: .4, 7: .7 };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" shape-rendering="crispEdges"><rect width="16" height="16" rx="3.5" fill="${tile}" shape-rendering="geometricPrecision"/><path fill="${C.ink}" d="${run('k')}"/>${Object.entries(op).map(([k, o]) => `<path fill="${C.ink}" fill-opacity="${o}" d="${run(k)}"/>`).join('')}<path fill="${visor}" d="${run('b')}"/></svg>`;
}

export function hinted(size, paused = false) {
  if (size === 16) return grid16(paused);
  const s = specs[size];
  const tile = paused ? C.pausedTile : C.crimson, visor = paused ? C.pausedVisor : C.bone;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${s.rx}" fill="${tile}"/><path fill="${C.ink}" d="${s.helmet}"/><path fill="${visor}" d="${s.visor}"/></svg>`;
}
