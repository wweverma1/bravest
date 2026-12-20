import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';

const edge = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
].find(existsSync);

export const root = resolve(import.meta.dirname, '..', '..');
export const brand = join(root, 'brand');
export const fontUrl = f => pathToFileURL(join(root, 'public', 'fonts', f)).href;
export const fontFace = `@font-face{font-family:Inter;src:url(${fontUrl('Inter.woff2')}) format('woff2');font-weight:100 900;font-display:block}@font-face{font-family:'JetBrains Mono';src:url(${fontUrl('JetBrainsMono.woff2')}) format('woff2');font-weight:100 800;font-display:block}`;

let browser;
export async function open() {
  browser ??= await chromium.launch({ executablePath: edge, args: ['--disable-gpu', '--hide-scrollbars', '--font-render-hinting=none'] });
  return browser;
}
export async function close() { await browser?.close(); browser = undefined; }

export async function shoot(html, out, w, h, { transparent = true, scale = 1 } = {}) {
  const b = await open();
  const page = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  const file = join(tmpdir(), `bravest-${process.pid}-${Math.random().toString(36).slice(2)}.html`);
  writeFileSync(file, html);
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(60);
  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out, omitBackground: transparent, clip: { x: 0, y: 0, width: w, height: h }, animations: 'disabled' });
  await page.close();
  return out;
}

export const doc = (body, css = '', bg = 'transparent') => `<!doctype html><html><head><meta charset="utf-8"><style>${fontFace}html,body{margin:0;background:${bg}}${css}</style></head><body>${body}</body></html>`;
