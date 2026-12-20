import { join } from 'node:path';
import { mkdirSync, copyFileSync } from 'node:fs';
import { themes, C, HELMET, VISOR } from './marks.mjs';
import { css, stage, wordmark, icon, grain, feed } from './scene.mjs';
import { shoot, doc, close, root } from './render.mjs';
import { opaque, decode } from './png.mjs';

const out = join(root, 'brand', 'out');
mkdirSync(out, { recursive: true });

const page = (t, w, h, inner, extra = '') => doc(`<div class="scene" style="width:${w}px;height:${h}px"><div class="wash"></div>${inner}</div>`, css(t) + `.scene{width:${w}px;height:${h}px}` + extra, t.bg);

function hero(t, w = 1600, h = 600) {
  const body = `
    <div style="position:absolute;left:120px;top:0;bottom:0;width:620px;display:flex;flex-direction:column;justify-content:center;gap:30px">
      ${wordmark(34, t.text)}
      <div class="h" style="font-size:58px;margin-top:22px"><div>Brave blocks ads.</div><div>Bravest blocks <em>the slop.</em></div></div>
      <div class="meta" style="margin-top:6px"><span>Open source</span><i></i><span>Local-first</span><i></i><span>Chrome, Edge &amp; Firefox</span></div>
    </div>
    ${stage({ t, w, h, feedX: 1030, feedW: 470, beamY: 318, iconX: 836, iconSize: 132 })}`;
  return page(t, w, h, body);
}

function social(t, w = 1280, h = 640) {
  const body = `
    <div style="position:absolute;left:96px;top:0;bottom:0;width:560px;display:flex;flex-direction:column;justify-content:center;gap:28px">
      ${wordmark(30, t.text)}
      <div class="h" style="font-size:54px;margin-top:20px"><div>Brave blocks ads.</div><div>Bravest blocks <em>the slop.</em></div></div>
      <div class="meta"><span>Open-source browser extension</span></div>
    </div>
    ${stage({ t, w, h, feedX: 872, feedW: 470, beamY: 340, iconX: 680, iconSize: 124 })}`;
  return page(t, w, h, body);
}

const HELM = HELMET, VIS = VISOR;

function field({ w, h, S, x, vy, panelX, panelY, panelH, k, mark = '' }) {
  const t = themes.vellum, f = feed(k), top = vy - S * 60.5 / 128, ex = x + S * 104.5 / 128;
  const extra = `
    .field{position:absolute;inset:0;background:radial-gradient(90% 130% at 22% 10%, #CC2E39 0%, #B3202B 42%, #8A161E 100%)}
    .drape{position:absolute;inset:0;background:repeating-linear-gradient(97deg, rgba(0,0,0,0) 0 ${60 * k}px, rgba(40,0,0,.07) ${95 * k}px, rgba(255,230,220,.05) ${130 * k}px, rgba(0,0,0,0) ${165 * k}px);mix-blend-mode:multiply}
    .vign{position:absolute;inset:0;background:radial-gradient(120% 100% at 30% 45%, transparent 55%, rgba(40,0,5,.35))}
    .panel{position:absolute;left:${panelX}px;top:${panelY}px;width:${w}px;height:${panelH}px;border-radius:${22 * k}px;background:${t.bg} url(${grain(.07)});overflow:hidden;
      box-shadow:inset 0 1px 0 rgba(255,255,255,.9), 0 ${2 * k}px ${4 * k}px rgba(60,0,0,.18), 0 ${30 * k}px ${70 * k}px -${10 * k}px rgba(50,0,0,.55)}
    .gleam{position:absolute;height:${3 * k}px;border-radius:${2 * k}px;background:linear-gradient(90deg, #fff, #FFF6E5);box-shadow:0 0 ${8 * k}px rgba(255,246,229,.9), 0 0 ${30 * k}px rgba(255,220,190,.5)}
    .ic{position:absolute;filter:drop-shadow(0 ${18 * k}px ${26 * k}px rgba(40,0,0,.5)) drop-shadow(0 ${2 * k}px ${3 * k}px rgba(40,0,0,.35))}`;
  const by = vy - panelY;
  const helm = `<svg class="ic" style="left:${x}px;top:${top}px;width:${S}px;height:${S}px" viewBox="0 0 128 128"><defs><linearGradient id="hs" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2E2420"/><stop offset=".4" stop-color="${C.ink}"/></linearGradient><linearGradient id="vs" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${C.bone}"/><stop offset=".55" stop-color="${C.bone}"/><stop offset=".8" stop-color="#fff"/><stop offset="1" stop-color="#FFF6E5"/></linearGradient></defs><path fill="url(#hs)" d="${HELM}"/><path fill="url(#vs)" d="${VIS}"/></svg>`;
  const inner = `<div class="panel">
      <div class="feed" style="left:${34 * k}px;width:${w - panelX - 30 * k}px;top:0;height:${by - 9 * k}px;justify-content:flex-end;-webkit-mask-image:linear-gradient(transparent, #000 ${Math.min(by - 60 * k, 200 * k)}px)">${f.above}</div>
      <div class="feed" style="left:${34 * k}px;width:${w - panelX - 30 * k}px;top:${by + 9 * k}px;bottom:0;-webkit-mask-image:linear-gradient(#000 40%, transparent)">${f.below}</div>
      <div class="beam" style="left:0;width:${w - panelX}px;top:${by - k}px"></div>
    </div>`;
  const body = `<div class="field"></div><div class="drape"></div><div class="vign"></div>
    <div class="gleam" style="left:${ex - 6 * k}px;width:${panelX - ex + 6 * k}px;top:${vy - 1.5 * k}px"></div>${inner}${helm}${mark}`;
  return doc(`<div class="scene" style="width:${w}px;height:${h}px;background:none">${body}</div>`, css(t, k) + extra, '#B3202B');
}

function marquee(w = 1400, h = 560) {
  return field({ w, h, k: 1, S: 230, x: 250, vy: 268, panelX: 800, panelY: 70, panelH: h + 40,
    mark: `<div style="position:absolute;left:96px;bottom:64px">${wordmark(38, C.bone)}</div>` });
}

function promo(w = 440, h = 280) {
  return field({ w, h, k: .5, S: 132, x: 40, vy: 136, panelX: 250, panelY: 26, panelH: h + 20 });
}

export async function build() {
  const jobs = [
    ['readme-hero-vellum.png', hero(themes.vellum), 1600, 600],
    ['readme-hero-spartan.png', hero(themes.spartan), 1600, 600],
    ['social-preview-1280x640.png', social(themes.vellum), 1280, 640],
    ['social-preview-spartan-1280x640.png', social(themes.spartan), 1280, 640],
    ['marquee-1400x560.png', marquee(), 1400, 560],
    ['promo-small-440x280.png', promo(), 440, 280]
  ];
  for (const [f, html, w, h] of jobs) {
    const file = join(out, f);
    await shoot(html, file, w, h, { transparent: false });
    opaque(file);
    const p = decode(file);
    if (p.w !== w || p.h !== h || p.ct !== 2) throw new Error(`${f}: ${p.w}x${p.h} ct${p.ct}`);
  }
  copyFileSync(join(out, 'promo-small-440x280.png'), join(root, 'public', 'assets', 'promo-440x280.png'));
  copyFileSync(join(out, 'marquee-1400x560.png'), join(root, 'public', 'assets', 'promo-1400x560.png'));
  await shoot(hero(themes.vellum), join(out, 'readme-hero-vellum@2x.png'), 1600, 600, { transparent: false, scale: 2 });
  await shoot(hero(themes.spartan), join(out, 'readme-hero-spartan@2x.png'), 1600, 600, { transparent: false, scale: 2 });
}

if (import.meta.main) { await build(); await close(); console.log('promo ok'); }
