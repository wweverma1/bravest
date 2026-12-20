import type { Settings } from '../shared/types';
import { mountContribute } from './contribute';
import { demoParams } from './demo';
import { $ } from './dom';
import { loadModels, mountEngine } from './engine';
import { isDemo, onStorageChange } from './platform';
import { mountReview } from './review';
import { mountShield } from './shield';
import { loadAll, loadEngine, loadHidden, loadSettings, loadStats, patchSettings, state, subscribe } from './state';
import { mountTabs, onTabChange, selectTab } from './tabs';

type Theme = Settings['theme'];

export function applyTheme(t: Theme | undefined | null): void {
  const root = document.documentElement;
  if (t === 'dark' || t === 'light') root.dataset.theme = t; else delete root.dataset.theme;
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="theme"]')) r.checked = r.value === (t ?? 'system');
  try { localStorage.setItem('bravest-theme', t ?? 'system'); } catch { void 0; }
}

function cachedTheme(): Theme | null {
  try { return localStorage.getItem('bravest-theme') as Theme | null; } catch { return null; }
}

let refreshTimer: ReturnType<typeof setTimeout> | undefined;
export function scheduleRefresh(): void {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => { void loadSettings(); void loadStats(); void loadHidden(); }, 250);
}

export async function mount(): Promise<void> {
  const demo = isDemo();
  const q = demo ? demoParams() : null;
  applyTheme((q?.get('theme') as Theme | null) ?? cachedTheme());

  mountShield(() => selectTab('engine', true));
  mountReview();
  mountEngine();
  mountContribute();

  let modelsLoaded = false;
  onTabChange((t) => {
    if (t === 'engine') {
      void loadEngine();
      if (!modelsLoaded) { modelsLoaded = true; void loadModels(); }
    }
  });
  let initialTab: string | null = q?.get('tab') ?? null;
  try { initialTab ??= sessionStorage.getItem('bravest-tab'); } catch { void 0; }
  mountTabs(initialTab);

  $('theme-seg').addEventListener('change', (e) => {
    const t = (e.target as HTMLInputElement).value as Theme;
    applyTheme(t);
    void patchSettings({ theme: t });
  });

  let lastTheme: Theme | undefined;
  subscribe(() => {
    const t = state.settings?.theme;
    if (t && t !== lastTheme && !q?.get('theme')) { lastTheme = t; applyTheme(t); }
  });

  onStorageChange(scheduleRefresh);
  if (q?.get('full')) $('app').style.maxHeight = 'none';
  if (q?.get('review') === 'open') ($('review') as HTMLDetailsElement).open = true;
  const ready = () => { $('app').dataset.ready = '1'; };
  const readyTimer = setTimeout(ready, 600);
  await loadAll();
  clearTimeout(readyTimer);
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(ready)); else ready();
}
