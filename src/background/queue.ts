import type { ContentItem, HeuristicResult, Settings, SlopJudge, Verdict } from '../shared/types';
import { canSendToJudge } from '../judges/registry';
import { fitVerdictToItem } from '../judges/prompt';

export const MAX_BATCH = 32;
export const BYOK_PER_MINUTE = 30;
export const LOCAL_HARD_TIMEOUT_MS = 15_000;
export const REMOTE_HARD_TIMEOUT_MS = 20_000;

export interface VerdictStore {
  get(hashes: string[]): Promise<(Verdict | null)[]>;
  put(entries: { hash: string; verdict: Verdict }[]): Promise<void>;
}

export interface QueueDeps {
  resolveJudge(settings: Settings): Promise<SlopJudge | null>;
  cache: () => VerdictStore;
  getSettings(): Promise<Settings>;
  fetchImages?(urls: string[]): Promise<string[]>;
  now?(): number;
  byokPerMinute?: number;
  allowJudge?(judge: SlopJudge, settings: Settings): Promise<boolean>;
  onKeptLocal?(n: number): void;
  onActivity?(tabId: number, state: 'start' | 'idle'): void;
}

export interface BatchContext {
  tabId?: number;
}

export type JudgeRequestItem = { item: ContentItem; heuristics: HeuristicResult; sweep?: boolean };

export const SWEEP_MIN_CONFIDENCE = 0.9;
const NO_SWEEP_ENGINES = new Set(['transformers']);

export function canSweep(judge: SlopJudge): boolean {
  return !judge.remote && !NO_SWEEP_ENGINES.has(judge.id);
}

export function gateSweep(v: Verdict, sweep: boolean | undefined): Verdict {
  if (!sweep || !v.isSlop || v.confidence >= SWEEP_MIN_CONFIDENCE) return v;
  return { ...v, isSlop: false, reasonCode: 'clean', shortLabel: 'Looks fine' };
}

export class Semaphore {
  private active = 0;
  private waiters: (() => void)[] = [];
  constructor(public limit: number) {}

  async acquire(): Promise<() => void> {
    if (this.active >= this.limit) await new Promise<void>((r) => this.waiters.push(r));
    this.active++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active--;
      this.waiters.shift()?.();
    };
  }

  get running(): number {
    return this.active;
  }
}

export class JudgeQueue {
  private inflight = new Map<string, Promise<Verdict | null>>();
  private semaphores = new Map<string, Semaphore>();
  private remoteCalls: number[] = [];
  private readonly now: () => number;

  constructor(private readonly deps: QueueDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  get inflightCount(): number {
    return this.inflight.size;
  }

  private semaphore(judge: SlopJudge): Semaphore {
    const limit = judge.remote ? 3 : 1;
    let s = this.semaphores.get(judge.id);
    if (!s) {
      s = new Semaphore(limit);
      this.semaphores.set(judge.id, s);
    }
    return s;
  }

  private takeRemoteToken(): boolean {
    const t = this.now();
    this.remoteCalls = this.remoteCalls.filter((x) => t - x < 60_000);
    if (this.remoteCalls.length >= (this.deps.byokPerMinute ?? BYOK_PER_MINUTE)) return false;
    this.remoteCalls.push(t);
    return true;
  }

  async judgeBatch(items: JudgeRequestItem[], ctx: BatchContext = {}): Promise<(Verdict | null)[]> {
    const list = Array.isArray(items) ? items : [];
    const out: (Verdict | null)[] = list.map(() => null);
    const valid = list
      .map((x, i) => ({ ...x, i }))
      .filter((x) => x.i < MAX_BATCH && x.item && typeof x.item.hash === 'string' && x.item.hash && x.heuristics);
    if (!valid.length) return out;

    const settings = await this.deps.getSettings();
    if (!settings.enabled) return out;

    let cached: (Verdict | null)[] = [];
    try {
      cached = await this.deps.cache().get(valid.map((x) => x.item.hash));
    } catch {
      cached = [];
    }
    const pending = valid.filter((x, k) => {
      const hit = cached[k];
      if (hit) out[x.i] = hit;
      return !hit;
    });
    const cacheHits = valid.length - pending.length;
    if (cacheHits) this.deps.onKeptLocal?.(cacheHits);
    if (!pending.length) return out;

    const judge = await this.deps.resolveJudge(settings);
    if (!judge) return out;
    if (this.deps.allowJudge && !(await this.deps.allowJudge(judge, settings))) return out;

    const sendable = pending.filter((x) => (!x.sweep || canSweep(judge)) && canSendToJudge(judge, x.item, settings));
    if (!sendable.length) return out;
    const tabId = ctx.tabId !== undefined && ctx.tabId >= 0 ? ctx.tabId : undefined;
    if (tabId !== undefined) this.deps.onActivity?.(tabId, 'start');
    try {
      await Promise.all(
        sendable.map(async (x) => {
          out[x.i] = await this.dedupe(x.item.hash, () => this.judgeOne(judge, x, settings));
        }),
      );
    } finally {
      if (tabId !== undefined) this.deps.onActivity?.(tabId, 'idle');
    }
    if (!judge.remote) {
      const local = sendable.filter((x) => out[x.i]).length;
      if (local) this.deps.onKeptLocal?.(local);
    }
    return out;
  }

  private dedupe(hash: string, run: () => Promise<Verdict | null>): Promise<Verdict | null> {
    const existing = this.inflight.get(hash);
    if (existing) return existing;
    const p = run().finally(() => this.inflight.delete(hash));
    this.inflight.set(hash, p);
    return p;
  }

  private async judgeOne(judge: SlopJudge, x: JudgeRequestItem, settings: Settings): Promise<Verdict | null> {
    const release = await this.semaphore(judge).acquire();
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      if (this.deps.allowJudge && !(await this.deps.allowJudge(judge, settings))) return null;
      if (judge.remote && !this.takeRemoteToken()) return null;
      const images =
        judge.multimodal && x.item.mediaUrls?.length && this.deps.fetchImages ? await this.deps.fetchImages(x.item.mediaUrls) : undefined;
      const hardTimeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => {
          ctrl.abort();
          resolve(null);
        }, judge.remote ? REMOTE_HARD_TIMEOUT_MS : LOCAL_HARD_TIMEOUT_MS);
      });
      const verdict = await Promise.race([
        judge.judge(
          {
            item: x.item,
            heuristics: x.heuristics,
            images: images?.length ? images : undefined,
            customPrompt: settings.customPrompt || undefined,
          },
          ctrl.signal,
        ),
        hardTimeout,
      ]);
      if (verdict) {
        const { usage: _usage, ...rest } = verdict;
        const stored: Verdict = gateSweep(fitVerdictToItem({ ...rest, layer: 2, engine: verdict.engine ?? judge.id }, x.item.kind), x.sweep);
        try {
          await this.deps.cache().put([{ hash: x.item.hash, verdict: stored }]);
        } catch {
          void 0;
        }
        return stored;
      }
      return null;
    } catch {
      return null;
    } finally {
      if (timer) clearTimeout(timer);
      release();
    }
  }
}
