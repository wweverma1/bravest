import { vi } from 'vitest';
import type { CompiledRules, ContentItem, HeuristicResult, Request, Settings, Verdict } from '../../src/shared/types';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import { send } from '../../src/shared/messaging';
import type { BravestAdapter } from '../../src/adapters/util';
import { Runtime } from '../../src/content/runtime';

export class FakeIO {
  static instances: FakeIO[] = [];
  observed = new Set<Element>();
  disconnected = false;
  constructor(public cb: IntersectionObserverCallback, public opts?: IntersectionObserverInit) {
    FakeIO.instances.push(this);
  }
  observe(el: Element) {
    this.observed.add(el);
  }
  unobserve(el: Element) {
    this.observed.delete(el);
  }
  disconnect() {
    this.disconnected = true;
    this.observed.clear();
  }
  takeRecords() {
    return [];
  }
  fire(els: Element[] = [...this.observed]) {
    const entries = els.map((target) => ({ target, isIntersecting: true }) as unknown as IntersectionObserverEntry);
    this.cb(entries, this as unknown as IntersectionObserver);
  }
}

export const testRules: CompiledRules = {
  version: 'test',
  domains: [],
  authors: [],
  patterns: [{ id: 'opener-x', source: 'x', flags: 'i', weight: 0.5, code: 'template-opener', label: 'Generic AI template' }],
};

export function fakeScore(item: ContentItem): HeuristicResult {
  const t = item.text;
  if (t.includes('DECISIVE')) return { score: 1, decisive: true, signals: [{ code: 'rule-domain', weight: 1, detail: 'Content farm · community list' }] };
  if (t.includes('SLOP')) return { score: 0.9, decisive: false, signals: [{ code: 'template-opener', weight: 0.5, detail: 'Generic AI template · opener-x' }, { code: 'engagement-bait', weight: 0.2 }] };
  if (t.includes('MAYBE')) return { score: 0.5, decisive: false, signals: [{ code: 'template-cadence', weight: 0.3 }] };
  return { score: 0.05, decisive: false, signals: [] };
}

export function fakeVerdict(r: HeuristicResult): Verdict {
  if (!r.decisive && r.score < 0.7) return { isSlop: false, confidence: 1 - r.score, reasonCode: 'clean', shortLabel: 'Looks human', layer: 1 };
  return { isSlop: true, confidence: r.decisive ? 0.99 : r.score, reasonCode: r.signals[0]?.code ?? 'template-opener', shortLabel: 'Generic AI template', layer: 1 };
}

export const testAdapter: BravestAdapter = {
  id: 'generic',
  matches: () => true,
  itemSelector: '.item',
  extract(el, loc) {
    const text = (el.textContent ?? '').trim();
    if (!text) return null;
    return { kind: 'post', domain: loc.hostname, text, rawText: `RAW\n${text}`, parentText: 'PARENT', authorId: el.getAttribute('data-author') ?? undefined, timestamp: 1700000000000 };
  },
};

export type Handler = (req: Request) => unknown;

export function installChrome(handler: Handler) {
  const sendMessage = vi.fn(async (req: Request) => handler(req));
  (globalThis as unknown as { chrome: unknown }).chrome = {
    runtime: { id: 'test', sendMessage, onMessage: { addListener: vi.fn(), removeListener: vi.fn() } },
    storage: { onChanged: { addListener: vi.fn(), removeListener: vi.fn() } },
  };
  return sendMessage;
}

export function sent(spy: ReturnType<typeof installChrome>, type: Request['type']): Request[] {
  return spy.mock.calls.map((c) => c[0] as Request).filter((r) => r.type === type);
}

export function settings(patch: Partial<Settings> = {}): Settings {
  return { ...DEFAULT_SETTINGS, ...patch };
}

export function makeItems(texts: string[], parent: Element = document.body): HTMLElement[] {
  return texts.map((t, i) => {
    const d = document.createElement('div');
    d.className = 'item';
    d.id = `item-${i}`;
    d.textContent = t;
    parent.appendChild(d);
    return d;
  });
}

export async function settle(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setTimeout(r, 0));
}

export function makeRuntime(s: Settings = settings(), overrides: Partial<ConstructorParameters<typeof Runtime>[0]> = {}): Runtime {
  return new Runtime(
    {
      adapter: testAdapter,
      rawSend: send,
      hashItem: (domain, text) => `${domain}|${text}`,
      scoreItem: fakeScore,
      toVerdict: fakeVerdict,
      rules: testRules,
      hostname: 'site.example',
      isContextValid: () => true,
      engineOverrides: {
        IO: FakeIO as unknown as typeof IntersectionObserver,
        raf: (cb) => setTimeout(cb, 0),
        location: { hostname: 'site.example', href: 'https://site.example/', pathname: '/' },
        debounceMs: 0,
        logFlushMs: 0,
      },
      ...overrides,
    },
    s,
  );
}

export function lastIO(): FakeIO {
  return FakeIO.instances[FakeIO.instances.length - 1];
}

export function defaultHandler(over: Partial<Record<Request['type'], (req: Request) => unknown>> = {}): Handler {
  return (req) => {
    const h = over[req.type];
    if (h) return h(req);
    switch (req.type) {
      case 'cache-get':
        return { verdicts: req.hashes.map(() => null) };
      case 'judge':
        return { verdicts: req.items.map(() => null) };
      default:
        return { ok: true };
    }
  };
}
