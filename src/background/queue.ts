import type { ContentItem, HeuristicResult, Settings, SlopJudge, Verdict } from '../shared/types';
import { canSendToJudge } from '../judges/registry';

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
}

export type JudgeRequestItem = { item: ContentItem; heuristics: HeuristicResult };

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

  async judgeBatch(items: JudgeRequestItem[]): Promise<(Verdict | null)[]> {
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
    if (!pending.length) return out;

    const judge = await this.deps.resolveJudge(settings);
    if (!judge) return out;

    await Promise.all(
      pending.map(async (x) => {
        if (!canSendToJudge(judge, x.item, settings)) return;
        out[x.i] = await this.dedupe(x.item.hash, () => this.judgeOne(judge, x));
      }),
    );
    return out;
  }

  private dedupe(hash: string, run: () => Promise<Verdict | null>): Promise<Verdict | null> {
    const existing = this.inflight.get(hash);
    if (existing) return existing;
    const p = run().finally(() => this.inflight.delete(hash));
    this.inflight.set(hash, p);
    return p;
  }

  private async judgeOne(judge: SlopJudge, x: JudgeRequestItem): Promise<Verdict | null> {
    const release = await this.semaphore(judge).acquire();
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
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
        judge.judge({ item: x.item, heuristics: x.heuristics, images: images?.length ? images : undefined }, ctrl.signal),
        hardTimeout,
      ]);
      if (verdict) {
        const stored: Verdict = { ...verdict, layer: 2, engine: verdict.engine ?? judge.id };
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
