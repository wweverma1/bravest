import type { EngineId, EngineStatus, HiddenEntry, ResponseMap, Settings, Stats } from '../shared/types';
import { activeTab, call, hasOrigins, manifestInfo, type TabInfo } from './platform';

export type AnyStatus = EngineStatus | { state: string; detail?: string; progress?: number; model?: string };

export interface PopupState {
  settings: Settings | null;
  stats: Stats | null;
  engine: { active: EngineId; statuses: Partial<Record<EngineId, AnyStatus>> } | null;
  rules: ResponseMap['get-rules-info'] | null;
  hidden: HiddenEntry[] | null;
  tab: TabInfo | null;
  hasAllUrls: boolean;
  tabEnabled: boolean;
  version: string;
  matches: string[];
}

export const state: PopupState = {
  settings: null, stats: null, engine: null, rules: null, hidden: null, tab: null,
  hasAllUrls: false, tabEnabled: false, version: '0.0.0', matches: [],
};

const subs = new Set<() => void>();
export function subscribe(fn: () => void): void { subs.add(fn); }
export function emit(): void { for (const fn of subs) { try { fn(); } catch (e) { console.error(e); } } }

const isSettings = (x: unknown): x is Settings =>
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

export async function loadRules(): Promise<void> {
  const r = await call({ type: 'get-rules-info' });
  if (r && typeof r.version === 'string') { state.rules = r; emit(); }
}

export async function loadHidden(): Promise<void> {
  if (state.tab?.id == null) { state.hidden = []; emit(); return; }
  const r = await call({ type: 'hidden-log', tabId: state.tab.id });
  state.hidden = r && Array.isArray(r.entries) ? r.entries : [];
  emit();
}

export async function loadAll(): Promise<void> {
  const m = manifestInfo();
  state.version = m.version;
  state.matches = m.matches;
  state.tab = await activeTab();
  emit();
  await Promise.all([
    loadSettings(), loadStats(), loadEngine(), loadRules(), loadHidden(),
    hasOrigins(['<all_urls>']).then((v) => { state.hasAllUrls = v; emit(); }),
  ]);
}
