import type { AuthorStats, CompiledRules, ContentItem, HeuristicResult, HiddenEntry, LastCheck, PageStats, Request, ResponseMap, Settings, Verdict } from '../shared/types';
import { SENSITIVITY_THRESHOLD } from '../shared/types';
import type { BravestAdapter } from '../adapters/util';
import { OK_ATTR, Treatments, type TreatedRecord } from './treatment';

export type SendFn = <T extends Request['type']>(req: Extract<Request, { type: T }>) => Promise<ResponseMap[T] | undefined>;

export interface ScoreCtx {
  rules: CompiledRules;
  blockedDomains: string[];
  blockedAuthors: string[];
  session?: unknown;
  authors?: Record<string, AuthorStats>;
  now?: number;
}

export const AI_OVERVIEW = 'AI Overview';
export const AUTHORS_REFRESH_MS = 120_000;
const MAX_REPLY_RECHECKS = 4;
const MAX_PAGE_TRIES = 40;

export function isAiOverviewItem(item: Pick<ContentItem, 'kind' | 'title' | 'labels'>): boolean {
  return item.kind === 'block' && item.title === AI_OVERVIEW && !!item.labels?.includes(AI_OVERVIEW);
}

export function parseAuthorSnapshot(res: unknown): Record<string, AuthorStats> | undefined {
  if (!res || typeof res !== 'object' || Array.isArray(res)) return undefined;
  const out: Record<string, AuthorStats> = {};
  let n = 0;
  for (const [k, v] of Object.entries(res as Record<string, unknown>)) {
    const a = v as Partial<AuthorStats> | null;
    if (!a || typeof a !== 'object') continue;
    if (typeof a.slopEvidence !== 'number' || typeof a.cleanEvidence !== 'number') continue;
    out[k] = { slopEvidence: a.slopEvidence, cleanEvidence: a.cleanEvidence, updatedAt: typeof a.updatedAt === 'number' ? a.updatedAt : 0 };
    n++;
  }
  return n ? out : undefined;
}

export interface EngineDeps {
  adapter: BravestAdapter;
  treatments: Treatments;
  send: SendFn;
  hashItem(domain: string, text: string): string;
  scoreItem(item: ContentItem, ctx: ScoreCtx): HeuristicResult;
  toVerdict(r: HeuristicResult, slopThreshold?: number): Verdict;
  rules: CompiledRules;
  makeSession?: () => unknown;
  clock?: () => number;
  doc?: Document;
  location?: { hostname: string; href: string; pathname: string };
  IO?: typeof IntersectionObserver;
  MO?: typeof MutationObserver;
  raf?: (cb: () => void) => void;
  now?: () => number;
  debounceMs?: number;
  frameBudgetMs?: number;
  batchSize?: number;
  judgeChunk?: number;
  maxJudgeInFlight?: number;
  logFlushMs?: number;
}

export const HASH_ATTR = 'data-bravest-hash';
const OWN_TAGS = new Set(['BRAVEST-STUB', 'BRAVEST-BANNER', 'BRAVEST-PILL', 'BRAVEST-PANEL']);
const MAX_ANCESTOR_WALK = 40;

interface Pending {
  el: Element;
  item: ContentItem;
  heur: HeuristicResult;
  page: boolean;
  pref?: 'ai-overview';
  rescore?: boolean;
  sweep?: boolean;
}

const ABSTAINED = 'Abstained';

export function wantsSweep(p: { page: boolean; pref?: string; heur: HeuristicResult }, sensitivity: string): boolean {
  if (sensitivity !== 'strict' || p.page || p.pref) return false;
  return !p.heur.signals.some((s) => s.code === 'clean' && s.detail?.startsWith(ABSTAINED));
}

export function itemHashText(item: Omit<ContentItem, 'hash'>): string {
  return [item.title, item.text, item.text ? '' : item.url].filter(Boolean).join('\n');
}

export function isOwnNode(n: Node | null): boolean {
  for (let c: Node | null = n; c; c = c.parentNode) {
    if (c.nodeType === 1 && OWN_TAGS.has((c as Element).tagName)) return true;
    if (c.nodeType === 11) return true;
  }
  return false;
}

export class Engine {
  private settings: Settings;
  private seen = new WeakSet<Element>();
  private known = new WeakMap<Element, string>();
  private settled = new WeakMap<Element, string>();
  private counted = new Set<string>();
  private checked = new Set<string>();
  private asked = new Set<string>();
  private lastAi: LastCheck | null = null;
  private dirty = new Set<Element>();
  private queue: Element[] = [];
  private queued = new WeakSet<Element>();
  private batch: Pending[] = [];
  private verdicts = new Map<string, Verdict>();
  private notSlop = new Set<string>();
  private judgeQueue: Pending[][] = [];
  private judgeInFlight = 0;
  private pendingLog: HiddenEntry[] = [];
  private newlyTreated = 0;
  private io: IntersectionObserver | null = null;
  private mo: MutationObserver | null = null;
  private scanTimer: ReturnType<typeof setTimeout> | undefined;
  private logTimer: ReturnType<typeof setTimeout> | undefined;
  private pumping = false;
  private running = false;
  private dead = false;
  private generation = 0;
  private lastHref = '';
  private pageRoot: Element | null = null;
  private patternIds: Set<string>;
  private session: unknown;
  private authors: Record<string, AuthorStats> | undefined;
  private authorsAt = -Infinity;
  private authorsLoading = false;
  private replySeen = new WeakMap<Element, number>();
  private hungry = new Map<Element, number>();
  private pageReplies = 0;
  private pageTries = 0;

  constructor(private d: EngineDeps, settings: Settings) {
    this.settings = settings;
    this.patternIds = new Set(d.rules.patterns.map((p) => p.id));
    try {
      this.session = d.makeSession?.();
    } catch {
      this.session = undefined;
    }
  }

  get sessionIndex(): unknown {
    return this.session;
  }

  get authorSnapshot(): Record<string, AuthorStats> | undefined {
    return this.authors;
  }

  private clock(): number {
    return (this.d.clock ?? Date.now)();
  }

  refreshAuthors(force = false): void {
    if (this.authorsLoading || !this.running) return;
    const t = this.clock();
    if (!force && t - this.authorsAt < AUTHORS_REFRESH_MS) return;
    this.authorsAt = t;
    this.authorsLoading = true;
    const gen = this.generation;
    void Promise.resolve()
      .then(() => this.d.send({ type: 'get-author-snapshot' }))
      .then((res) => {
        if (gen !== this.generation) return;
        this.authors = parseAuthorSnapshot(res);
      })
      .catch(() => {
        this.authors = undefined;
      })
      .finally(() => {
        this.authorsLoading = false;
      });
  }

  private get doc(): Document {
    return this.d.doc ?? document;
  }

  private get loc(): { hostname: string; href: string; pathname: string } {
    return this.d.location ?? location;
  }

  private now(): number {
    return (this.d.now ?? (() => performance.now()))();
  }

  get isRunning(): boolean {
    return this.running;
  }

  get isDead(): boolean {
    return this.dead;
  }

  start(): void {
    if (this.running || this.dead) return;
    this.running = true;
    this.generation++;
    const IO = this.d.IO ?? (typeof IntersectionObserver !== 'undefined' ? IntersectionObserver : undefined);
    if (IO) {
      this.io = new IO((entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          this.io?.unobserve(e.target);
          this.enqueue(e.target);
        }
      }, { rootMargin: '600px 0px 600px 0px' });
    }
    const MO = this.d.MO ?? (typeof MutationObserver !== 'undefined' ? MutationObserver : undefined);
    if (MO && this.doc.body) {
      this.mo = new MO((muts) => this.onMutations(muts));
      this.mo.observe(this.doc.body, { childList: true, subtree: true, characterData: true });
    }
    this.lastHref = this.loc.href;
    this.refreshAuthors(true);
    this.pageTries = 0;
    this.checkPage();
    this.scan();
  }

  stop(): void {
    this.running = false;
    this.generation++;
    this.io?.disconnect();
    this.mo?.disconnect();
    this.io = null;
    this.mo = null;
    if (this.scanTimer) clearTimeout(this.scanTimer);
    this.scanTimer = undefined;
    this.queue = [];
    this.batch = [];
    this.judgeQueue = [];
    this.dirty.clear();
  }

  kill(): void {
    this.stop();
    if (this.logTimer) clearTimeout(this.logTimer);
    this.dead = true;
  }

  reset(): void {
    this.stop();
    this.d.treatments.revertAll();
    this.seen = new WeakSet();
    this.known = new WeakMap();
    this.settled = new WeakMap();
    this.queued = new WeakSet();
    this.replySeen = new WeakMap();
    this.hungry.clear();
    this.pageRoot = null;
    for (const [h, v] of this.verdicts) if (v.layer !== 2 && v.reasonCode !== 'user-override') this.verdicts.delete(h);
  }

  updateSettings(next: Settings): { rescore: boolean; modeChanged: boolean } {
    const prev = this.settings;
    this.settings = next;
    const list = (xs: string[] | undefined) => (xs ?? []).join('\n');
    return {
      rescore:
        prev.sensitivity !== next.sensitivity ||
        list(prev.blockedDomains) !== list(next.blockedDomains) ||
        list(prev.blockedAuthors) !== list(next.blockedAuthors) ||
        !!prev.collapseAiOverviews !== !!next.collapseAiOverviews,
      modeChanged: prev.mode !== next.mode,
    };
  }

  pageStats(): PageStats {
    return {
      checked: this.checked.size,
      asked: this.asked.size,
      hidden: this.counted.size,
      last: this.lastAi,
    };
  }

  markNotSlop(hash: string): void {
    this.notSlop.add(hash);
    this.verdicts.set(hash, { isSlop: false, confidence: 1, reasonCode: 'user-override', shortLabel: 'Not slop (you)', layer: 1 });
  }

  scan(): void {
    if (!this.running) return;
    if (this.loc.href !== this.lastHref) {
      this.lastHref = this.loc.href;
      this.pageTries = 0;
      this.checkPage();
    } else this.pageTick();
    this.refreshAuthors();
    this.d.treatments.pruneDisconnected();
    let candidates: Element[] = [];
    try {
      candidates = this.d.adapter.collect ? this.d.adapter.collect(this.doc) : Array.from(this.doc.querySelectorAll(this.d.adapter.itemSelector));
    } catch {
      candidates = [];
    }
    let fresh = 0;
    for (const el of candidates) {
      if (this.seen.has(el) || isOwnNode(el)) continue;
      this.seen.add(el);
      fresh++;
      this.observe(el);
    }
    if (fresh) this.recheckReplies();
    for (const el of this.dirty) {
      if (!el.isConnected) continue;
      this.known.delete(el);
      const rec = this.d.treatments.forElement(el);
      if (rec || !this.io) this.enqueue(el);
      else this.observe(el);
    }
    this.dirty.clear();
  }

  private recheckReplies(): void {
    for (const [el, tries] of this.hungry) {
      if (!el.isConnected || tries >= MAX_REPLY_RECHECKS || this.d.treatments.forElement(el)) {
        this.hungry.delete(el);
        continue;
      }
      this.hungry.set(el, tries + 1);
      this.known.delete(el);
      this.enqueue(el);
    }
  }

  private pageTick(): void {
    if (!this.d.adapter.page || this.pageTries >= MAX_PAGE_TRIES) return;
    const root = this.pageRoot;
    if (root && this.d.treatments.forElement(root)) return;
    this.pageTries++;
    let res: ReturnType<NonNullable<BravestAdapter['page']>> = null;
    try {
      res = this.d.adapter.page(this.doc, this.loc);
    } catch {
      res = null;
    }
    if (!res) return;
    if (!root || res.root !== root || this.known.get(root) !== this.d.hashItem(res.item.domain, itemHashText(res.item))) {
      this.checkPage();
      return;
    }
    const n = res.item.replyTexts?.length ?? 0;
    if (n <= this.pageReplies) return;
    this.pageReplies = n;
    const p = this.prepare(root, res.item, true);
    if (p) {
      p.rescore = true;
      this.batch.push(p);
      this.flush();
    }
  }

  private observe(el: Element): void {
    if (this.io) {
      this.io.unobserve(el);
      this.io.observe(el);
    } else this.enqueue(el);
  }

  private onMutations(muts: MutationRecord[]): void {
    let relevant = false;
    for (const m of muts) {
      if (isOwnNode(m.target)) continue;
      if (m.type === 'childList' && [...Array.from(m.addedNodes), ...Array.from(m.removedNodes)].every((n) => n.nodeType === 1 && OWN_TAGS.has((n as Element).tagName))) continue;
      relevant = true;
      const root = this.knownAncestor(m.target);
      if (root) this.dirty.add(root);
    }
    if (relevant) this.scheduleScan();
  }

  private knownAncestor(n: Node): Element | null {
    let i = 0;
    for (let c: Node | null = n; c && i < MAX_ANCESTOR_WALK; c = c.parentNode, i++) {
      if (c.nodeType === 1 && this.known.has(c as Element)) return c as Element;
    }
    return null;
  }

  private scheduleScan(): void {
    if (this.scanTimer || !this.running) return;
    this.scanTimer = setTimeout(() => {
      const run = () => {
        this.scanTimer = undefined;
        this.scan();
      };
      const idle = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (idle && !this.d.raf) idle(run, { timeout: 500 });
      else run();
    }, this.d.debounceMs ?? 200);
  }

  private checkPage(): void {
    const prev = this.pageRoot;
    if (prev) {
      const rec = this.d.treatments.forElement(prev);
      if (rec) this.d.treatments.remove(prev);
      this.known.delete(prev);
    }
    this.pageRoot = null;
    if (!this.d.adapter.page) return;
    let res: ReturnType<NonNullable<BravestAdapter['page']>> = null;
    try {
      res = this.d.adapter.page(this.doc, this.loc);
    } catch {
      res = null;
    }
    if (!res) return;
    this.pageRoot = res.root;
    this.pageReplies = res.item.replyTexts?.length ?? 0;
    const p = this.prepare(res.root, res.item, true);
    if (p) {
      this.batch.push(p);
      this.flush();
    }
  }

  enqueue(el: Element): void {
    if (!this.running || this.queued.has(el)) return;
    this.queued.add(el);
    this.queue.push(el);
    this.schedulePump();
  }

  private schedulePump(): void {
    if (this.pumping) return;
    this.pumping = true;
    const gen = this.generation;
    const raf = this.d.raf ?? ((cb: () => void) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => cb()) : setTimeout(cb, 16)));
    raf(() => {
      this.pumping = false;
      if (gen === this.generation) this.pump();
    });
  }

  pump(): void {
    if (!this.running) return;
    const start = this.now();
    const budget = this.d.frameBudgetMs ?? 8;
    const max = this.d.batchSize ?? 30;
    while (this.queue.length && this.now() - start < budget) {
      const el = this.queue.shift()!;
      this.queued.delete(el);
      const p = this.process(el);
      if (p) this.batch.push(p);
      if (this.batch.length >= max) this.flush();
    }
    if (this.queue.length) this.schedulePump();
    else this.flush();
  }

  private process(el: Element): Pending | null {
    if (!el.isConnected || isOwnNode(el)) return null;
    if (this.pageRoot && el === this.pageRoot) return null;
    let raw: Omit<ContentItem, 'hash'> | null = null;
    try {
      raw = this.d.adapter.extract(el, this.loc);
    } catch {
      raw = null;
    }
    if (!raw) {
      this.known.set(el, '');
      const rec = this.d.treatments.forElement(el);
      if (rec) this.d.treatments.remove(el);
      return null;
    }
    return this.prepare(el, raw, false);
  }

  private prepare(el: Element, raw: Omit<ContentItem, 'hash'>, page: boolean): Pending | null {
    const hash = this.d.hashItem(raw.domain, itemHashText(raw));
    const prevHash = el.getAttribute(HASH_ATTR);
    const rec = this.d.treatments.forElement(el);
    if (rec && rec.hash === hash) {
      this.known.set(el, hash);
      return null;
    }
    if (rec) this.d.treatments.remove(el);
    if (prevHash !== hash) {
      el.setAttribute(HASH_ATTR, hash);
      if (el.getAttribute(OK_ATTR) && el.getAttribute(OK_ATTR) !== hash) el.removeAttribute(OK_ATTR);
    }
    this.known.set(el, hash);
    if (this.notSlop.has(hash) || el.getAttribute(OK_ATTR) === hash) return null;
    const item: ContentItem = { ...raw, hash };
    if (isAiOverviewItem(item)) {
      if (!this.settings.collapseAiOverviews) return null;
      this.settled.set(el, hash);
      return { el, item, heur: { score: 1, decisive: true, signals: [{ code: 'ai-label', weight: 1, detail: AI_OVERVIEW }] }, page, pref: 'ai-overview' };
    }
    const replies = raw.replyTexts?.length ?? 0;
    const rescore = !page && this.settled.get(el) === hash;
    if (!page) {
      if (rescore && replies <= (this.replySeen.get(el) ?? 0)) return null;
      this.replySeen.set(el, replies);
      if (raw.replyTexts && replies < 6) {
        if (!this.hungry.has(el)) this.hungry.set(el, 0);
      } else this.hungry.delete(el);
    }
    this.settled.set(el, hash);
    let heur: HeuristicResult;
    try {
      heur = this.d.scoreItem(item, {
        rules: this.d.rules,
        blockedDomains: this.settings.blockedDomains,
        blockedAuthors: this.settings.blockedAuthors,
        session: this.session,
        authors: this.authors,
        now: this.clock(),
      });
    } catch {
      return null;
    }
    if (!page) this.checked.add(hash);
    return rescore ? { el, item, heur, page, rescore } : { el, item, heur, page };
  }

  private flush(): void {
    if (!this.batch.length) return;
    const batch = this.batch;
    this.batch = [];
    void this.resolve(batch);
  }

  private async resolve(all: Pending[]): Promise<void> {
    const gen = this.generation;
    let batch = all;
    const prefs = batch.filter((p) => p.pref);
    const todo: [Pending, Verdict][] = prefs.map((p) => [p, { isSlop: true, confidence: 1, reasonCode: 'ai-label', shortLabel: AI_OVERVIEW, layer: 1 }]);
    if (prefs.length) batch = batch.filter((p) => !p.pref);
    const unknown = [...new Set(batch.map((p) => p.item.hash).filter((h) => !this.verdicts.has(h)))];
    if (unknown.length) {
      const res = await this.d.send({ type: 'cache-get', hashes: unknown });
      if (gen !== this.generation) return;
      const vs = Array.isArray(res?.verdicts) ? res!.verdicts : [];
      unknown.forEach((h, i) => {
        const v = vs[i];
        if (v && typeof v === 'object') this.verdicts.set(h, v);
      });
    }
    const th = SENSITIVITY_THRESHOLD[this.settings.sensitivity] ?? SENSITIVITY_THRESHOLD.balanced;
    const toJudge: Pending[] = [];
    const toSweep: Pending[] = [];
    for (const p of batch) {
      const cached = this.verdicts.get(p.item.hash);
      if (cached) {
        if (cached.reasonCode === 'user-override' && !cached.isSlop) this.notSlop.add(p.item.hash);
        if (cached.isSlop) todo.push([p, cached]);
        else if (p.rescore && cached.reasonCode !== 'user-override' && (p.heur.decisive || p.heur.score >= th.slop)) {
          const v = this.d.toVerdict(p.heur, th.slop);
          this.verdicts.set(p.item.hash, v);
          todo.push([p, v]);
        }
        continue;
      }
      if (p.heur.decisive || p.heur.score >= th.slop) todo.push([p, this.d.toVerdict(p.heur, th.slop)]);
      else if (p.heur.score >= th.uncertain) toJudge.push(p);
      else if (wantsSweep(p, this.settings.sensitivity)) toSweep.push({ ...p, sweep: true });
    }
    this.treatAll(todo);
    const chunk = this.d.judgeChunk ?? 8;
    for (let i = 0; i < toJudge.length; i += chunk) this.judgeQueue.splice(this.firstSweepIndex(), 0, toJudge.slice(i, i + chunk));
    for (let i = 0; i < toSweep.length; i += chunk) this.judgeQueue.push(toSweep.slice(i, i + chunk));
    this.pumpJudge();
    this.afterTreat();
  }

  private firstSweepIndex(): number {
    const i = this.judgeQueue.findIndex((g) => g[0]?.sweep);
    return i < 0 ? this.judgeQueue.length : i;
  }

  private pumpJudge(): void {
    const max = this.d.maxJudgeInFlight ?? 2;
    while (this.judgeInFlight < max && this.judgeQueue.length && this.running) {
      const group = this.judgeQueue.shift()!;
      for (const p of group) this.asked.add(p.item.hash);
      this.judgeInFlight++;
      const gen = this.generation;
      const sentAt = this.now();
      void this.d
        .send({ type: 'judge', items: group.map((p) => (p.sweep ? { item: p.item, heuristics: p.heur, sweep: true } : { item: p.item, heuristics: p.heur })) })
        .then((res) => {
          const vs = Array.isArray(res?.verdicts) ? res!.verdicts : [];
          for (let i = group.length - 1; i >= 0; i--) {
            const v = vs[i] as Verdict | null | undefined;
            if (!v || typeof v !== 'object') continue;
            const it = group[i].item;
            const words = (it.title || it.text || '').replace(/\s+/g, ' ').trim();
            this.lastAi = { text: words.slice(0, 120), ms: Math.round(Math.max(0, this.now() - sentAt)), slop: !!v.isSlop };
            break;
          }
          if (gen !== this.generation) return;
          const todo: [Pending, Verdict][] = [];
          group.forEach((p, i) => {
            const v = vs[i];
            if (v && typeof v === 'object') {
              this.verdicts.set(p.item.hash, v);
              if (v.isSlop) todo.push([p, v]);
            }
          });
          this.treatAll(todo);
          this.afterTreat();
        })
        .finally(() => {
          this.judgeInFlight--;
          this.pumpJudge();
        });
    }
  }

  private targetOf(p: Pending): Element {
    if (p.page || !this.d.adapter.target) return p.el;
    try {
      return this.d.adapter.target(p.el) ?? p.el;
    } catch {
      return p.el;
    }
  }

  private treatAll(todo: [Pending, Verdict][]): void {
    if (!todo.length) return;
    const ready = todo.filter(([p]) => p.el.isConnected && !p.page && !this.d.treatments.forElement(p.el));
    this.d.treatments.prime(ready.map(([p]) => this.targetOf(p)));
    for (const [p, v] of todo) this.treat(p, v);
  }

  private treat(p: Pending, verdict: Verdict): void {
    if (!p.el.isConnected) return;
    if (p.el.getAttribute(HASH_ATTR) !== p.item.hash) return;
    if (this.notSlop.has(p.item.hash)) return;
    if (!p.page && this.pageRoot && this.pageRoot.contains(p.el) && this.d.treatments.forElement(this.pageRoot)) return;
    const target = this.targetOf(p);
    const signals = p.heur.signals.filter((s) => s.weight > 0).map((s) => s.code);
    const rec: TreatedRecord = {
      el: p.el,
      target,
      hash: p.item.hash,
      item: p.item,
      verdict,
      signals: [...new Set(signals)],
      ruleIds: this.ruleIdsOf(p),
      ts: Date.now(),
      page: p.page,
      state: 'hidden',
    };
    if (p.pref) rec.pref = p.pref;
    if (!this.d.treatments.add(rec)) return;
    if (p.pref) return;
    if (this.counted.has(rec.hash)) return;
    this.counted.add(rec.hash);
    this.newlyTreated++;
    this.pendingLog.push(toEntry(rec));
  }

  private ruleIdsOf(p: Pending): string[] {
    const ids: string[] = [];
    for (const s of p.heur.signals) {
      if (s.ruleId) {
        ids.push(ruleKey(s.code, s.ruleId));
        continue;
      }
      if (s.code === 'rule-domain') ids.push(`domain:${p.item.linkDomain ?? p.item.domain}`);
      else if (s.code === 'rule-author' && p.item.authorId) ids.push(`author:${p.item.authorId}`);
      else if (s.detail) {
        const id = s.detail.split(' · ').pop() ?? '';
        if (this.patternIds.has(id)) ids.push(`pattern:${id}`);
      }
    }
    return [...new Set(ids)];
  }

  private afterTreat(): void {
    if (this.newlyTreated > 0) {
      const n = this.newlyTreated;
      this.newlyTreated = 0;
      void this.d.send({ type: 'count', n });
    }
    if (this.pendingLog.length && !this.logTimer) {
      const ms = this.d.logFlushMs ?? 300;
      this.logTimer = setTimeout(() => {
        this.logTimer = undefined;
        this.flushLog();
      }, ms);
    }
  }

  flushLog(): void {
    if (!this.pendingLog.length) return;
    const entries = this.pendingLog;
    this.pendingLog = [];
    void this.d.send({ type: 'log-hidden', entries });
  }
}

export function ruleKey(code: string, ruleId: string): string {
  if (/^[a-z][\w-]*:/.test(ruleId)) return ruleId;
  if (code === 'rule-domain') return `domain:${ruleId}`;
  if (code === 'rule-author') return `author:${ruleId}`;
  if (code === 'rule-pattern') return `pattern:${ruleId}`;
  if (code === 'rule-template') return `template:${ruleId}`;
  return `signal:${ruleId}`;
}

export function toEntry(rec: TreatedRecord): HiddenEntry {
  const e: HiddenEntry = {
    hash: rec.hash,
    kind: rec.item.kind,
    domain: rec.item.domain,
    snippet: rec.item.text.slice(0, 200),
    verdict: rec.verdict,
    signals: rec.signals,
    ts: rec.ts,
  };
  if (rec.item.url) e.url = rec.item.url;
  if (rec.item.title) e.title = rec.item.title;
  if (rec.item.authorId) e.authorId = rec.item.authorId;
  if (rec.item.linkDomain) e.linkDomain = rec.item.linkDomain;
  if (rec.ruleIds.length) e.ruleIds = rec.ruleIds;
  if (rec.decision) e.decision = rec.decision;
  return e;
}
