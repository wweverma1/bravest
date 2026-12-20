import { cloak, themes, C } from './marks.mjs';
import { WORDMARK as W } from './wordmark.mjs';

const uri = s => `data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}`;
export const grain = (o = .035) => uri(`<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="3" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 ${o < 0 ? .95 : .35} 0 0 0 0 ${o < 0 ? .85 : .25} 0 0 0 0 ${o < 0 ? .7 : .15} 0 0 0 ${Math.abs(o)} 0"/></filter><rect width="220" height="220" filter="url(#n)"/></svg>`);
const noise = uri(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"><filter id="n"><feTurbulence type="turbulence" baseFrequency=".035 .09" numOctaves="2" seed="7"/><feColorMatrix type="saturate" values="0"/></filter><rect width="120" height="120" filter="url(#n)"/></svg>`);

export const icon = (size, sheenAt = 74) => `<img class="icon" src="${uri(cloak({ sheenAt }))}" style="width:${size}px;height:${size}px">`;
export const wordmark = (h, fill) => `<svg viewBox="0 0 ${W.w} ${W.h}" style="height:${h}px;width:${(h * W.w / W.h).toFixed(1)}px;display:block;flex:none"><path fill="${fill}" d="${W.d}"/></svg>`;

export function css(t, k = 1) {
  const dark = t === themes.spartan;
  return `
  .scene{position:absolute;inset:0;background:${t.bg} url(${grain(dark ? -.05 : .07)});overflow:hidden;font-family:Inter,monospace;color:${t.text}}
  .wash{position:absolute;inset:0;background:radial-gradient(60% 90% at 72% 46%, ${dark ? 'rgba(224,48,58,.10)' : 'rgba(255,255,255,.75)'}, transparent 70%), radial-gradient(40% 60% at 96% 0%, ${dark ? 'rgba(201,161,91,.07)' : 'rgba(168,130,63,.07)'}, transparent 70%)}
  .feed{position:absolute;display:flex;flex-direction:column;gap:${12 * k}px;-webkit-mask-image:linear-gradient(transparent, #000 18%, #000 80%, transparent)}
  .feed>*{flex:none}.card{position:relative;box-sizing:border-box;border-radius:${14 * k}px;background:${t.surface};border:1px solid ${t.line};padding:${16 * k}px ${18 * k}px;display:flex;gap:${14 * k}px;align-items:flex-start;
    box-shadow:inset 0 1px 0 ${t.highlight}, 0 1px 2px ${t.shadow}, 0 ${8 * k}px ${24 * k}px -${8 * k}px ${t.shadow2}}
  .av{flex:none;width:${30 * k}px;height:${30 * k}px;border-radius:50%;background:linear-gradient(160deg, ${dark ? '#3A2F27' : '#EFE8DC'}, ${dark ? '#261E19' : '#E3DACB'});box-shadow:inset 0 0 0 1px ${t.line}}
  .lines{flex:1;display:flex;flex-direction:column;gap:${8 * k}px;padding-top:${3 * k}px}
  .l{height:${8 * k}px;border-radius:${4 * k}px;background:${t.line}}
  .l.t{height:${10 * k}px;background:${t.text};opacity:.86;border-radius:${5 * k}px}
  .l.m{background:${dark ? '#3A3029' : '#DDD5C8'}}
  .tag{display:flex;gap:${6 * k}px;margin-top:${4 * k}px}
  .tag i{display:block;height:${14 * k}px;width:${46 * k}px;border-radius:${7 * k}px;background:${t.sheen};box-shadow:inset 0 0 0 1px ${dark ? 'rgba(201,161,91,.28)' : 'rgba(168,130,63,.28)'}}
  .slop{background:${t.slop2};border-color:${t.slop};box-shadow:none;filter:saturate(.2)}
  .slop .l{background:${t.slop}}
  .slop .l.t{background:${dark ? '#4A3F37' : '#C9C1B4'};opacity:1}
  .thumb{flex:none;width:${86 * k}px;height:${64 * k}px;border-radius:${8 * k}px;background:url(${noise}) 0 0/${120 * k}px, ${t.slop};opacity:${dark ? .35 : .55};mix-blend-mode:${dark ? 'screen' : 'multiply'}}
  .seam{position:relative;height:${14 * k}px;display:flex;align-items:center;gap:${10 * k}px;padding:0 ${4 * k}px}
  .seam b{flex:none;width:${18 * k}px;height:${6 * k}px;border-radius:${3 * k}px;background:${t.crimson};box-shadow:0 0 ${10 * k}px ${t.halo}}
  .seam s{flex:1;height:1px;background:linear-gradient(90deg, ${t.crimson}, ${dark ? 'rgba(224,48,58,.25)' : 'rgba(179,32,43,.22)'} 70%, transparent)}
  .fold{height:${30 * k}px;overflow:hidden;border-radius:${10 * k}px ${10 * k}px ${4 * k}px ${4 * k}px;opacity:.85;box-shadow:inset 0 -${2 * k}px 0 ${t.crimson}, 0 ${4 * k}px ${14 * k}px -${4 * k}px ${t.halo}}.fold>.card{transform:scaleY(.3);transform-origin:50% 0;height:${100 * k}px}
  .beam{position:absolute;height:${2 * k}px;background:linear-gradient(90deg, #E0303A, #FF6A52 55%, transparent);box-shadow:0 0 ${8 * k}px rgba(255,106,82,.55), 0 0 ${28 * k}px rgba(224,48,58,${dark ? .55 : .35}), 0 0 ${70 * k}px rgba(224,48,58,${dark ? .35 : .18})}
  .beam:before{content:'';position:absolute;left:0;right:0;-webkit-mask-image:linear-gradient(90deg,#000 30%,transparent 85%);top:${-14 * k}px;height:${30 * k}px;background:linear-gradient(180deg, transparent, rgba(255,106,82,${dark ? .10 : .07}) 50%, transparent);}
  .halo{position:absolute;border-radius:50%;background:radial-gradient(closest-side, ${t.halo}, transparent)}
  .iconwrap{position:absolute}
  .iconwrap .icon{display:block;border-radius:23.4%;box-shadow:${dark
    ? `0 0 0 1px rgba(243,233,216,.06), 0 ${20 * k}px ${50 * k}px -${10 * k}px rgba(0,0,0,.7), 0 0 ${80 * k}px rgba(224,48,58,.28)`
    : `0 1px 1px rgba(80,20,20,.10), 0 ${10 * k}px ${22 * k}px -${6 * k}px rgba(120,30,30,.28), 0 ${30 * k}px ${60 * k}px -${20 * k}px rgba(90,40,20,.30)`}}
  .kicker{font:500 ${13 * k}px/1 'JetBrains Mono',monospace;letter-spacing:.14em;text-transform:uppercase;color:${t.bronze}}
  .h{font-weight:620;letter-spacing:-.028em;line-height:1.02;color:${t.text}}
  .h div{white-space:nowrap}.h em{font-style:normal;color:${t.crimson}}
  .meta{font:400 ${14 * k}px/1.4 'JetBrains Mono',monospace;color:${t.muted};display:flex;gap:${14 * k}px;align-items:center}
  .meta i{width:${4 * k}px;height:${4 * k}px;border-radius:50%;background:${t.bronze};display:block}
  `;
}

const real = (n = 2, tag = false, w = [62, 92, 74]) => `<div class="card"><div class="av"></div><div class="lines"><div class="l t" style="width:${w[0]}%"></div>${Array.from({ length: n }, (_, i) => `<div class="l" style="width:${w[i + 1] ?? 80}%"></div>`).join('')}${tag ? '<div class="tag"><i></i><i style="width:34%"></i></div>' : ''}</div></div>`;
const slop = (rows = [96, 88, 94, 70]) => `<div class="card slop"><div class="thumb"></div><div class="lines"><div class="l t" style="width:90%"></div><div class="l t" style="width:72%"></div>${rows.map(w => `<div class="l" style="width:${w}%"></div>`).join('')}</div></div>`;
const seam = () => `<div class="seam"><b></b><s></s></div>`;
const fold = () => `<div class="fold">${slop([92, 80])}</div>`;

export function feed(k = 1) {
  return {
    above: [real(2, true, [58, 94, 70]), slop(), fold()].join(''),
    below: [seam(), real(2, false, [66, 90, 56]), seam(), seam(), real(1, true, [48, 84]), seam(), real(2, false, [70, 86, 62])].join('')
  };
}

export function stage({ t, w, h, feedX, feedW, beamY, iconX, iconSize, k = 1 }) {
  const f = feed(k);
  const visorY = beamY - iconSize * 60.5 / 128;
  return `
    <div class="halo" style="left:${iconX - iconSize * .9}px;top:${beamY - iconSize * 1.4}px;width:${iconSize * 2.8}px;height:${iconSize * 2.8}px"></div>
    <div class="feed" style="left:${feedX}px;width:${feedW}px;top:0;height:${beamY - 9 * k}px;justify-content:flex-end;-webkit-mask-image:linear-gradient(transparent ${Math.max(0, beamY - 300 * k)}px, #000 ${beamY - 90 * k}px)">${f.above}</div>
    <div class="feed" style="left:${feedX}px;width:${feedW}px;top:${beamY + 9 * k}px;bottom:0;-webkit-mask-image:linear-gradient(#000 ${(h - beamY) * .45}px, transparent ${h - beamY - 10 * k}px)">${f.below}</div>
    <div class="beam" style="left:${iconX + iconSize * 104.5 / 128}px;width:${feedX + feedW - iconX - iconSize * .62}px;top:${beamY - k}px"></div>
    <div class="iconwrap" style="left:${iconX}px;top:${visorY}px">${icon(iconSize)}</div>`;
}
