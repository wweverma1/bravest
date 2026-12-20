import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const outDir = path.join(root, 'public', 'assets');
const force = process.argv.includes('--force');
const MARKER = 'placeholder';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const C = {
  base: hex('#0D0F14'),
  bodyTop: hex('#1E2431'),
  bodyBottom: hex('#0D0F14'),
  rimTop: hex('#5A6480'),
  rimBottom: hex('#2A3142'),
  blaze: hex('#FF5C35'),
  text: hex('#E6E8EE'),
  muted: hex('#8A90A2'),
  grid: hex('#161A24'),
};
const mix = (a, b, t) => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t);

function quad(p0, c, p1, n, out) {
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * p0[0] + 2 * u * t * c[0] + t * t * p1[0], u * u * p0[1] + 2 * u * t * c[1] + t * t * p1[1]]);
  }
}
function cubic(p0, c1, c2, p1, n, out) {
  for (let i = 1; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * c1[0] + 3 * u * t * t * c2[0] + t * t * t * p1[0],
      u * u * u * p0[1] + 3 * u * u * t * c1[1] + 3 * u * t * t * c2[1] + t * t * t * p1[1],
    ]);
  }
}
const SHIELD = (() => {
  const pts = [[0.14, 0.18]];
  quad([0.14, 0.18], [0.5, 0.04], [0.86, 0.18], 24, pts);
  pts.push([0.86, 0.48]);
  cubic([0.86, 0.48], [0.86, 0.72], [0.66, 0.86], [0.5, 0.94], 24, pts);
  cubic([0.5, 0.94], [0.34, 0.86], [0.14, 0.72], [0.14, 0.48], 24, pts);
  return pts;
})();

function shieldSd(x, y) {
  let d = Infinity, inside = false;
  const n = SHIELD.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, yi] = SHIELD[i], [xj, yj] = SHIELD[j];
    const ex = xi - xj, ey = yi - yj, wx = x - xj, wy = y - yj;
    const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    const dx = wx - ex * t, dy = wy - ey * t;
    d = Math.min(d, dx * dx + dy * dy);
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  d = Math.sqrt(d);
  return inside ? -d : d;
}

const SL = (() => {
  const dx = -0.4, dy = 0.66, len = Math.hypot(dx, dy);
  return { cx: 0.5, cy: 0.53, nx: dy / len, ny: -dx / len };
})();

function tuning(px) {
  if (px <= 16) return { rim: 0.1, gap: 0.07, slash: 0.24 };
  if (px <= 32) return { rim: 0.08, gap: 0.055, slash: 0.19 };
  return { rim: 0.055, gap: 0.045, slash: 0.15 };
}

function shieldColor(x, y, tune) {
  const d = shieldSd(x, y);
  if (d > 0) return null;
  const ty = Math.min(1, Math.max(0, (y - 0.08) / 0.86));
  if (d > -tune.rim) return mix(C.rimTop, C.rimBottom, ty);
  const body = mix(C.bodyTop, C.bodyBottom, ty);
  if (d > -(tune.rim + tune.gap)) return body;
  const band = Math.abs((x - SL.cx) * SL.nx + (y - SL.cy) * SL.ny);
  return band < tune.slash / 2 ? C.blaze : body;
}

const FONT = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};
function textLayer(str, x, y, s, color) {
  return {
    box: [x, y, x + str.length * 6 * s, y + 7 * s],
    at(px, py) {
      const cx = Math.floor((px - x) / s), cy = Math.floor((py - y) / s);
      if (cx < 0 || cy < 0 || cy >= 7) return null;
      const g = FONT[str[Math.floor(cx / 6)]];
      const col = cx % 6;
      return g && col < 5 && g[cy][col] === '1' ? color : null;
    },
  };
}

function render(w, h, colorAt, ss) {
  const buf = Buffer.alloc(w * h * 4);
  const n = ss * ss;
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const c = colorAt(px + (sx + 0.5) / ss, py + (sy + 0.5) / ss);
          if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
        }
      }
      const i = (py * w + px) * 4;
      if (a) { buf[i] = Math.round(r / a); buf[i + 1] = Math.round(g / a); buf[i + 2] = Math.round(b / a); }
      buf[i + 3] = Math.round((a / n) * 255);
    }
  }
  return buf;
}

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let k = 0; k < 256; k++) { let c = k; for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[k] = c >>> 0; }
  return t;
})();
function crc32(buf) {
  if (typeof zlib.crc32 === 'function') return zlib.crc32(buf) >>> 0;
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const stride = w * 4 + 1;
  const raw = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * stride + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('tEXt', Buffer.from(`Bravest\0${MARKER}`, 'latin1')),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const isPlaceholder = (file) =>
  !fs.existsSync(file) || fs.readFileSync(file).includes(Buffer.from(`Bravest\0${MARKER}`, 'latin1'));
function write(name, w, h, rgba) {
  const file = path.join(outDir, name);
  if (!force && !isPlaceholder(file)) { console.log(`keep  ${name} (brand asset; --force to overwrite)`); return; }
  fs.writeFileSync(file, encodePng(w, h, rgba));
  console.log(`wrote ${name} ${w}x${h}`);
}

fs.mkdirSync(outDir, { recursive: true });

for (const size of [16, 32, 48, 128]) {
  const tune = tuning(size);
  write(`icon-${size}.png`, size, size, render(size, size, (x, y) => shieldColor(x / size, y / size, tune), size <= 32 ? 8 : 4));
}

function promo(w, h) {
  const s = h * 0.5, sx = h * 0.12, sy = (h - s) / 2;
  const tune = tuning(256);
  const tx = sx + s + h * 0.1;
  const avail = w - tx - h * 0.08;
  const big = Math.max(2, Math.min(Math.floor(avail / 42), Math.floor(h / 28)));
  const tag = Math.max(1, Math.min(Math.floor(avail / 96), Math.floor(big / 2)));
  const small = Math.max(1, Math.floor(tag / 2));
  const blockH = 7 * big + 3 * tag + 7 * tag;
  const ty = (h - blockH) / 2;
  const cell = Math.max(2, Math.round(h / 80));
  const layers = [
    textLayer('BRAVEST', tx, ty, big, C.text),
    textLayer('BLOCKS THE SLOP.', tx, ty + 7 * big + 3 * tag, tag, C.blaze),
    textLayer('PLACEHOLDER', w - 66 * small - h * 0.05, h - cell - 7 * small - h * 0.05, small, C.muted),
  ];
  const gridStep = Math.round(h / 10);
  return render(w, h, (x, y) => {
    if (x >= sx && x < sx + s && y >= sy && y < sy + s) {
      const c = shieldColor((x - sx) / s, (y - sy) / s, tune);
      if (c) return c;
    }
    for (const l of layers) {
      if (x >= l.box[0] && x < l.box[2] && y >= l.box[1] && y < l.box[3]) { const c = l.at(x, y); if (c) return c; }
    }
    if (y > h - cell) return C.blaze;
    return x % gridStep < 1 || y % gridStep < 1 ? C.grid : C.base;
  }, 2);
}
write('promo-440x280.png', 440, 280, promo(440, 280));
write('promo-1400x560.png', 1400, 560, promo(1400, 560));
