import { domainMatches } from '../shared/settings';
import type { PageStats, Settings } from '../shared/types';
import { helmet, setPaused, setScan } from '../ui/helmet';
import { odometer } from '../ui/odometer';
import { adaptReport, applyProvider, isOneClick, SHORT_NAME, type ProviderOption } from '../ui/providers';
import { coverageFor, siteKey } from './coverage';
import { demoParams } from './demo';
import { $, setSwitch, setText } from './dom';
import { fmtInt, platformOf } from './format';
import { call, callRaw, copyText, isDemo, openUrl, onStorageChange, openDashboard, requestOrigins, tabSend } from './platform';
import { emit, loadAll, loadEngine, loadHidden, loadPage, loadSettings, loadStats, patchSettings, siteOrigin, state, subscribe } from './state';

type Theme = Settings['theme'];

export const normTheme = (t: unknown): Theme => (t === 'spartan' ? 'spartan' : 'vellum');

export function applyTheme(t: Theme | undefined | null): void {
  const theme = normTheme(t);
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('bravest-theme', theme); } catch { void 0; }
}

function cachedTheme(): Theme | null {
  try { return localStorage.getItem('bravest-theme') as Theme | null; } catch { return null; }
}

export function weekCountFor(key: string | null): number {
  const imp = state.impact;
  if (!imp || !key) return 0;
  const plat = platformOf(key);
  const since = new Date(Date.now() - 6 * 86400000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const from = `${since.getFullYear()}-${pad(since.getMonth() + 1)}-${pad(since.getDate())}`;
  return imp.days.filter((d) => d.day >= from).reduce((sum, d) => sum + (d.byPlatform[plat] ?? d.byPlatform[key] ?? 0), 0);
}

export function heroCopy(today: number | null): { num: number | null; words: string } {
  if (today == null) return { num: null, words: '' };
  if (today <= 0) return { num: null, words: 'All clear on this page' };
  return { num: today, words: 'kept out today' };
}

let best: ProviderOption | null = null;

export function oneClick(o: ProviderOption | null): ProviderOption | null {
  return isOneClick(o) ? o : null;
}

export function fmtSeconds(ms: number): string {
  if (ms < 100) return '0.1s';
  const s = ms / 1000;
  if (s >= 10) return `${Math.round(s)}s`;
  return `${s.toFixed(1).replace(/\.0$/, '')}s`;
}

export const SNIPPET_MAX = 110;

export function shortQuote(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > SNIPPET_MAX ? `${t.slice(0, SNIPPET_MAX).trimEnd()}…` : t;
}

export function pageCopy(page: PageStats | null, asked: boolean): string {
  if (!asked) return '';
  if (!page) return 'Reload this page to start checking.';
  if (page.checked === 0) return 'Watching. Scroll to load posts.';
  return `Checked ${fmtInt(page.checked)} ${page.checked === 1 ? 'post' : 'posts'} here`;
}

export interface AiLine { text: string; cta: string; tone: string; time?: string; sub?: string }

export function aiCopy(active: string | null | undefined, o: ProviderOption | null = null, page: PageStats | null = null): AiLine {
  if (!active) return { text: 'Checking…', cta: '', tone: 'wait' };
  if (active === 'layer1') {
    const quick = oneClick(o);
    return { text: 'Basic shield', cta: quick ? `Use ${SHORT_NAME[quick.provider] ?? quick.title} →` : 'Add AI helper →', tone: 'off' };
  }
  if (page?.last) {
    return { text: 'Last checked', cta: '', tone: 'ok', time: fmtSeconds(page.last.ms), sub: page.last.text ? `“${shortQuote(page.last.text)}”` : '' };
  }
  if (page && page.asked > 0) return { text: 'AI is reading a post…', cta: '', tone: 'wait' };
  return { text: 'AI helper is on', cta: '', tone: 'ok' };
}

export function render(): void {
  const s = state.settings;
  const enabled = s?.enabled ?? true;
  $('app').dataset.off = String(!enabled);

  const hero = heroCopy(state.stats ? state.stats.today : null);
  const num = $('hero-num');
  if (state.stats) {
    if (hero.num == null) { num.replaceChildren(); delete num.dataset.v; } else odometer(num, hero.num);
    setText($('hero-words'), hero.words);
    $('hero').dataset.clear = String(hero.num == null);
  }

  const url = state.tab?.url;
  const key = siteKey(url);
  const cov = state.tab ? coverageFor(url, state.matches, state.hasAllUrls || state.hasSite) : null;
  const toggle = $<HTMLButtonElement>('site-toggle');
  const paused = !!(s && key && domainMatches(key, s.pausedDomains));
  const covered = cov === 'static' || cov === 'all' || (cov === 'none' && state.tabEnabled);
  const needsProtect = cov === 'none' && !state.tabEnabled && enabled;
  $('protect-wrap').hidden = !needsProtect;
  toggle.hidden = needsProtect;
  toggle.disabled = !s || cov === 'restricted' || !state.tab;
  const on = enabled && !paused && covered;
  setSwitch(toggle, on);
  let label = 'Checking this page…';
  let sub = '';
  if (cov === 'restricted') { label = 'Resting on this page'; sub = 'Browser pages are off-limits.'; }
  else if (s && !enabled) { label = 'Off everywhere'; sub = 'Tap to turn it back on.'; }
  else if (key && paused) label = `Paused on ${key}`;
  else if (key && covered) {
    label = `On for ${key}`;
    sub = [pageCopy(state.page, state.pageAsked), cov === 'none' ? 'Just for this visit' : ''].filter(Boolean).join(' · ');
  }
  setText($('site-label'), label);
  setText($('site-sub'), sub);
  if (needsProtect && key) setText($('protect-text'), `Bravest isn't on ${key} yet.`);

  const note = $('site-note');
  const week = paused ? weekCountFor(key) : 0;
  note.hidden = !(paused && week > 0);
  if (!note.hidden) setText(note, `Bravest kept ${fmtInt(week)} ${week === 1 ? 'thing' : 'things'} out of here this week.`);

  const logo = document.querySelector('#logo .helmet');
  setPaused(logo, !!s && cov !== 'restricted' && !needsProtect && !on);
  if (state.engine && logo?.classList.contains('scan-loop')) setScan(logo, 'once');

  const ai = aiCopy(state.engine?.active, best, on ? state.page : null);
  setText($('engine-text'), ai.text);
  setText($('engine-cta'), ai.cta);
  setText($('engine-time'), ai.time ?? '');
  setText($('engine-sub'), ai.sub ?? '');
  $('engine-line').querySelector('.dot')!.setAttribute('data-tone', ai.tone);

  const n = state.hidden?.length ?? 0;
  $('review-link').hidden = n === 0;
  setText($('review-count'), String(n));
}

function toggleSite(): void {
  const s = state.settings;
  if (!s) return;
  if (!s.enabled) { void patchSettings({ enabled: true }); return; }
  const key = siteKey(state.tab?.url);
  if (!key) return;
  const paused = domainMatches(key, s.pausedDomains);
  void patchSettings({ pausedDomains: paused ? s.pausedDomains.filter((d) => !domainMatches(key, [d])) : [...s.pausedDomains, key] });
}

function protect(): void {
  const origin = siteOrigin(state.tab?.url);
  const btn = $<HTMLButtonElement>('protect');
  if (!origin) return;
  const granted = requestOrigins([origin]);
  btn.disabled = true;
  void granted.then(async (ok) => {
    btn.disabled = false;
    if (!ok) { setText($('protect-text'), 'No problem. Bravest stays off this site.'); return; }
    state.hasSite = true;
    emit();
    if (state.tab?.id != null) {
      const res = await call({ type: 'enable-tab', tabId: state.tab.id });
      if (res?.ok) { state.tabEnabled = true; emit(); }
    }
  });
}

let refreshTimer: ReturnType<typeof setTimeout> | undefined;
export function scheduleRefresh(): void {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => { void loadSettings(); void loadStats(); void loadHidden(); }, 250);
}

const closeSoon = () => { if (!isDemo()) setTimeout(() => window.close(), 50); };

export async function mount(): Promise<void> {
  const q = isDemo() ? demoParams() : null;
  const forced = q?.get('theme');
  applyTheme((forced as Theme | null) ?? cachedTheme());
  $('logo').replaceChildren(helmet({ size: 32, scan: 'loop' }));

  $('site-toggle').addEventListener('click', toggleSite);
  $('protect').addEventListener('click', protect);
  $('open-settings').addEventListener('click', (e) => { e.preventDefault(); openDashboard(); closeSoon(); });
  $('engine-line').addEventListener('click', (e) => {
    e.preventDefault();
    const quick = state.engine?.active === 'layer1' ? oneClick(best) : null;
    if (!quick) { openDashboard('ai'); closeSoon(); return; }
    setText($('engine-cta'), 'Connecting…');
    void applyProvider(quick, {
      requestOrigins, patchSettings, openUrl, copy: copyText,
      send: (m, ms) => callRaw(m, ms),
    }).then(async (r) => {
      if (!r.ok) { setText($('engine-text'), r.message); return; }
      best = null;
      await loadEngine();
    });
  });
  $('review-link').addEventListener('click', async () => {
    if (await tabSend(state.tab?.id, { type: 'open-review' })) closeSoon();
  });

  let lastTheme: Theme | undefined;
  subscribe(() => {
    const t = state.settings?.theme;
    if (t && t !== lastTheme && !forced) { lastTheme = t; applyTheme(t); }
  });
  subscribe(render);
  render();
  onStorageChange(scheduleRefresh);
  const ready = () => { $('app').dataset.ready = '1'; };
  const readyTimer = setTimeout(ready, 600);
  await loadAll();
  clearTimeout(readyTimer);
  const root = $('app');
  const poll = setInterval(() => {
    if (document.getElementById('app') !== root) { clearInterval(poll); return; }
    void loadPage();
  }, 1500);
  if (state.engine?.active === 'layer1') {
    best = adaptReport(await callRaw({ type: 'detect-providers' }, 3000)).options[0] ?? null;
    render();
  }
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(ready)); else ready();
}
