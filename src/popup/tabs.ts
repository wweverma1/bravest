import { $ } from './dom';

export const TAB_IDS = ['shield', 'engine', 'contribute'] as const;
export type TabId = (typeof TAB_IDS)[number];

const listeners: ((t: TabId) => void)[] = [];
export function onTabChange(fn: (t: TabId) => void): void { listeners.push(fn); }

export function selectTab(id: TabId, focus = false): void {
  TAB_IDS.forEach((t, i) => {
    const tab = $(`tab-${t}`);
    const on = t === id;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    $(`panel-${t}`).hidden = !on;
    if (on) {
      (document.querySelector('.tab-ink') as HTMLElement | null)?.style.setProperty('transform', `translateX(${i * 100}%)`);
      if (focus) tab.focus();
    }
  });
  try { sessionStorage.setItem('bravest-tab', id); } catch { void 0; }
  for (const fn of listeners) fn(id);
}

export function mountTabs(initial?: string | null): void {
  const list = document.querySelector<HTMLElement>('[role="tablist"]')!;
  list.addEventListener('click', (e) => {
    const t = (e.target as HTMLElement).closest('[role="tab"]');
    if (t) selectTab(t.id.replace('tab-', '') as TabId);
  });
  list.addEventListener('keydown', (e) => {
    const cur = TAB_IDS.findIndex((t) => $(`tab-${t}`).getAttribute('aria-selected') === 'true');
    let next = -1;
    if (e.key === 'ArrowRight') next = (cur + 1) % TAB_IDS.length;
    else if (e.key === 'ArrowLeft') next = (cur - 1 + TAB_IDS.length) % TAB_IDS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TAB_IDS.length - 1;
    if (next < 0) return;
    e.preventDefault();
    selectTab(TAB_IDS[next], true);
  });
  const want = TAB_IDS.find((t) => t === initial) ?? 'shield';
  selectTab(want);
}
