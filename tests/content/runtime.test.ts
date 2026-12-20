import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HiddenEntry, Request, Verdict } from '../../src/shared/types';
import { Engine, HASH_ATTR } from '../../src/content/scheduler';
import { OK_ATTR, Treatments, stubParts } from '../../src/content/treatment';
import { shadowOf } from '../../src/content/ui';
import { FakeIO, defaultHandler, fakeScore, fakeVerdict, installChrome, lastIO, makeItems, makeRuntime, sent, settings, settle, testAdapter, testRules } from './harness';

beforeEach(() => {
  document.body.innerHTML = '';
  document.querySelectorAll('bravest-pill, bravest-panel, bravest-banner').forEach((n) => n.remove());
  FakeIO.instances = [];
});

afterEach(() => {
  vi.useRealTimers();
});

describe('scheduler batching', () => {
  it('observes candidates with a ~600px rootMargin and scores only intersecting ones', async () => {
    const spy = installChrome(defaultHandler());
    makeItems(['SLOP one', 'clean two', 'SLOP three']);
    const rt = makeRuntime();
    rt.start();
    const io = lastIO();
    expect(io.opts?.rootMargin).toContain('600px');
    expect(io.observed.size).toBe(3);
    await settle();
    expect(sent(spy, 'cache-get')).toHaveLength(0);
    io.fire([document.getElementById('item-0')!]);
    await settle();
    expect(sent(spy, 'cache-get')).toHaveLength(1);
    expect(rt.treatments.list()).toHaveLength(1);
  });

  it('sends one cache-get per batch and treats slop, sending count and log-hidden', async () => {
    const spy = installChrome(defaultHandler());
    makeItems(['SLOP a', 'clean b', 'SLOP c', 'clean d', 'DECISIVE e']);
    const rt = makeRuntime();
    rt.start();
    lastIO().fire();
    await settle();
    const gets = sent(spy, 'cache-get') as Extract<Request, { type: 'cache-get' }>[];
    expect(gets).toHaveLength(1);
    expect(gets[0].hashes).toHaveLength(5);
    expect(rt.treatments.list().map((r) => r.el.id)).toEqual(['item-0', 'item-2', 'item-4']);
    const counts = sent(spy, 'count') as Extract<Request, { type: 'count' }>[];
    expect(counts.reduce((n, c) => n + c.n, 0)).toBe(3);
    await settle();
    const logs = sent(spy, 'log-hidden') as Extract<Request, { type: 'log-hidden' }>[];
    const entries: HiddenEntry[] = logs.flatMap((l) => l.entries);
    expect(entries).toHaveLength(3);
    const e0 = entries.find((e) => e.snippet === 'SLOP a')!;
    expect(e0.signals).toEqual(['template-opener', 'engagement-bait']);
    expect(e0.ruleIds).toEqual(['pattern:opener-x']);
    expect(e0.kind).toBe('post');
    expect(e0.verdict.isSlop).toBe(true);
    expect(typeof e0.ts).toBe('number');
    const e4 = entries.find((e) => e.snippet === 'DECISIVE e')!;
    expect(e4.ruleIds).toEqual(['domain:site.example']);
  });

  it('caps the log snippet at 200 characters', async () => {
    const spy = installChrome(defaultHandler());
    makeItems(['SLOP ' + 'x'.repeat(500)]);
    makeRuntime().start();
    lastIO().fire();
    await settle();
    const entries = (sent(spy, 'log-hidden') as Extract<Request, { type: 'log-hidden' }>[]).flatMap((l) => l.entries);
    expect(entries[0].snippet.length).toBe(200);
  });

  it('sends uncertain items to the judge with rawText/parentText intact, bounded in flight', async () => {
    const resolvers: ((v: unknown) => void)[] = [];
    const spy = installChrome(
      defaultHandler({
        judge: () => new Promise((r) => resolvers.push(r)),
      }),
    );
    makeItems(['MAYBE 1', 'MAYBE 2', 'MAYBE 3']);
    const rt = makeRuntime(settings(), {
      engineOverrides: {
        IO: FakeIO as unknown as typeof IntersectionObserver,
        raf: (cb) => setTimeout(cb, 0),
        location: { hostname: 'site.example', href: 'https://site.example/', pathname: '/' },
        debounceMs: 0,
        logFlushMs: 0,
        judgeChunk: 1,
        maxJudgeInFlight: 2,
      },
    });
    rt.start();
    lastIO().fire();
    await settle();
    let judges = sent(spy, 'judge') as Extract<Request, { type: 'judge' }>[];
    expect(judges).toHaveLength(2);
    expect(judges[0].items[0].item.rawText).toBe('RAW\nMAYBE 1');
    expect(judges[0].items[0].item.parentText).toBe('PARENT');
    expect(judges[0].items[0].item.timestamp).toBe(1700000000000);
    expect(judges[0].items[0].heuristics.score).toBe(0.5);
    const slop: Verdict = { isSlop: true, confidence: 0.8, reasonCode: 'model-judgement', shortLabel: 'Model: slop', layer: 2, engine: 'nano' };
    resolvers[0]({ verdicts: [slop] });
    await settle();
    judges = sent(spy, 'judge') as Extract<Request, { type: 'judge' }>[];
    expect(judges).toHaveLength(3);
    resolvers[1]({ verdicts: [null] });
    resolvers[2](undefined);
    await settle();
    expect(rt.treatments.list().map((r) => r.el.id)).toEqual(['item-0']);
    expect(rt.treatments.list()[0].verdict.layer).toBe(2);
  });

  it('reports how many posts were checked, sent to the AI, and its average time', async () => {
    const resolvers: ((v: unknown) => void)[] = [];
    installChrome(defaultHandler({ judge: () => new Promise((r) => resolvers.push(r)) }));
    makeItems(['MAYBE 1', 'MAYBE 2', 'clean 3', 'SLOP 4']);
    let clock = 1000;
    const rt = makeRuntime(settings(), {
      engineOverrides: {
        IO: FakeIO as unknown as typeof IntersectionObserver,
        raf: (cb) => setTimeout(cb, 0),
        location: { hostname: 'site.example', href: 'https://site.example/', pathname: '/' },
        debounceMs: 0,
        logFlushMs: 0,
        judgeChunk: 2,
        now: () => clock,
      },
    });
    rt.start();
    lastIO().fire();
    await settle();
    expect(rt.pageStats()).toEqual({ checked: 4, asked: 2, hidden: 1, last: null });
    clock += 3000;
    const clean: Verdict = { isSlop: false, confidence: 0.9, reasonCode: 'clean', shortLabel: 'Looks fine', layer: 2, engine: 'ollama' };
    resolvers[0]({ verdicts: [clean, clean] });
    await settle();
    expect(rt.pageStats()).toMatchObject({ asked: 2, last: { text: 'MAYBE 2', ms: 3000, slop: false } });
  });

  it('sends unsuspicious posts to the AI as a low-priority sweep on Strict only', async () => {
    const spy = installChrome(defaultHandler({ judge: () => new Promise(() => undefined) }));
    makeItems(['clean 1', 'MAYBE 2']);
    const rt = makeRuntime({ ...settings(), sensitivity: 'strict' }, {
      engineOverrides: {
        IO: FakeIO as unknown as typeof IntersectionObserver,
        raf: (cb) => setTimeout(cb, 0),
        location: { hostname: 'site.example', href: 'https://site.example/', pathname: '/' },
        debounceMs: 0,
        logFlushMs: 0,
        judgeChunk: 8,
        maxJudgeInFlight: 2,
      },
    });
    rt.start();
    lastIO().fire();
    await settle();
    const judges = sent(spy, 'judge') as Extract<Request, { type: 'judge' }>[];
    expect(judges).toHaveLength(2);
    expect(judges[0].items[0]).not.toHaveProperty('sweep');
    expect(judges[1].items[0]).toMatchObject({ sweep: true });

    document.body.innerHTML = '';
    FakeIO.instances = [];
    const spy2 = installChrome(defaultHandler({ judge: () => new Promise(() => undefined) }));
    makeItems(['clean 1', 'MAYBE 2']);
    const rt2 = makeRuntime({ ...settings(), sensitivity: 'balanced' });
    rt2.start();
    lastIO().fire();
    await settle();
    const judges2 = sent(spy2, 'judge') as Extract<Request, { type: 'judge' }>[];
    expect(judges2.flatMap((j) => j.items).some((i) => (i as { sweep?: boolean }).sweep)).toBe(false);
  });

  it('a cached user-override beats a decisive Layer 1 result', async () => {
    const override: Verdict = { isSlop: false, confidence: 1, reasonCode: 'user-override', shortLabel: 'Not slop (you)', layer: 1 };
    installChrome(defaultHandler({ 'cache-get': (req) => ({ verdicts: (req as Extract<Request, { type: 'cache-get' }>).hashes.map(() => override) }) }));
    makeItems(['DECISIVE x']);
    const rt = makeRuntime();
    rt.start();
    lastIO().fire();
    await settle();
    expect(rt.treatments.list()).toHaveLength(0);
  });

  it('a cached slop verdict is applied without Layer 1 deciding', async () => {
    const cached: Verdict = { isSlop: true, confidence: 0.77, reasonCode: 'model-judgement', shortLabel: 'Cached', layer: 2 };
    installChrome(defaultHandler({ 'cache-get': (req) => ({ verdicts: (req as Extract<Request, { type: 'cache-get' }>).hashes.map(() => cached) }) }));
    makeItems(['clean looking']);
    const rt = makeRuntime();
    rt.start();
    lastIO().fire();
    await settle();
    expect(rt.treatments.list()[0].verdict.shortLabel).toBe('Cached');
  });

  it('keeps each frame chunk within the time budget', async () => {
    installChrome(defaultHandler());
    makeItems(Array.from({ length: 10 }, (_, i) => `clean ${i}`));
    let t = 0;
    const frames: number[] = [];
    let processedInFrame = 0;
    const extract = vi.fn((el: Element, loc: { hostname: string; href: string }) => {
      processedInFrame++;
      return testAdapter.extract(el, loc);
    });
    const rt = makeRuntime(settings(), {
      adapter: { ...testAdapter, extract },
      engineOverrides: {
        IO: FakeIO as unknown as typeof IntersectionObserver,
        raf: (cb) =>
          setTimeout(() => {
            processedInFrame = 0;
            cb();
            frames.push(processedInFrame);
          }, 0),
        now: () => (t += 3),
        location: { hostname: 'site.example', href: 'https://site.example/', pathname: '/' },
        frameBudgetMs: 8,
        debounceMs: 0,
      },
    });
    rt.start();
    lastIO().fire();
    await settle(20);
    expect(extract).toHaveBeenCalledTimes(10);
    expect(Math.max(...frames)).toBeLessThanOrEqual(3);
    expect(frames.length).toBeGreaterThan(2);
  });

  it('ignores its own DOM mutations (no second pass after treatment)', async () => {
    installChrome(defaultHandler());
    makeItems(['SLOP a']);
    const extract = vi.fn(testAdapter.extract);
    const rt = makeRuntime(settings(), { adapter: { ...testAdapter, extract } });
    rt.start();
    lastIO().fire();
    await settle(10);
    expect(document.querySelector('bravest-stub')).not.toBeNull();
    expect(extract).toHaveBeenCalledTimes(1);
  });

  it('re-processes recycled nodes whose text changed', async () => {
    installChrome(defaultHandler());
    const [el] = makeItems(['SLOP original']);
    const rt = makeRuntime();
    rt.start();
    lastIO().fire();
    await settle();
    expect(rt.treatments.list()).toHaveLength(1);
    const firstHash = el.getAttribute(HASH_ATTR);
    el.textContent = 'a perfectly normal human post';
    await settle(10);
    expect(el.getAttribute(HASH_ATTR)).not.toBe(firstHash);
    expect(rt.treatments.list()).toHaveLength(0);
    expect(document.querySelector('bravest-stub')).toBeNull();
    expect(el.style.display).toBe('');
    el.textContent = 'SLOP again';
    await settle(10);
    expect(lastIO().observed.has(el)).toBe(true);
    lastIO().fire([el]);
    await settle(10);
    expect(rt.treatments.list()).toHaveLength(1);
  });

  it('picks up new candidates added by the page', async () => {
    installChrome(defaultHandler());
    const rt = makeRuntime();
    rt.start();
    makeItems(['SLOP late']);
    await settle(10);
    expect(lastIO().observed.size).toBe(1);
    lastIO().fire();
    await settle();
    expect(rt.treatments.list()).toHaveLength(1);
  });
});

describe('Not Slop and feedback', () => {
  it('stub Not Slop sends feedback + decide and is not re-hidden', async () => {
    const spy = installChrome(defaultHandler());
    const [el] = makeItems(['SLOP a']);
    el.setAttribute('data-author', '@bot');
    const rt = makeRuntime();
    rt.start();
    lastIO().fire();
    await settle();
    expect(stubParts(el.previousElementSibling!).buttons.map((b) => b.textContent)).toEqual(['Show']);
    stubParts(el.previousElementSibling!).buttons[0].click();
    const stub = el.previousElementSibling!;
    stubParts(stub).buttons.find((b) => b.textContent === 'Not slop')!.click();
    await settle();
    const fb = sent(spy, 'feedback')[0] as Extract<Request, { type: 'feedback' }>;
    expect(fb).toMatchObject({ type: 'feedback', verdict: 'not-slop', domain: 'site.example', authorId: '@bot' });
    expect(fb.hash).toBe(el.getAttribute(HASH_ATTR));
    expect(sent(spy, 'decide')[0]).toMatchObject({ type: 'decide', decision: 'not-slop', hash: fb.hash });
    expect(el.getAttribute(OK_ATTR)).toBe(fb.hash);
    el.appendChild(document.createTextNode(''));
    document.body.appendChild(document.createElement('div'));
    await settle(10);
    expect(rt.treatments.active()).toHaveLength(0);
    expect(el.style.display).toBe('');
  });

  it('Not Slop on one copy restores duplicates with the same hash', async () => {
    const spy = installChrome(defaultHandler());
    const [a, b] = makeItems(['SLOP dup', 'SLOP dup']);
    const rt = makeRuntime();
    rt.start();
    lastIO().fire();
    await settle();
    expect(rt.treatments.active()).toHaveLength(2);
    stubParts(a.previousElementSibling!).buttons[0].click();
    stubParts(a.previousElementSibling!).buttons.find((x) => x.textContent === 'Not slop')!.click();
    expect(rt.treatments.active()).toHaveLength(0);
    expect(b.style.display).toBe('');
    expect(sent(spy, 'feedback')).toHaveLength(1);
  });
});

describe('settings changes', () => {
  async function treatedRuntime() {
    const spy = installChrome(defaultHandler());
    const [el] = makeItems(['SLOP a', 'clean b']);
    const rt = makeRuntime();
    rt.start();
    lastIO().fire();
    await settle();
    return { spy, el, rt };
  }

  it('switching mode updates treatments live', async () => {
    const { el, rt } = await treatedRuntime();
    rt.applySettings(settings({ mode: 'dim' }));
    expect(el.style.getPropertyValue('opacity')).toBe('0.35');
    expect(document.querySelector('bravest-stub')!.getAttribute('data-variant')).toBe('badge');
  });

  it('pausing the domain reverts everything and stops observing', async () => {
    const { el, rt } = await treatedRuntime();
    rt.applySettings(settings({ pausedDomains: ['site.example'] }));
    expect(el.style.display).toBe('');
    expect(rt.treatments.list()).toHaveLength(0);
    expect(rt.engine.isRunning).toBe(false);
    expect(lastIO().disconnected).toBe(true);
  });

  it('disable then enable re-applies treatments without reload', async () => {
    const { el, rt } = await treatedRuntime();
    rt.applySettings(settings({ enabled: false }));
    expect(el.style.display).toBe('');
    rt.applySettings(settings({ enabled: true }));
    expect(rt.engine.isRunning).toBe(true);
    lastIO().fire();
    await settle();
    expect(el.style.display).toBe('none');
  });

  it('mode off reverts all treatments', async () => {
    const { el, rt } = await treatedRuntime();
    rt.applySettings(settings({ mode: 'off' }));
    expect(el.style.display).toBe('');
    expect(document.querySelector('bravest-stub')).toBeNull();
  });

  it('changing sensitivity re-scores from scratch', async () => {
    const { spy, rt } = await treatedRuntime();
    const before = sent(spy, 'cache-get').length;
    rt.applySettings(settings({ sensitivity: 'strict' }));
    lastIO().fire();
    await settle();
    expect(sent(spy, 'cache-get').length).toBeGreaterThan(before);
    expect(rt.treatments.list()).toHaveLength(1);
  });
});

describe('context invalidation', () => {
  it('stops silently when the extension is reloaded', async () => {
    installChrome(() => {
      throw new Error('Extension context invalidated.');
    });
    makeItems(['SLOP a']);
    const rt = makeRuntime();
    rt.start();
    lastIO().fire();
    await settle();
    expect(rt.isDead).toBe(true);
    expect(rt.engine.isRunning).toBe(false);
    expect(lastIO().disconnected).toBe(true);
  });

  it('stops when the runtime id disappears', async () => {
    installChrome(defaultHandler());
    makeItems(['SLOP a']);
    let valid = true;
    const rt = makeRuntime(settings(), { isContextValid: () => valid });
    rt.start();
    valid = false;
    lastIO().fire();
    await settle();
    expect(rt.isDead).toBe(true);
  });

  it('survives undefined responses', async () => {
    installChrome(() => undefined);
    makeItems(['SLOP a', 'MAYBE b']);
    const rt = makeRuntime();
    rt.start();
    lastIO().fire();
    await settle();
    expect(rt.treatments.list().map((r) => r.el.id)).toEqual(['item-0']);
  });
});

describe('page items', () => {
  it('shows a banner for a slop page and does not hide the page root', async () => {
    installChrome(defaultHandler());
    document.body.innerHTML = '<article id="page"><p class="item">SLOP inner</p></article>';
    const page = document.getElementById('page')!;
    const rt = makeRuntime(settings(), {
      adapter: {
        ...testAdapter,
        page: (doc, loc) => ({ root: page, item: { kind: 'article', domain: loc.hostname, text: 'SLOP page body' } }),
      },
    });
    rt.start();
    await settle();
    expect(document.querySelector('bravest-banner')).not.toBeNull();
    expect(page.style.display).toBe('');
    lastIO().fire();
    await settle();
    expect(rt.treatments.list()).toHaveLength(1);
    expect(rt.treatments.list()[0].page).toBe(true);
  });
});

describe('engine direct', () => {
  it('works without IntersectionObserver by processing immediately', async () => {
    const send = vi.fn(async (req: Request) => (req.type === 'cache-get' ? { verdicts: [] } : { ok: true })) as never;
    makeItems(['SLOP a']);
    const tr = new Treatments({ onDecision: vi.fn(), onChange: vi.fn() }, 'hide');
    const eng = new Engine(
      {
        adapter: testAdapter,
        treatments: tr,
        send,
        hashItem: (d, t) => d + t,
        scoreItem: fakeScore,
        toVerdict: fakeVerdict,
        rules: testRules,
        IO: undefined,
        raf: (cb) => setTimeout(cb, 0),
        location: { hostname: 'site.example', href: 'https://site.example/', pathname: '/' },
      },
      settings(),
    );
    (eng as unknown as { d: { IO: undefined } }).d.IO = undefined;
    const g = globalThis as unknown as { IntersectionObserver?: unknown };
    const saved = g.IntersectionObserver;
    delete g.IntersectionObserver;
    try {
      eng.start();
      await settle();
    } finally {
      if (saved) g.IntersectionObserver = saved;
    }
    expect(tr.list()).toHaveLength(1);
    expect(shadowOf(document.body)).toBeUndefined();
    eng.kill();
    tr.revertAll();
  });
});

describe('regressions', () => {
  it('a settings change on a paused domain does not restart the engine', async () => {
    installChrome(defaultHandler());
    makeItems(['SLOP a']);
    const rt = makeRuntime(settings({ pausedDomains: ['site.example'] }));
    rt.start();
    expect(rt.engine.isRunning).toBe(false);
    rt.applySettings(settings({ pausedDomains: ['site.example'], sensitivity: 'strict', blockedAuthors: ['@x'] }));
    await settle();
    expect(rt.engine.isRunning).toBe(false);
    expect(rt.treatments.list()).toHaveLength(0);
    rt.applySettings(settings({ enabled: false, sensitivity: 'chill' }));
    expect(rt.engine.isRunning).toBe(false);
  });

  it('host mutations that do not change an item do not re-send cache-get or judge', async () => {
    const spy = installChrome(defaultHandler());
    const [el] = makeItems(['MAYBE stable']);
    const counter = document.createElement('span');
    counter.className = 'ticker';
    el.after(counter);
    const rt = makeRuntime();
    rt.start();
    lastIO().fire();
    await settle();
    expect(sent(spy, 'cache-get')).toHaveLength(1);
    expect(sent(spy, 'judge')).toHaveLength(1);
    for (let i = 0; i < 3; i++) {
      el.appendChild(document.createComment(String(i)));
      counter.textContent = String(i);
      await settle(4);
      lastIO().fire();
      await settle(4);
    }
    expect(sent(spy, 'cache-get')).toHaveLength(1);
    expect(sent(spy, 'judge')).toHaveLength(1);
    expect(rt.treatments.list()).toHaveLength(0);
  });

  it('count and log-hidden are not inflated by disable/enable or mode cycles', async () => {
    const spy = installChrome(defaultHandler());
    makeItems(['SLOP a', 'SLOP b']);
    const rt = makeRuntime();
    rt.start();
    lastIO().fire();
    await settle();
    rt.applySettings(settings({ enabled: false }));
    rt.applySettings(settings({ enabled: true }));
    lastIO().fire();
    await settle();
    rt.applySettings(settings({ mode: 'off' }));
    rt.applySettings(settings({ mode: 'collapse' }));
    lastIO().fire();
    await settle();
    expect(rt.treatments.list()).toHaveLength(2);
    const total = (sent(spy, 'count') as Extract<Request, { type: 'count' }>[]).reduce((n, c) => n + c.n, 0);
    expect(total).toBe(2);
    const entries = (sent(spy, 'log-hidden') as Extract<Request, { type: 'log-hidden' }>[]).flatMap((l) => l.entries);
    expect(entries).toHaveLength(2);
  });

  it('drops records for elements the page removed', async () => {
    installChrome(defaultHandler());
    const [el] = makeItems(['SLOP a', 'SLOP b']);
    const rt = makeRuntime();
    rt.start();
    lastIO().fire();
    await settle();
    expect(rt.treatments.list()).toHaveLength(2);
    el.remove();
    await settle(10);
    expect(rt.treatments.list()).toHaveLength(1);
    expect(document.querySelectorAll('bravest-stub')).toHaveLength(1);
  });
});
