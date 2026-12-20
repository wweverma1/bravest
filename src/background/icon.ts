import type { Settings } from '../shared/types';
import { domainMatches } from '../shared/settings';

export type IconState = 'normal' | 'paused' | 'scanning';

export const HELMET_PATH =
  'M64 12C39 12 20 31 20 58v48c0 4 3 7 7 7h19l3.6-26h28.8l3.6 26h19c4 0 7-3 7-7V58c0-27-19-46-44-46z';
export const VISOR_PATH = 'M31 53h66a7.5 7.5 0 0 1 0 15H74l-1.9 12h-16.2L54 68H31a7.5 7.5 0 0 1 0-15z';
export const ICON_SIZES = [16, 32] as const;
export const SCAN_FRAMES = 8;
export const SCAN_FRAME_MS = 125;
export const SCAN_MIN_GAP_MS = 3000;

export const PALETTES: Record<'normal' | 'paused', { tile: string; helmet: string; visor: string }> = {
  normal: { tile: '#B3202B', helmet: '#0E0B0A', visor: '#F3E9D8' },
  paused: { tile: '#5C6270', helmet: '#0E0B0A', visor: '#9AA0AC' },
};

export function iconState(input: { enabled: boolean; paused: boolean; scanning: boolean }): IconState {
  if (!input.enabled || input.paused) return 'paused';
  return input.scanning ? 'scanning' : 'normal';
}

export function isHostPaused(settings: Pick<Settings, 'enabled' | 'pausedDomains'>, host: string | null | undefined): boolean {
  if (!settings.enabled) return true;
  return !!host && domainMatches(host, settings.pausedDomains);
}

export function canRenderIcons(scope: object = globalThis): boolean {
  const g = scope as { OffscreenCanvas?: unknown; Path2D?: unknown };
  return typeof g.OffscreenCanvas === 'function' && typeof g.Path2D === 'function';
}

type Ctx = OffscreenCanvasRenderingContext2D;

function roundedTile(ctx: Ctx, r: number): void {
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.arcTo(128, 0, 128, 128, r);
  ctx.arcTo(128, 128, 0, 128, r);
  ctx.arcTo(0, 128, 0, 0, r);
  ctx.arcTo(0, 0, 128, 0, r);
  ctx.closePath();
}

export function sheenCenter(frame: number, frames = SCAN_FRAMES): number {
  const t = frames <= 1 ? 0.5 : Math.max(0, Math.min(1, frame / (frames - 1)));
  return 14 + t * 100;
}

export function renderIcon(state: IconState, size: number, frame = 0): ImageData | null {
  if (!canRenderIcons()) return null;
  try {
    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const palette = PALETTES[state === 'paused' ? 'paused' : 'normal'];
    ctx.scale(size / 128, size / 128);
    roundedTile(ctx, 30);
    ctx.fillStyle = palette.tile;
    ctx.fill();
    ctx.fillStyle = palette.helmet;
    ctx.fill(new Path2D(HELMET_PATH));
    const visor = new Path2D(VISOR_PATH);
    ctx.fillStyle = palette.visor;
    ctx.fill(visor);
    if (state === 'scanning') {
      const cx = sheenCenter(frame);
      const band = 22;
      ctx.save();
      ctx.clip(visor);
      const g = ctx.createLinearGradient(cx - band, 0, cx + band, 0);
      g.addColorStop(0, 'rgba(255,246,229,0)');
      g.addColorStop(0.35, 'rgba(255,246,229,0.85)');
      g.addColorStop(0.5, 'rgba(255,255,255,1)');
      g.addColorStop(0.65, 'rgba(255,246,229,0.85)');
      g.addColorStop(1, 'rgba(255,246,229,0)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = g;
      ctx.fillRect(cx - band, 40, band * 2, 50);
      ctx.restore();
    }
    return ctx.getImageData(0, 0, size, size);
  } catch {
    return null;
  }
}

const imageCache = new Map<string, Record<number, ImageData> | null>();

export function iconImages(state: IconState, frame = 0): Record<number, ImageData> | null {
  const key = `${state}:${state === 'scanning' ? frame : 0}`;
  if (imageCache.has(key)) return imageCache.get(key)!;
  const out: Record<number, ImageData> = {};
  for (const size of ICON_SIZES) {
    const img = renderIcon(state, size, frame);
    if (!img) {
      imageCache.set(key, null);
      return null;
    }
    out[size] = img;
  }
  imageCache.set(key, out);
  return out;
}

export interface IconControllerDeps {
  getSettings(): Promise<Pick<Settings, 'enabled' | 'pausedDomains'>>;
  setIcon(details: { tabId?: number; imageData: Record<number, ImageData> }): Promise<void>;
  images?(state: IconState, frame: number): Record<number, ImageData> | null;
  now?(): number;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(t: unknown): void;
  loadHosts?(): Promise<Record<string, string>>;
  saveHosts?(hosts: Record<string, string>): Promise<void>;
}

interface TabScan {
  busy: number;
  lastSweep: number;
  sweeping: boolean;
  next?: unknown;
}

export function createIconController(deps: IconControllerDeps) {
  const images = deps.images ?? iconImages;
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>));
  const hosts = new Map<number, string>();
  const applied = new Map<number | 'global', string>();
  const scans = new Map<number, TabScan>();
  let restored: Promise<void> | null = null;

  function restore(): Promise<void> {
    restored ??= (async () => {
      try {
        const saved = (await deps.loadHosts?.()) ?? {};
        for (const [k, v] of Object.entries(saved)) {
          const id = Number(k);
          if (Number.isInteger(id) && id >= 0 && typeof v === 'string' && !hosts.has(id)) hosts.set(id, v);
        }
      } catch {
        void 0;
      }
    })();
    return restored;
  }

  function persist(): void {
    if (!deps.saveHosts) return;
    void deps.saveHosts(Object.fromEntries([...hosts].map(([k, v]) => [String(k), v]))).catch(() => undefined);
  }

  async function put(tabId: number | undefined, state: IconState, frame = 0): Promise<void> {
    const imageData = images(state, frame);
    if (!imageData) return;
    const key = tabId ?? 'global';
    const sig = `${state}:${frame}`;
    if (applied.get(key) === sig) return;
    applied.set(key, sig);
    try {
      await deps.setIcon(tabId === undefined ? { imageData } : { tabId, imageData });
    } catch {
      applied.delete(key);
    }
  }

  async function staticState(tabId: number): Promise<IconState> {
    const s = await deps.getSettings();
    return iconState({ enabled: s.enabled, paused: isHostPaused(s, hosts.get(tabId)), scanning: false });
  }

  async function refreshTab(tabId: number): Promise<void> {
    if (scans.get(tabId)?.sweeping) return;
    await put(tabId, await staticState(tabId));
  }

  async function refreshAll(): Promise<void> {
    await restore();
    const s = await deps.getSettings();
    await put(undefined, s.enabled ? 'normal' : 'paused');
    await Promise.all([...hosts.keys()].map((id) => refreshTab(id)));
  }

  function sweep(tabId: number, scan: TabScan): void {
    scan.sweeping = true;
    scan.lastSweep = now();
    let frame = 0;
    const step = () => {
      if (frame >= SCAN_FRAMES) {
        scan.sweeping = false;
        void refreshTab(tabId);
        if (scan.busy > 0) schedule(tabId, scan);
        return;
      }
      void put(tabId, 'scanning', frame++);
      setTimer(step, SCAN_FRAME_MS);
    };
    step();
  }

  function schedule(tabId: number, scan: TabScan): void {
    if (scan.next !== undefined || scan.sweeping) return;
    const wait = Math.max(0, scan.lastSweep + SCAN_MIN_GAP_MS - now());
    scan.next = setTimer(() => {
      scan.next = undefined;
      if (scan.busy <= 0 || scan.sweeping) return;
      void staticState(tabId).then((st) => {
        if (st === 'paused' || scan.busy <= 0) return;
        sweep(tabId, scan);
      });
    }, wait);
  }

  return {
    setHost(tabId: number, host: string | null): boolean {
      if (!Number.isInteger(tabId) || tabId < 0 || !host) return false;
      if (hosts.get(tabId) === host) return false;
      hosts.set(tabId, host);
      persist();
      void refreshTab(tabId);
      return true;
    },
    activity(tabId: number, state: 'start' | 'idle'): void {
      if (!canRenderIcons() && !deps.images) return;
      let scan = scans.get(tabId);
      if (!scan) {
        scan = { busy: 0, lastSweep: -Infinity, sweeping: false };
        scans.set(tabId, scan);
      }
      if (state === 'start') {
        scan.busy += 1;
        schedule(tabId, scan);
      } else {
        scan.busy = Math.max(0, scan.busy - 1);
        if (scan.busy === 0 && scan.next !== undefined) {
          clearTimer(scan.next);
          scan.next = undefined;
        }
      }
    },
    forget(tabId: number): void {
      if (hosts.delete(tabId)) persist();
      applied.delete(tabId);
      const scan = scans.get(tabId);
      if (scan?.next !== undefined) clearTimer(scan.next);
      scans.delete(tabId);
    },
    refreshTab,
    refreshAll,
    hostOf: (tabId: number) => hosts.get(tabId),
  };
}

export type IconController = ReturnType<typeof createIconController>;
