import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { themes, C, cloak } from './marks.mjs';
import { wordmark, grain } from './scene.mjs';
import { shoot, doc, close, root } from './render.mjs';

const u = (...p) => pathToFileURL(join(root, ...p)).href;
const V = themes.vellum, S = themes.spartan;
const uri = s => `data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}`;
const img = (src, st = '') => `<img src="${src}" style="${st}">`;

const swatches = t => [['bg', t === S ? 'Obsidian' : 'Paper'], ['surface', 'Surface'], ['line', 'Line'], ['text', t === S ? 'Bone' : 'Ink'], ['muted', 'Muted'], ['crimson', 'Crimson'], ['bronze', 'Bronze']]
  .map(([k, n]) => `<div class="sw"><i style="background:${t[k]}"></i><b>${n}</b><code>${t[k]}</code></div>`).join('');
const chips = t => `<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:14px">${swatches(t)}</div>`;

const css = `
  body{width:2400px;background:${V.bg} url(${grain(.07)});font-family:Inter,monospace;color:${V.text}}
  .wrap{padding:96px 110px 110px}
  h2{font:500 13px/1 'JetBrains Mono',monospace;letter-spacing:.16em;text-transform:uppercase;color:${V.bronze};margin:0 0 26px}
  section{margin-top:84px}
  .row{display:flex;gap:28px;align-items:flex-end;flex-wrap:wrap}
  .card{background:${V.surface};border:1px solid ${V.line};border-radius:22px;padding:34px;box-shadow:inset 0 1px 0 #fff,0 1px 2px rgba(60,40,20,.05),0 14px 34px -14px rgba(60,40,20,.16)}
  .dark{background:${S.bg} url(${grain(-.05)});border-color:${S.line};color:${S.text};box-shadow:0 14px 34px -14px rgba(20,10,5,.5)}
  .cap{font:400 12px/1.4 'JetBrains Mono',monospace;color:${V.muted};margin-top:12px}
  .dark .cap{color:${S.muted}}
  .px{image-rendering:pixelated}
  .sw{display:flex;flex-direction:column;gap:8px;font-size:14px}
  .sw i{width:100%;height:120px;border-radius:14px;box-shadow:inset 0 0 0 1px rgba(128,110,90,.25)}
  .sw b{font-weight:550;margin-top:6px}.sw code{font:13px 'JetBrains Mono',monospace;opacity:.7}
  .tb{display:flex;gap:14px;align-items:center;padding:10px 16px;border-radius:12px}
  .hl{font-weight:620;letter-spacing:-.028em;line-height:1}
  .grid2{display:grid;grid-template-columns:1fr 1fr;gap:28px}
  .shot{display:block;width:100%;border-radius:14px;box-shadow:0 1px 2px rgba(60,40,20,.06),0 18px 40px -18px rgba(60,40,20,.3)}
`;

const frames = [8, 44, 74, 104].map(x => img(uri(cloak({ sheenAt: x })), 'width:228px;height:228px')).join('');
const ic = (f, s) => img(u('brand', 'out', 'icons', f), `width:${s}px;height:${s}px`);

const body = `<div class="wrap">
  <div style="display:flex;justify-content:space-between;align-items:flex-end">
    <div><div style="display:flex;align-items:center;gap:30px">${img(u('brand', 'logo', 'mark.svg'), 'width:120px;height:120px')}${wordmark(92, V.text)}</div>
    <div class="hl" style="font-size:44px;margin-top:44px">Brave blocks ads. Bravest blocks <span style="color:${V.crimson}">the slop.</span></div></div>
    <div style="font:13px/1.8 'JetBrains Mono',monospace;color:${V.muted};text-align:right">Brand system · round 3<br>Cloak icon · Vellum / Spartan<br>Inter Display · Inter · JetBrains Mono</div>
  </div>

  <section><h2>01 · Mark: Cloak</h2><div class="row">
    <div class="card"><div class="row">${img(u('brand', 'logo', 'mark.svg'), 'width:330px;height:330px')}${img(u('brand', 'logo', 'mark-paused.svg'), 'width:330px;height:330px')}</div><div class="cap">mark.svg · mark-paused.svg</div></div>
    <div class="card"><div class="row" style="gap:18px;margin-bottom:102px">${frames}</div><div class="cap">mark-scan.svg · visor sweep, 3.6s, reduced-motion safe</div></div>
  </div><div class="row" style="margin-top:28px">
    <div class="card"><div class="row" style="gap:40px">${img(u('brand', 'logo', 'mark-ink.svg'), 'height:220px')}</div><div class="cap">mark-ink.svg</div></div>
    <div class="card dark"><div class="row" style="gap:40px">${img(u('brand', 'logo', 'mark-glyph.svg'), 'height:220px')}</div><div class="cap">mark-glyph.svg</div></div>
    <div class="card" style="flex:1"><div class="row" style="gap:30px;align-items:center">${img(u('brand', 'logo', 'mark.svg'), 'width:200px')}${img(u('brand', 'logo', 'mark.svg'), 'width:128px')}${img(u('brand', 'logo', 'mark.svg'), 'width:72px')}${img(u('brand', 'logo', 'mark.svg'), 'width:40px')}${img(u('brand', 'logo', 'mark.svg'), 'width:24px')}${img(u('brand', 'logo', 'mark.svg'), 'width:16px')}</div><div class="cap">vector scale</div></div>
  </div></section>

  <section><h2>02 · Toolbar sizes, hand-hinted</h2><div class="row">
    <div class="card" style="padding:0;overflow:hidden">
      <div class="tb" style="background:#F1F3F4;border-radius:0;padding:18px 26px">${ic('icon-16.png', 16)}${ic('icon-32.png', 32)}${ic('icon-48.png', 48)}${ic('icon-128.png', 128)}<span style="width:24px"></span>${ic('icon-paused-16.png', 16)}${ic('icon-paused-32.png', 32)}${ic('icon-paused-48.png', 48)}${ic('icon-paused-128.png', 128)}</div>
      <div class="tb" style="background:#202124;border-radius:0;padding:18px 26px">${ic('icon-16.png', 16)}${ic('icon-32.png', 32)}${ic('icon-48.png', 48)}${ic('icon-128.png', 128)}<span style="width:24px"></span>${ic('icon-paused-16.png', 16)}${ic('icon-paused-32.png', 32)}${ic('icon-paused-48.png', 48)}${ic('icon-paused-128.png', 128)}</div>
    </div>
    <div class="card"><div class="row" style="gap:20px">${img(u('brand', 'out', 'icons', 'icon-16-x.png'), 'width:268px')}${img(u('brand', 'out', 'icons', 'icon-paused-16-x.png'), 'width:268px')}${img(u('brand', 'out', 'icons', 'icon-32-x.png'), 'width:268px')}${img(u('brand', 'out', 'icons', 'icon-48-x.png'), 'width:268px')}</div><div class="cap">16 · 16 paused · 32 · 48, nearest-neighbour</div></div>
  </div></section>

  <section><h2>03 · Wordmark &amp; lockups</h2><div class="grid2">
    <div class="card" style="padding:60px">${img(u('brand', 'logo', 'lockup-ink.svg'), 'height:96px')}<div style="height:44px"></div>${img(u('brand', 'logo', 'lockup-mono-ink.svg'), 'height:56px')}<span style="display:inline-block;width:40px"></span>${img(u('brand', 'logo', 'wordmark-ink.svg'), 'height:42px')}<div class="cap">lockup-ink · lockup-mono-ink · wordmark-ink</div></div>
    <div class="card dark" style="padding:60px">${img(u('brand', 'logo', 'lockup-bone.svg'), 'height:96px')}<div style="height:44px"></div>${img(u('brand', 'logo', 'lockup-mono-bone.svg'), 'height:56px')}<span style="display:inline-block;width:40px"></span>${img(u('brand', 'logo', 'wordmark-bone.svg'), 'height:42px')}<div class="cap">lockup-bone · lockup-mono-bone · wordmark-bone</div></div>
  </div></section>

  <section><h2>04 · Themes: day &amp; night, mirrored roles</h2><div class="grid2">
    <div class="card"><div style="font-size:30px;font-weight:620;letter-spacing:-.02em;margin-bottom:22px">Vellum <span style="font:400 14px 'JetBrains Mono';color:${V.muted};letter-spacing:0">day</span></div>${chips(V)}</div>
    <div class="card dark"><div style="font-size:30px;font-weight:620;letter-spacing:-.02em;margin-bottom:22px">Spartan <span style="font:400 14px 'JetBrains Mono';color:${S.muted};letter-spacing:0">night</span></div>${chips(S)}</div>
  </div><div class="grid2" style="margin-top:28px">
    <div class="card"><div class="hl" style="font-size:64px">Quiet after the noise.</div><div style="font-size:19px;line-height:1.55;color:${V.muted};margin-top:18px;max-width:780px">Inter Display for headlines, Inter for interface text, JetBrains Mono for numbers and labels. <span style="font-weight:700;color:${V.text}">Bold 700</span> · <span style="font-weight:400">Regular 400</span> · <span style="font-weight:300">Light 300</span></div><div style="font:500 34px 'JetBrains Mono',monospace;margin-top:22px;font-variant-numeric:tabular-nums;color:${V.crimson}">1,284 <span style="color:${V.muted};font-size:15px;letter-spacing:.12em">COLLAPSED TODAY</span></div></div>
    <div class="card dark"><div class="hl" style="font-size:64px">Quiet after the noise.</div><div style="font-size:19px;line-height:1.55;color:${S.muted};margin-top:18px;max-width:780px">Same scene at night: paper becomes obsidian, ink becomes bone, shadows become warm glows. <span style="font-weight:700;color:${S.text}">Bold 700</span> · <span style="font-weight:400">Regular 400</span> · <span style="font-weight:300">Light 300</span></div><div style="font:500 34px 'JetBrains Mono',monospace;margin-top:22px;color:${S.crimson};text-shadow:0 0 18px rgba(224,48,58,.45)">1,284 <span style="color:${S.muted};font-size:15px;letter-spacing:.12em;text-shadow:none">COLLAPSED TODAY</span></div></div>
  </div></section>

  <section><h2>05 · README hero, day &amp; night</h2>
    ${img(u('brand', 'out', 'readme-hero-vellum.png'), 'width:100%;display:block;border-radius:14px;box-shadow:0 18px 40px -18px rgba(60,40,20,.3)')}
    <div style="height:28px"></div>
    ${img(u('brand', 'out', 'readme-hero-spartan.png'), 'width:100%;display:block;border-radius:14px;box-shadow:0 18px 40px -18px rgba(20,10,5,.5)')}
  </section>

  <section><h2>06 · Store &amp; social</h2><div style="display:grid;grid-template-columns:1400fr 1280fr;gap:28px;align-items:start">
    <div><img class="shot" src="${u('brand', 'out', 'marquee-1400x560.png')}"><div class="cap">marquee 1400×560</div></div>
    <div><img class="shot" src="${u('brand', 'out', 'social-preview-1280x640.png')}"><div class="cap">GitHub social preview 1280×640</div></div>
  </div><div style="display:grid;grid-template-columns:440px 220px 168px 1fr;gap:28px;margin-top:28px;align-items:start">
    <div><img class="shot" style="width:440px" src="${u('brand', 'out', 'promo-small-440x280.png')}"><div class="cap">small promo 440×280</div></div>
    <div><img class="shot" style="width:220px" src="${u('brand', 'out', 'promo-small-440x280.png')}"><div class="cap">at half size</div></div>
    <div class="card" style="padding:20px">${img(u('brand', 'out', 'store-icon-128.png'), 'width:128px;height:128px;background:repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/16px 16px;display:block')}<div class="cap">store icon<br>96 + 16 pad</div></div>
    <div><img class="shot" src="${u('brand', 'out', 'social-preview-spartan-1280x640.png')}"><div class="cap">social preview, Spartan</div></div>
  </div></section>

  <section><h2>07 · Illustrations</h2><div class="row" style="align-items:stretch">
    ${['empty-state', 'engine-off', 'audit-complete'].map(f => `<div class="card" style="padding:24px">${img(u('public', 'assets', 'illustrations', f + '.svg'), 'height:400px;display:block')}<div class="cap">${f}.svg</div></div>`).join('')}
  </div><div class="row" style="margin-top:28px;align-items:center">
    ${['100', '1000', '10000'].map(n => `<div style="text-align:center">${img(u('public', 'assets', 'illustrations', `medal-${n}.svg`), 'width:330px;display:block')}<div class="cap">medal-${n}.svg</div></div>`).join('')}
    <div class="card dark" style="display:flex;gap:30px;align-items:center;flex:1;justify-content:center;align-self:stretch">${['100', '1000', '10000'].map(n => img(u('public', 'assets', 'illustrations', `medal-${n}.svg`), 'width:96px')).join('')}${['100', '1000', '10000'].map(n => img(u('public', 'assets', 'illustrations', `medal-${n}.svg`), 'width:32px')).join('')}</div>
  </div><div class="card dark" style="margin-top:28px;display:flex;justify-content:space-between;align-items:center;padding:30px 40px">
    ${['empty-state', 'engine-off', 'audit-complete'].map(f => img(u('public', 'assets', 'illustrations', f + '-spartan.svg'), 'height:300px')).join('')}
    <div style="display:flex;gap:18px">${['100', '1000', '10000'].map(n => img(u('public', 'assets', 'illustrations', `medal-${n}-spartan.svg`), 'width:120px')).join('')}</div>
  </div><div class="cap">*-spartan.svg</div></section>
</div>`;

export async function build() {
  const html = doc(body, css, V.bg);
  const file = join(root, 'brand', 'sheet.png');
  const b = await (await import('./render.mjs')).open();
  const page = await b.newPage({ viewport: { width: 2400, height: 1000 }, deviceScaleFactor: 1 });
  const tmp = join(root, 'brand', 'out', 'sheet.html');
  (await import('node:fs')).writeFileSync(tmp, html);
  await page.goto(pathToFileURL(tmp).href);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  await page.screenshot({ path: file, fullPage: true });
  await page.close();
  (await import('node:fs')).unlinkSync(tmp);
}

if (import.meta.main) { await build(); await close(); console.log('sheet ok'); }
