import { $, setText } from '../popup/dom';
import { demoParams } from '../popup/demo';
import { call, isDemo, manifestInfo, onStorageChange } from '../popup/platform';
import { loadEngine, loadImpact, loadSettings, state, subscribe } from '../popup/state';
import { helmet } from '../ui/helmet';
import { detectProviders, loadModels, mountAi } from './ai';
import { mountImpact, renderImpact, renderMedals } from './impact';
import { applyTheme, mountPrefs } from './prefs';

const SECTIONS = ['impact', 'strict', 'ai', 'look', 'community', 'privacy'];

function cachedTheme(): string | null {
  try { return localStorage.getItem('bravest-theme'); } catch { return null; }
}

function spy(): void {
  const links = [...document.querySelectorAll<HTMLAnchorElement>('#snav a')];
  const mark = (id: string) => { for (const a of links) { if (a.dataset.sec === id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); } };
  mark(location.hash.slice(1) || 'impact');
  if (typeof IntersectionObserver !== 'function') return;
  const io = new IntersectionObserver((entries) => {
    const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
    if (vis) mark(vis.target.id);
  }, { rootMargin: '-20% 0px -60% 0px' });
  for (const id of SECTIONS) { const el = document.getElementById(id); if (el) io.observe(el); }
}

async function loadRules(): Promise<void> {
  const r = await call({ type: 'get-rules-info' });
  if (r && typeof r.version === 'string') setText($('rules-version'), r.version);
}

export async function mount(): Promise<void> {
  const q = isDemo() ? demoParams() : null;
  const forced = q?.get('theme');
  applyTheme(forced ?? cachedTheme());
  $('mast-logo').replaceChildren(helmet({ size: 48, scan: 'once' }));
  state.version = manifestInfo().version;
  setText($('version'), `v${state.version}`);

  mountImpact();
  mountPrefs({ onTheme: () => void 0 });
  mountAi();

  let lastTheme: string | undefined;
  subscribe(() => {
    const t = state.settings?.theme;
    if (t && t !== lastTheme && !forced) { lastTheme = t; applyTheme(t); }
  });
  spy();
  onStorageChange(() => { void loadSettings(); void loadEngine(); });

  if (q?.get('advanced') === 'open') ($('advanced') as HTMLDetailsElement).open = true;
  await Promise.all([loadSettings(), loadEngine(), loadImpact(), loadRules()]);
  void loadModels();
  void detectProviders();
  renderImpact();
  if (state.impact) {
    const c = Number(q?.get('celebrate'));
    if (c) { try { localStorage.setItem('bravest-medals-seen', JSON.stringify(state.impact.milestones.map((m) => m.at).filter((at) => at !== c))); } catch { void 0; } }
    renderMedals(state.impact, c || null);
  } else {
    setText($('imp-total'), '0');
    setText($('plat-say'), 'Nothing yet. Go browse!');
  }
  const hash = location.hash.slice(1);
  if (hash === 'audit') document.getElementById('audit-start')?.click();
  else if (SECTIONS.includes(hash)) document.getElementById(hash)?.scrollIntoView?.();
  document.documentElement.dataset.ready = '1';
}
