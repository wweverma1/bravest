import type { CompiledRules, ContentItem, HeuristicResult, PageStats, Request, ResponseMap, Settings, TabCommand, Verdict } from '../shared/types';
import type { ScoreCtx } from './scheduler';
import { QuipBook } from './quips';
import { DEFAULT_SETTINGS, domainMatches } from '../shared/settings';
import type { BravestAdapter } from '../adapters/util';
import { Engine, type SendFn } from './scheduler';
import { ReviewUI } from './review';
import { Treatments, type Decision, type TreatedRecord } from './treatment';

export interface RuntimeDeps {
  adapter: BravestAdapter;
  rawSend: <T extends Request['type']>(req: Extract<Request, { type: T }>) => Promise<ResponseMap[T]>;
  hashItem(domain: string, text: string): string;
  scoreItem(item: ContentItem, ctx: ScoreCtx): HeuristicResult;
  toVerdict(r: HeuristicResult, slopThreshold?: number): Verdict;
  rules: CompiledRules;
  makeSession?: () => unknown;
  quips?: QuipBook;
  hostname?: string;
  isContextValid?: () => boolean;
  engineOverrides?: Partial<ConstructorParameters<typeof Engine>[0]>;
}

export function isActiveFor(s: Settings, hostname: string): boolean {
  return !!s.enabled && s.mode !== 'off' && !domainMatches(hostname, s.pausedDomains ?? []);
}

export function isInvalidationError(e: unknown): boolean {
  const msg = e instanceof Error ? e.message : String(e ?? '');
  return /extension context invalidated/i.test(msg);
}

export function withDefaults(s: Partial<Settings> | undefined | null): Settings {
  return { ...DEFAULT_SETTINGS, ...(s && typeof s === 'object' ? s : {}) } as Settings;
}

export class Runtime {
  readonly treatments: Treatments;
  readonly review: ReviewUI;
  readonly engine: Engine;
  private settings: Settings;
  private dead = false;
  private cascading = false;
  private hostname: string;
  private onDead: (() => void)[] = [];

  constructor(private d: RuntimeDeps, settings: Settings) {
    this.settings = settings;
    this.hostname = d.hostname ?? location.hostname;
    this.treatments = new Treatments(
      {
        onDecision: (rec, decision) => this.onDecision(rec, decision),
        onChange: () => this.review?.refresh(),
      },
      settings.mode,
      { theme: settings.theme, quipsInStubs: settings.quipsInStubs !== false, placeholder: settings.placeholderStyle ?? 'mix' },
      d.quips,
    );
    this.review = new ReviewUI(this.treatments);
    this.review.setTheme(settings.theme);
    this.engine = new Engine(
      {
        adapter: d.adapter,
        treatments: this.treatments,
        send: this.send,
        hashItem: d.hashItem,
        scoreItem: d.scoreItem,
        toVerdict: d.toVerdict,
        rules: d.rules,
        makeSession: d.makeSession,
        ...d.engineOverrides,
      },
      settings,
    );
  }

  get current(): Settings {
    return this.settings;
  }

  get isDead(): boolean {
    return this.dead;
  }

  onShutdown(fn: () => void): void {
    this.onDead.push(fn);
  }

  send: SendFn = async (req) => {
    if (this.dead) return undefined;
    if (this.d.isContextValid && !this.d.isContextValid()) {
      this.shutdown();
      return undefined;
    }
    try {
      return await this.d.rawSend(req);
    } catch (e) {
      if (isInvalidationError(e)) this.shutdown();
      return undefined;
    }
  };

  start(): void {
    this.review.setEnabled(this.settings.showPill !== false);
    if (isActiveFor(this.settings, this.hostname)) {
      this.loadQuips();
      this.engine.start();
    }
  }

  private loadQuips(): void {
    if (this.settings.quipsInStubs === false) return;
    void this.treatments.quips.load(this.send);
  }

  applySettings(next: Settings): void {
    if (this.dead) return;
    const wasActive = isActiveFor(this.settings, this.hostname) && this.engine.isRunning;
    const nowActive = isActiveFor(next, this.hostname);
    this.settings = next;
    this.review.setEnabled(next.showPill !== false);
    this.review.setTheme(next.theme);
    this.treatments.setAppearance({ theme: next.theme, quipsInStubs: next.quipsInStubs !== false, placeholder: next.placeholderStyle ?? 'mix' });
    if (nowActive) this.loadQuips();
    const change = this.engine.updateSettings(next);
    if (!nowActive) {
      this.engine.stop();
      this.treatments.revertAll();
      this.review.close();
      return;
    }
    if (!wasActive || change.rescore) {
      this.treatments.setMode(next.mode);
      this.engine.reset();
      this.engine.start();
      return;
    }
    if (change.modeChanged) this.treatments.setMode(next.mode);
  }

  pageStats(): PageStats | null {
    return this.dead ? null : this.engine.pageStats();
  }

  handleCommand(cmd: TabCommand): boolean {
    if (this.dead || !cmd || typeof cmd !== 'object') return false;
    if (cmd.type === 'open-review') {
      this.review.open();
      return true;
    }
    if (cmd.type === 'reveal' || cmd.type === 'rehide') {
      const recs = this.treatments.byHash(cmd.hash);
      if (!recs.length) return false;
      if (cmd.type === 'reveal') {
        for (const r of recs.slice(1)) this.treatments.show(r);
        this.treatments.peek(recs[0]);
      } else {
        for (const r of recs) this.treatments.hide(r);
      }
      return true;
    }
    return false;
  }

  private onDecision(rec: TreatedRecord, decision: Decision): void {
    if (this.cascading) return;
    void this.send({ type: 'feedback', hash: rec.hash, domain: rec.item.domain, verdict: decision, ...(rec.item.authorId ? { authorId: rec.item.authorId } : {}) });
    void this.send({ type: 'decide', hash: rec.hash, decision });
    if (decision === 'not-slop') this.engine.markNotSlop(rec.hash);
    this.cascading = true;
    try {
      for (const other of this.treatments.byHash(rec.hash)) {
        if (other !== rec && other.decision !== decision) this.treatments.decide(other, decision);
      }
    } finally {
      this.cascading = false;
    }
  }

  shutdown(): void {
    if (this.dead) return;
    this.dead = true;
    this.engine.kill();
    this.review.destroy();
    for (const fn of this.onDead) {
      try {
        fn();
      } catch {
        continue;
      }
    }
  }
}
