import type { EngineId, EngineStatus, HiddenEntry, ImpactReport, Settings, Stats } from '../shared/types';
import { activeTab, call, hasOrigins, manifestInfo, type TabInfo } from './platform';

export type AnyStatus = EngineStatus | { state: string; detail?: string; progress?: number; model?: string };

export interface PopupState {
  settings: Settings | null;
  stats: Stats | null;
  engine: { active: EngineId; statuses: Partial<Record<EngineId, AnyStatus>> } | null;
  hidden: HiddenEntry[] | null;
  impact: ImpactReport | null;
  tab: TabInfo | null;
  hasAllUrls: boolean;
  hasSite: boolean;
  tabEnabled: boolean;
  version: string;
  matches: string[];
}

export const state: PopupState = {
  settings: null, stats: null, engine: null, hidden: null, impact: null, tab: null,
  hasAllUrls: false, hasSite: false, tabEnabled: false, version: '0.0.0', matches: [],
};

const subs = new Set<() => void>();
export function subscribe(fn: () => void): void { subs.add(fn); }
export function emit(): void { for (const fn of subs) { try { fn(); } catch (e) { console.error(e); } } }

export const isSettings = (x: unknown): x is Settings =>
  !!x && typeof x === 'object' && typeof (x as Settings).mode === 'string' && Array.isArray((x as Settings).pausedDomains);

export function patchSettings(patch: Partial<Settings>): Promise<void> {
  if (state.settings) state.settings = { ...state.settings, ...patch };
  emit();
  return call({ type: 'set-settings', patch }).then((res) => {
    if (isSettings(res)) { state.settings = res; emit(); }
  });
}

export async function loadSettings(): Promise<void> {
  const s = await call({ type: 'get-settings' });
  if (isSettings(s)) { state.settings = s; emit(); }
}

export async function loadStats(): Promise<void> {
  const s = await call({ type: 'get-stats', tabId: state.tab?.id });
  if (s && typeof s.today === 'number') { state.stats = s; emit(); }
}

export async function loadEngine(): Promise<void> {
  const e = await call({ type: 'engine-status' }, 8000);
  if (e && e.statuses && typeof e.active === 'string') { state.engine = e; emit(); }
}

export async function loadHidden(): Promise<void> {
  if (state.tab?.id == null) { state.hidden = []; emit(); return; }
  const r = await call({ type: 'hidden-log', tabId: state.tab.id });
  state.hidden = r && Array.isArray(r.entries) ? r.entries : [];
  emit();
}

export async function loadImpact(): Promise<void> {
  const r = await call({ type: 'get-impact' }, 4000);
  if (r && r.totals && Array.isArray(r.days)) { state.impact = r; emit(); }
}

export function siteOrigin(url: string | undefined): string | null {
  try {
    const u = new URL(url ?? '');
    return u.protocol === 'http:' || u.protocol === 'https:' ? `${u.origin}/*` : null;
  } catch { return null; }
}

export async function loadAll(): Promise<void> {
  const m = manifestInfo();
  state.version = m.version;
  state.matches = m.matches;
  state.tab = await activeTab();
  emit();
  const origin = siteOrigin(state.tab?.url);
  await Promise.all([
    loadSettings(), loadStats(), loadEngine(), loadHidden(), loadImpact(),
    hasOrigins(['<all_urls>']).then((v) => { state.hasAllUrls = v; emit(); }),
    origin ? hasOrigins([origin]).then((v) => { state.hasSite = v; emit(); }) : Promise.resolve(),
  ]);
}
