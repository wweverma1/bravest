import type { Settings } from '../shared/types';

export const MENU_MARK_DOMAIN = 'bravest-mark-domain';
export const MENU_PAUSE_SITE = 'bravest-pause-site';

export function createContextMenus(): void {
  const menus = (globalThis as { chrome?: typeof chrome }).chrome?.contextMenus;
  if (!menus) return;
  menus.removeAll(() => {
    menus.create({ id: MENU_MARK_DOMAIN, title: "Bravest: mark this page's domain as slop", contexts: ['page', 'link'] });
    menus.create({ id: MENU_PAUSE_SITE, title: 'Pause Bravest on this site', contexts: ['page'] });
  });
}

export function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

export function menuPatch(menuItemId: string | number, url: string | undefined, s: Settings): Partial<Settings> | null {
  const host = hostOf(url);
  if (!host) return null;
  if (menuItemId === MENU_MARK_DOMAIN) {
    return s.blockedDomains.includes(host) ? null : { blockedDomains: [...s.blockedDomains, host] };
  }
  if (menuItemId === MENU_PAUSE_SITE) {
    return s.pausedDomains.includes(host) ? null : { pausedDomains: [...s.pausedDomains, host] };
  }
  return null;
}
