import { hash32 } from './quips';
import { canAnimate, el, makeHost, piece } from './ui';

export const STACK_CAP = 1600;
export const STACK_MIN = 96;
export const STACK_FOOTER = 44;
export const PIECE = 18;
export const GAP = 10;
export const STEP = PIECE + GAP;
export const FLOOR = 8;
export const MAX_PIECES = 13;
export const MAX_LIVE = 3;
const FALL_MS = 560;
export const HOP_MS = 1100;
export const HOP_EVERY_MS = [5200, 9800] as const;
const HOP_CSS = `:host { all: initial; position: fixed !important; left: 0; top: 0; width: ${PIECE}px; height: ${PIECE}px; z-index: 2147483646; pointer-events: none; }
svg { display: block; filter: drop-shadow(0 2px 3px rgba(64, 20, 16, .25)); }`;

export interface Point {
  x: number;
  y: number;
}

export function hopPath(from: Point, to: Point, steps = 12): Point[] {
  const peak = Math.min(from.y, to.y) - 48 - Math.min(120, Math.abs(to.y - from.y) * 0.25);
  const cx = (from.x + to.x) / 2;
  const pts: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push({ x: u * u * from.x + 2 * u * t * cx + t * t * to.x, y: u * u * from.y + 2 * u * t * peak + t * t * to.y });
  }
  return pts;
}

export function floorPoint(r: { left: number; width: number; bottom: number }, frac: number): Point {
  return { x: r.left + r.width * frac - PIECE / 2, y: r.bottom - STACK_FOOTER - FLOOR - PIECE };
}

export function stackHeight(contentHeight: number): number {
  if (!(contentHeight >= STACK_MIN)) return 0;
  return Math.round(Math.min(STACK_CAP, contentHeight));
}

function rng(seed: string): () => number {
  let h = hash32(seed) || 0x9e3779b9;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: T[], r: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export interface Drop {
  col: number;
  level: number;
  slide: number;
}

export interface Plan {
  cols: number;
  levels: number;
  cycleMs: number;
  drops: Drop[];
  pile: { col: number; level: number }[];
}

export function levelsFor(stageHeight: number): number {
  return Math.max(1, Math.min(3, Math.floor((stageHeight - FLOOR - 4) / STEP)));
}

export function planStack(seed: string, stageHeight: number): Plan {
  const r = rng(seed);
  const cols = 6 + Math.floor(r() * 4);
  const levels = levelsFor(stageHeight);
  const cycleMs = 8200 + Math.floor(r() * 4200);
  const extras = levels > 1 ? Math.min(MAX_PIECES - cols, 2 + Math.floor(r() * 3)) : 0;
  const order = shuffle(Array.from({ length: cols }, (_, i) => i), r);
  const heights = new Array<number>(cols).fill(0);
  const drops: Drop[] = [];
  let extrasLeft = extras;
  const slideOf = (col: number, level: number): number => {
    if (r() >= 0.22) return 0;
    const dir = r() < 0.5 ? -1 : 1;
    const from = col + dir;
    return from >= 0 && from < cols && heights[from] <= level ? dir : 0;
  };
  for (let i = 0; i < order.length; i++) {
    const col = order[i];
    drops.push({ col, level: 0, slide: slideOf(col, 0) });
    heights[col] = 1;
    const last = i === order.length - 1;
    while (!last && extrasLeft > 0 && r() < 0.45) {
      const options = heights.map((h, c) => ({ h, c })).filter((o) => o.h > 0 && o.h < levels);
      if (!options.length) break;
      const pick = options[Math.floor(r() * options.length)];
      drops.push({ col: pick.c, level: pick.h, slide: slideOf(pick.c, pick.h) });
      heights[pick.c]++;
      extrasLeft--;
    }
  }

  const pileCols = shuffle(Array.from({ length: cols }, (_, i) => i), r);
  const pileHeights = new Array<number>(cols).fill(0);
  const pile: { col: number; level: number }[] = [];
  const pileCount = 6 + Math.floor(r() * 3);
  for (let i = 0; pile.length < pileCount && i < 40; i++) {
    const col = pileCols[i % cols];
    const cap = i < cols ? 1 : Math.min(levels, 2);
    if (pileHeights[col] >= cap || (i < cols && r() < 0.3)) continue;
    pile.push({ col, level: pileHeights[col] });
    pileHeights[col]++;
  }
  if (pileHeights.every((h) => h > 0) || pileHeights.every((h) => h <= 1)) {
    const lift = pile.findIndex((p) => p.level === 0 && pileHeights[p.col] === 1);
    const target = pile.find((p, i) => i !== lift && p.level === 0 && lift >= 0 && p.col !== pile[lift].col);
    if (lift >= 0 && target) {
      pileHeights[pile[lift].col]--;
      pile.splice(lift, 1);
      pile.push({ col: target.col, level: pileHeights[target.col] });
      pileHeights[target.col]++;
    }
  }
  return { cols, levels, cycleMs, drops, pile };
}

function place(node: HTMLElement, cols: number, col: number, level: number): void {
  node.style.left = `calc(50% + ${(col - cols / 2) * STEP + GAP / 2}px)`;
  node.style.bottom = `${FLOOR + level * STEP}px`;
}

export interface Stack {
  stage: HTMLElement;
  anims: Animation[];
  plan: Plan;
}

const REST = 0.85;

export function buildStack(stageHeight: number, seed: string): Stack {
  const plan = planStack(seed, stageHeight);
  const pile = el('div', { className: 'pile' });
  for (const p of plan.pile) {
    const n = el('div', { className: 'p' }, [piece(PIECE)]);
    place(n, plan.cols, p.col, p.level);
    pile.appendChild(n);
  }
  const live = el('div', { className: 'live' });
  const stage = el('div', { className: 'stage', attrs: { 'aria-hidden': 'true' } }, [pile, live]);
  const anims: Animation[] = [];
  if (!canAnimate(stage)) return { stage, anims, plan };
  const T = plan.cycleMs;
  const n = plan.drops.length;
  const span = 0.62;
  const fall = FALL_MS / T;
  const lastLand = 0.04 + (n - 1) * (span / n) + fall;
  const clearAt = Math.min(0.86, lastLand + 0.03);
  const settleAt = clearAt + 0.05;
  const fadeAt = 0.93;
  plan.drops.forEach((d, i) => {
    const node = el('div', { className: 'p' }, [piece(PIECE)]);
    place(node, plan.cols, d.col, d.level);
    live.appendChild(node);
    const start = 0.04 + i * (span / n);
    const land = start + fall;
    const rise = stageHeight - FLOOR - d.level * STEP + 4;
    const sx = d.slide * STEP;
    const k: Keyframe[] = [
      { offset: 0, transform: `translate(${sx}px, ${-rise}px)`, opacity: 0 },
      { offset: start, transform: `translate(${sx}px, ${-rise}px)`, opacity: 0, easing: 'cubic-bezier(.5,0,.9,.4)' },
      { offset: start + fall * 0.3, transform: `translate(${sx}px, ${-(rise - PIECE - 6)}px)`, opacity: 1, easing: 'cubic-bezier(.5,0,.9,.4)' },
    ];
    if (d.slide) {
      k.push({ offset: start + fall * 0.72, transform: `translate(${sx}px, ${-rise * 0.22}px)`, opacity: 1, easing: 'cubic-bezier(.2,.8,.2,1)' });
      k.push({ offset: start + fall * 0.86, transform: `translate(0px, ${-rise * 0.08}px)`, opacity: 1, easing: 'cubic-bezier(.55,0,.85,.35)' });
    }
    k.push({ offset: land, transform: 'translate(0px, 0px) scale(1.06, .9)', opacity: 1, easing: 'cubic-bezier(.2,.8,.2,1)' });
    k.push({ offset: land + 0.012, transform: 'translate(0px, -2px) scale(1)', opacity: 1 });
    k.push({ offset: land + 0.03, transform: 'translate(0px, 0px)', opacity: REST });
    if (d.level === 0) {
      k.push({ offset: clearAt, transform: 'translate(0px, 0px) scale(1)', opacity: REST });
      k.push({ offset: clearAt + 0.015, transform: 'translate(0px, -1px) scale(1.12)', opacity: 1 });
      k.push({ offset: clearAt + 0.035, transform: 'translate(0px, 0px) scale(.4)', opacity: 0 });
      k.push({ offset: 1, transform: `translate(0px, ${-rise}px)`, opacity: 0 });
    } else {
      k.push({ offset: clearAt + 0.03, transform: 'translate(0px, 0px)', opacity: REST, easing: 'cubic-bezier(.55,0,.85,.35)' });
      k.push({ offset: settleAt, transform: `translate(0px, ${STEP}px) scale(1.05, .92)`, opacity: REST, easing: 'cubic-bezier(.2,.8,.2,1)' });
      k.push({ offset: settleAt + 0.01, transform: `translate(0px, ${STEP}px)`, opacity: REST });
      k.push({ offset: fadeAt, transform: `translate(0px, ${STEP}px)`, opacity: REST });
      k.push({ offset: fadeAt + 0.04, transform: `translate(0px, ${STEP}px) scale(.85)`, opacity: 0 });
      k.push({ offset: 1, transform: `translate(0px, ${-rise}px)`, opacity: 0 });
    }
    try {
      const a = node.animate(k, { duration: T, iterations: Infinity });
      a.pause();
      anims.push(a);
    } catch {
      return;
    }
  });
  const sweep = el('div', { className: 'sweep' });
  sweep.style.bottom = `${FLOOR - 3}px`;
  live.appendChild(sweep);
  try {
    const width = plan.cols * STEP + 24;
    const a = sweep.animate(
      [
        { offset: 0, transform: `translateX(${-width / 2 - 40}px)`, opacity: 0 },
        { offset: clearAt - 0.002, transform: `translateX(${-width / 2 - 40}px)`, opacity: 0 },
        { offset: clearAt + 0.004, transform: `translateX(${-width / 2 - 20}px)`, opacity: 1 },
        { offset: clearAt + 0.03, transform: `translateX(${width / 2}px)`, opacity: 0 },
        { offset: 1, transform: `translateX(${width / 2}px)`, opacity: 0 },
      ],
      { duration: T, iterations: Infinity },
    );
    a.pause();
    anims.push(a);
  } catch {
    return { stage, anims, plan };
  }
  return { stage, anims, plan };
}

export class StackMotion {
  private live = new Map<Element, Animation[]>();
  private visible = new Set<Element>();
  private running = new Set<Element>();
  private io: IntersectionObserver | null = null;
  private onVis = () => this.sync();
  private onScroll = () => this.schedule();
  private listening = false;
  private queued = false;
  private hopTimer: ReturnType<typeof setTimeout> | undefined;
  private hopping: HTMLElement | null = null;
  private hopTurn = 0;

  constructor(private maxLive = MAX_LIVE) {}

  add(host: Element, anims: Animation[]): void {
    if (!anims.length) return;
    this.live.set(host, anims);
    if (!this.io && typeof IntersectionObserver !== 'undefined') {
      this.io = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (e.isIntersecting) this.visible.add(e.target);
          else this.visible.delete(e.target);
        }
        this.sync();
      });
    }
    if (!this.listening && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVis);
      window.addEventListener('scroll', this.onScroll, { passive: true, capture: true });
      this.listening = true;
    }
    if (this.io) this.io.observe(host);
    else {
      this.visible.add(host);
      this.sync();
    }
  }

  remove(host: Element): void {
    const anims = this.live.get(host);
    if (!anims) return;
    for (const a of anims) {
      try {
        a.cancel();
      } catch {
        continue;
      }
    }
    this.live.delete(host);
    this.visible.delete(host);
    this.running.delete(host);
    this.io?.unobserve(host);
    if (this.visible.size >= this.running.size) this.sync();
  }

  isPlaying(host: Element): boolean {
    return this.running.has(host);
  }

  private schedule(): void {
    if (this.queued || this.visible.size <= this.maxLive) return;
    this.queued = true;
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (cb: () => void) => setTimeout(cb, 16);
    raf(() => {
      this.queued = false;
      this.sync();
    });
  }

  private chosen(): Set<Element> {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return new Set();
    const vis = [...this.visible].filter((h) => this.live.has(h));
    if (vis.length <= this.maxLive) return new Set(vis);
    const mid = (window.innerHeight || 0) / 2;
    const dist = new Map<Element, number>();
    for (const h of vis) {
      const r = h.getBoundingClientRect();
      dist.set(h, Math.abs(r.top + r.height / 2 - mid));
    }
    return new Set(vis.sort((a, b) => dist.get(a)! - dist.get(b)!).slice(0, this.maxLive));
  }

  private sync(): void {
    const want = this.chosen();
    for (const [host, anims] of this.live) {
      const run = want.has(host);
      if (run === this.running.has(host)) continue;
      if (run) this.running.add(host);
      else this.running.delete(host);
      host.toggleAttribute('data-live', run);
      for (const a of anims) {
        try {
          if (run) a.play();
          else a.pause();
        } catch {
          continue;
        }
      }
    }
    this.armHop();
  }

  private armHop(): void {
    const want = this.running.size >= 2 && typeof document !== 'undefined' && canAnimate(document.documentElement);
    if (!want) {
      if (this.hopTimer) clearTimeout(this.hopTimer);
      this.hopTimer = undefined;
      return;
    }
    if (this.hopTimer) return;
    const [lo, hi] = HOP_EVERY_MS;
    this.hopTimer = setTimeout(() => {
      this.hopTimer = undefined;
      this.hop();
      this.armHop();
    }, lo + Math.random() * (hi - lo));
  }

  private hop(): void {
    if (this.hopping || document.visibilityState === 'hidden') return;
    const vh = window.innerHeight || 0;
    const hosts = [...this.running]
      .map((h) => ({ h, r: h.getBoundingClientRect() }))
      .filter(({ r }) => r.height > STACK_FOOTER + PIECE && r.top >= -PIECE && r.bottom <= vh + PIECE)
      .sort((a, b) => a.r.top - b.r.top);
    if (hosts.length < 2) return;
    const i = this.hopTurn++ % (hosts.length - 1);
    const down = this.hopTurn % 2 === 1;
    const [a, b] = down ? [hosts[i], hosts[i + 1]] : [hosts[i + 1], hosts[i]];
    const from = floorPoint(a.r, 0.35 + Math.random() * 0.3);
    const to = floorPoint(b.r, 0.35 + Math.random() * 0.3);
    const pts = hopPath(from, to);
    const { host, root } = makeHost('bravest-hop', HOP_CSS);
    root.appendChild(piece(PIECE));
    document.documentElement.appendChild(host);
    this.hopping = host;
    const last = pts.length - 1;
    const spin = to.x >= from.x ? 360 : -360;
    const frames: Keyframe[] = pts.map((p, k) => ({
      offset: (k / last) * 0.86,
      transform: `translate(${p.x}px, ${p.y}px) rotate(${(k / last) * spin}deg)`,
      opacity: k === 0 ? 0 : 1,
    }));
    frames.push({ offset: 0.92, transform: `translate(${to.x}px, ${to.y + 2}px) rotate(${spin}deg) scale(1.12, .84)`, opacity: 1 });
    frames.push({ offset: 1, transform: `translate(${to.x}px, ${to.y}px) rotate(${spin}deg) scale(.6)`, opacity: 0 });
    const done = () => {
      host.remove();
      if (this.hopping === host) this.hopping = null;
    };
    try {
      const anim = host.animate(frames, { duration: HOP_MS, easing: 'linear' });
      anim.onfinish = done;
      anim.oncancel = done;
    } catch {
      done();
    }
  }
}
