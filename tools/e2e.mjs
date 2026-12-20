import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const dist = path.join(root, 'dist');
const outDir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(os.tmpdir(), 'bravest-e2e');
fs.mkdirSync(outDir, { recursive: true });

const browserCandidates = [
  process.env.BRAVEST_BROWSER,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/chromium',
  '/usr/bin/google-chrome',
].filter(Boolean);
const executablePath = browserCandidates.find((p) => fs.existsSync(p));
if (!executablePath) throw new Error('No Chromium-based browser found; set BRAVEST_BROWSER');

const sites = [
  { name: 'linkedin', url: 'https://www.linkedin.com/feed/', fixture: 'linkedin.html' },
  { name: 'x', url: 'https://x.com/home', fixture: 'x.html' },
  { name: 'reddit', url: 'https://www.reddit.com/r/test/', fixture: 'reddit.html' },
  { name: 'youtube', url: 'https://www.youtube.com/', fixture: 'youtube.html' },
  { name: 'google', url: 'https://www.google.com/search?q=best+laptops', fixture: 'google.html' },
  { name: 'medium', url: 'https://medium.com/', fixture: 'medium.html' },
];

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bravest-profile-'));
const context = await chromium.launchPersistentContext(profile, {
  executablePath,
  headless: false,
  args: ['--headless=new', `--disable-extensions-except=${dist}`, `--load-extension=${dist}`, '--no-first-run'],
  viewport: { width: 1280, height: 900 },
});

const BROWSER_INJECTED_ERRORS = [/ReferenceError: google is not defined/];
const failures = [];
const workerErrors = [];
let worker = context.serviceWorkers()[0];
if (!worker) worker = await context.waitForEvent('serviceworker', { timeout: 15000 });
worker.on('console', (m) => { if (m.type() === 'error') workerErrors.push(m.text()); });
const extensionId = new URL(worker.url()).host;
console.log(`extension ${extensionId} loaded in ${path.basename(executablePath)}`);

for (const site of sites) {
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => { const text = String(e); if (!BROWSER_INJECTED_ERRORS.some((re) => re.test(text))) pageErrors.push(text); });
  const html = fs.readFileSync(path.join(root, 'tests/fixtures/dom', site.fixture), 'utf8');
  await page.route('**/*', (route) => {
    const req = route.request();
    if (req.resourceType() === 'document') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html });
    return route.fulfill({ status: 204, body: '' });
  });
  await page.goto(site.url);
  await page.waitForTimeout(2500);
  const result = await page.evaluate(() => ({
    stubs: document.querySelectorAll('bravest-stub').length,
    treated: document.querySelectorAll('[data-bravest-treat]').length,
    scanned: document.querySelectorAll('[data-bravest-hash]').length,
  }));
  await page.screenshot({ path: path.join(outDir, `${site.name}.png`), fullPage: true });
  console.log(`${site.name.padEnd(9)} scanned=${result.scanned} treated=${result.treated} stubs=${result.stubs} errors=${pageErrors.length}`);
  if (pageErrors.length) failures.push(`${site.name}: ${pageErrors.join(' | ')}`);
  await page.close();
}

const popup = await context.newPage();
const popupErrors = [];
popup.on('pageerror', (e) => popupErrors.push(String(e)));
popup.on('console', (m) => { if (m.type() === 'error') popupErrors.push(m.text()); });
await popup.setViewportSize({ width: 380, height: 640 });
await popup.goto(`chrome-extension://${extensionId}/popup.html`);
await popup.waitForTimeout(1500);
await popup.screenshot({ path: path.join(outDir, 'popup.png') });
console.log(`popup     errors=${popupErrors.length}`);
if (popupErrors.length) failures.push(`popup: ${popupErrors.join(' | ')}`);
if (workerErrors.length) failures.push(`service worker: ${workerErrors.join(' | ')}`);

await context.close();
fs.rmSync(profile, { recursive: true, force: true });
console.log(`screenshots in ${outDir}`);
if (failures.length) {
  console.error('FAILURES:\n' + failures.join('\n'));
  process.exit(1);
}
console.log('E2E PASS');
