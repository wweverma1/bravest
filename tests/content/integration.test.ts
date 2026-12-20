import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ContentItem, HeuristicResult, Request } from '../../src/shared/types';
import type { ScoreCtx } from '../../src/content/scheduler';
import { AUTHORS_REFRESH_MS, parseAuthorSnapshot, ruleKey } from '../../src/content/scheduler';
import { google } from '../../src/adapters/google';
import { youtube } from '../../src/adapters/youtube';
import { stubParts } from '../../src/content/treatment';
import { shadowOf } from '../../src/content/ui';
import { FakeIO, defaultHandler, fakeScore, installChrome, lastIO, makeItems, makeRuntime as makeRuntimeRaw, sent, settings, settle, testAdapter } from './harness';

afterEach(() => {
  for (const rt of live.splice(0)) {
    rt.treatments.revertAll();
    rt.shutdown();
  }
});

const live: ReturnType<typeof makeRuntimeRaw>[] = [];
function makeRuntime(...args: Parameters<typeof makeRuntimeRaw>) {
  const rt = makeRuntimeRaw(...args);
  live.push(rt);
  return rt;
}

beforeEach(() => {
  document.body.innerHTML = '';
  document.querySelectorAll('bravest-pill, bravest-panel, bravest-banner').forEach((n) => n.remove());
  FakeIO.instances = [];
});

class FakeSession {
  seen: string[] = [];
}

describe('detection context', () => {
  it('creates one session index per page and passes it, the author snapshot and now to scoreItem', async () => {
    const snapshot = { '@bot': { slopEvidence: 3, cleanEvidence: 0, updatedAt: 5 } };
    installChrome(defaultHandler({ 'get-author-snapshot': () => snapshot }));
    const ctxs: ScoreCtx[] = [];
    const makeSession = vi.fn(() => new FakeSession());
    makeItems(['clean a', 'clean b']);
    const rt = makeRuntime(settings(), {
      makeSession,
      scoreItem: (item: ContentItem, ctx: ScoreCtx) => {
        ctxs.push(ctx);
        return fakeScore(item);
      },
    });
    rt.start();
    await settle();
    lastIO().fire();
    await settle();
    expect(makeSession).toHaveBeenCalledTimes(1);
    expect(ctxs.length).toBe(2);
    expect(ctxs[0].session).toBeInstanceOf(FakeSession);
    expect(ctxs[0].session).toBe(ctxs[1].session);
    expect(ctxs[0].authors).toEqual(snapshot);
    expect(typeof ctxs[0].now).toBe('number');
    rt.engine.reset();
    expect(rt.engine.sessionIndex).toBe(ctxs[0].session);
  });

  it('refreshes the author snapshot at most every two minutes and tolerates failures', async () => {
    let t = 1_000_000;
    let fail = true;
    const spy = installChrome(
      defaultHandler({
        'get-author-snapshot': () => {
          if (fail) throw new Error('nope');
          return { '@x': { slopEvidence: 1, cleanEvidence: 0, updatedAt: 1 } };
        },
      }),
    );
    const rt = makeRuntime(settings(), { engineOverrides: { IO: FakeIO as unknown as typeof IntersectionObserver, raf: (cb) => setTimeout(cb, 0), location: { hostname: 'site.example', href: 'https://site.example/', pathname: '/' }, debounceMs: 0, logFlushMs: 0, clock: () => t } });
    rt.start();
    await settle();
    expect(sent(spy, 'get-author-snapshot')).toHaveLength(1);
    expect(rt.engine.authorSnapshot).toBeUndefined();
    rt.engine.scan();
    expect(sent(spy, 'get-author-snapshot')).toHaveLength(1);
    fail = false;
    t += AUTHORS_REFRESH_MS;
    rt.engine.scan();
    await settle();
    expect(sent(spy, 'get-author-snapshot')).toHaveLength(2);
    expect(rt.engine.authorSnapshot).toEqual({ '@x': { slopEvidence: 1, cleanEvidence: 0, updatedAt: 1 } });
    expect(parseAuthorSnapshot({ ok: true })).toBeUndefined();
    expect(parseAuthorSnapshot([1])).toBeUndefined();
  });

  it('uses structured ruleIds and falls back to detail parsing', async () => {
    const spy = installChrome(defaultHandler());
    makeItems(['RULED one', 'SLOP two']);
    const score = (item: ContentItem): HeuristicResult =>
      item.text.includes('RULED')
        ? { score: 1, decisive: true, signals: [{ code: 'rule-pattern', weight: 1, detail: 'x', ruleId: 'pattern:abc' }, { code: 'crowd-callout', weight: 0.5, ruleId: 'crowd' }] }
        : fakeScore(item);
    const rt = makeRuntime(settings(), { scoreItem: score });
    rt.start();
    lastIO().fire();
    await settle();
    const log = sent(spy, 'log-hidden') as Extract<Request, { type: 'log-hidden' }>[];
    const entries = log.flatMap((l) => l.entries);
    expect(entries.find((e) => e.snippet === 'RULED one')!.ruleIds).toEqual(['pattern:abc', 'signal:crowd']);
    expect(entries.find((e) => e.snippet === 'SLOP two')!.ruleIds).toEqual(['pattern:opener-x']);
    expect(ruleKey('rule-domain', 'farm.example')).toBe('domain:farm.example');
  });

  it('re-scores a thread item when more replies appear, without changing its hash', async () => {
    installChrome(defaultHandler());
    const seen: number[] = [];
    const adapter = {
      ...testAdapter,
      extract(el: Element, loc: { hostname: string; href: string }) {
        const base = testAdapter.extract(el, loc);
        if (!base || !el.classList.contains('thread')) return base;
        return { ...base, replyTexts: Array.from(document.querySelectorAll('.reply')).map((r) => r.textContent ?? '') };
      },
    };
    const [post] = makeItems(['clean thread post']);
    post.classList.add('thread');
    const rt = makeRuntime(settings(), {
      adapter,
      scoreItem: (item: ContentItem) => {
        if (item.text === 'clean thread post') seen.push(item.replyTexts?.length ?? -1);
        return fakeScore(item);
      },
      engineOverrides: { raf: (cb) => setTimeout(cb, 0), location: { hostname: 'site.example', href: 'https://site.example/', pathname: '/' }, debounceMs: 0, logFlushMs: 0 },
    });
    rt.start();
    await settle();
    expect(seen).toEqual([0]);
    const r = document.createElement('div');
    r.className = 'item reply';
    r.textContent = 'a reply';
    document.body.appendChild(r);
    rt.engine.scan();
    await settle();
    expect(seen).toEqual([0, 1]);
    rt.engine.scan();
    await settle();
    expect(seen).toEqual([0, 1]);
  });
});

describe('AI Overview preference', () => {
  function overviewDom() {
    document.body.innerHTML = '<div id="rcnt"><div id="aio" data-bravest-kind="ai-overview"><h2>AI Overview</h2><p>Laptops are portable computers that many people use for work and school every day.</p></div><div id="rso"></div></div>';
  }

  function overviewRuntime(on: boolean) {
    const spy = installChrome(defaultHandler());
    overviewDom();
    const rt = makeRuntime(settings({ collapseAiOverviews: on }), {
      adapter: google,
      engineOverrides: {
        IO: FakeIO as unknown as typeof IntersectionObserver,
        raf: (cb) => setTimeout(cb, 0),
        location: { hostname: 'www.google.com', href: 'https://www.google.com/search?q=laptops', pathname: '/search' },
        debounceMs: 0,
        logFlushMs: 0,
      },
    });
    rt.start();
    lastIO().fire();
    return { spy, rt };
  }

  it('leaves the AI Overview alone when the setting is off', async () => {
    const { spy } = overviewRuntime(false);
    await settle();
    expect(document.querySelector('bravest-stub')).toBeNull();
    expect(sent(spy, 'cache-get')).toHaveLength(0);
  });

  it('collapses it with an AI Overview stub when on, without counting it as slop', async () => {
    const { spy, rt } = overviewRuntime(true);
    await settle();
    const aio = document.getElementById('aio')!;
    expect(aio.style.display).toBe('none');
    const stub = aio.previousElementSibling!;
    expect(stubParts(stub).text).toContain("Google's AI answer");
    expect(stubParts(stub).buttons.map((b) => b.textContent)).toEqual(['Show']);
    expect(sent(spy, 'count')).toHaveLength(0);
    expect(sent(spy, 'judge')).toHaveLength(0);
    stubParts(stub).buttons[0].click();
    expect(stubParts(aio.previousElementSibling!).buttons.map((b) => b.textContent)).toEqual(['Hide again']);
    rt.applySettings(settings({ collapseAiOverviews: false }));
    await settle();
    lastIO().fire();
    await settle();
    expect(aio.style.display).toBe('');
    expect(document.querySelector('bravest-stub')).toBeNull();
  });
});

describe('live appearance settings', () => {
  it('re-themes stubs, pill and quips live and loads quips once', async () => {
    const spy = installChrome(defaultHandler({ 'get-quips': () => ({ version: 'v', quips: [{ id: 'a', text: 'Hello from the quip set.' }] }) }));
    const [el] = makeItems(['SLOP a']);
    const rt = makeRuntime(settings({ placeholderStyle: 'quip', theme: 'vellum' }));
    rt.start();
    lastIO().fire();
    await settle();
    expect(sent(spy, 'get-quips')).toHaveLength(1);
    const root = () => shadowOf(el.previousElementSibling!)!;
    expect(root().querySelector('[data-quip]')!.textContent).toBe('Hello from the quip set.');
    expect(el.previousElementSibling!.getAttribute('data-theme')).toBe('vellum');
    rt.applySettings(settings({ placeholderStyle: 'quip', theme: 'spartan' }));
    expect(el.previousElementSibling!.getAttribute('data-theme')).toBe('spartan');
    expect(el.previousElementSibling!.getAttribute('data-palette')).toBe('night');
    expect(document.querySelector('bravest-pill')!.getAttribute('data-theme')).toBe('spartan');
    rt.applySettings(settings({ placeholderStyle: 'quip', theme: 'spartan', quipsInStubs: false }));
    expect(root().querySelector('[data-quip]')).toBeNull();
    expect(sent(spy, 'get-quips')).toHaveLength(1);
  });

  it('falls back to built-in quips when the background has none', async () => {
    installChrome(defaultHandler());
    const [el] = makeItems(['SLOP a']);
    const rt = makeRuntime(settings({ placeholderStyle: 'quip' }));
    rt.start();
    lastIO().fire();
    await settle();
    expect(shadowOf(el.previousElementSibling!)!.querySelector('[data-quip]')!.textContent!.length).toBeGreaterThan(3);
    expect(rt.treatments.quips.loaded).toBe(false);
  });
});

describe('review pill visor scan', () => {
  it('scans when the count grows, at most once every 4 seconds', async () => {
    installChrome(defaultHandler());
    makeItems(['SLOP a']);
    const rt = makeRuntime();
    let t = 0;
    (rt.review as unknown as { clock: () => number }).clock = () => t;
    rt.start();
    lastIO().fire();
    await settle();
    expect(rt.review.scans).toBe(1);
    makeItems(['SLOP b']);
    t = 1000;
    rt.engine.scan();
    lastIO().fire();
    await settle();
    expect(document.querySelector('bravest-pill') && shadowOf(document.querySelector('bravest-pill')!)!.textContent).toContain('2 hidden');
    expect(rt.review.scans).toBe(1);
    makeItems(['SLOP c']);
    t = 5000;
    rt.engine.scan();
    lastIO().fire();
    await settle();
    expect(rt.review.scans).toBe(2);
  });
});

describe('page items on single-page apps', () => {
  const watch = { hostname: 'www.youtube.com', href: 'https://www.youtube.com/watch?v=DDDDDDDDDDD', pathname: '/watch' };

  function ytRuntime() {
    const spy = installChrome(defaultHandler());
    const rt = makeRuntime(settings(), {
      adapter: youtube,
      hostname: 'www.youtube.com',
      engineOverrides: { IO: FakeIO as unknown as typeof IntersectionObserver, raf: (cb) => setTimeout(cb, 0), location: watch, debounceMs: 0, logFlushMs: 0 },
    });
    return { spy, rt };
  }

  function metadata(title: string) {
    const m = document.createElement('ytd-watch-metadata');
    m.innerHTML = `<div id="title"><h1>${title}</h1></div><div id="description-inline-expander">desc</div>`;
    document.body.appendChild(m);
    return m;
  }

  it('picks up a watch page whose metadata renders after start', async () => {
    const { rt } = ytRuntime();
    rt.start();
    await settle();
    expect(document.querySelector('bravest-banner')).toBeNull();
    metadata('DECISIVE robot video');
    rt.engine.scan();
    await settle();
    const banner = document.querySelector('bravest-banner')!;
    expect(shadowOf(banner)!.textContent).toContain('This video looks made by AI');
  });

  it('re-extracts when the same root changes to a new video in place', async () => {
    const m = metadata('a calm human video');
    const { rt } = ytRuntime();
    rt.start();
    await settle();
    expect(document.querySelector('bravest-banner')).toBeNull();
    m.querySelector('h1')!.textContent = 'DECISIVE next video';
    rt.engine.scan();
    await settle();
    expect(document.querySelector('bravest-banner')).not.toBeNull();
  });
});

describe('reply growth after a clean judgement', () => {
  it('a later decisive reply signal overrides a cached clean verdict, but not a user override', async () => {
    installChrome(
      defaultHandler({
        judge: (req) => ({ verdicts: (req as Extract<Request, { type: 'judge' }>).items.map(() => ({ isSlop: false, confidence: 0.8, reasonCode: 'clean', shortLabel: 'Looks fine', layer: 2 })) }),
      }),
    );
    const adapter = {
      ...testAdapter,
      extract(el: Element, loc: { hostname: string; href: string }) {
        const base = testAdapter.extract(el, loc);
        if (!base || !el.classList.contains('thread')) return base;
        return { ...base, replyTexts: Array.from(document.querySelectorAll('.reply')).map((r) => r.textContent ?? '') };
      },
    };
    const [post] = makeItems(['MAYBE thread post']);
    post.classList.add('thread');
    const score = (item: ContentItem): HeuristicResult =>
      item.replyTexts?.some((r) => r.includes('chatgpt')) ? { score: 1, decisive: true, signals: [{ code: 'crowd-callout', weight: 1, ruleId: 'crowd' }] } : fakeScore(item);
    const rt = makeRuntime(settings(), {
      adapter,
      scoreItem: score,
      engineOverrides: { raf: (cb) => setTimeout(cb, 0), location: { hostname: 'site.example', href: 'https://site.example/', pathname: '/' }, debounceMs: 0, logFlushMs: 0 },
    });
    rt.start();
    await settle();
    expect(rt.treatments.list()).toHaveLength(0);
    const r = document.createElement('div');
    r.className = 'item reply';
    r.textContent = 'this is chatgpt';
    document.body.appendChild(r);
    rt.engine.scan();
    await settle();
    const rec = rt.treatments.forElement(post)!;
    expect(rec).toBeDefined();
    expect(rec.verdict.reasonCode).toBe('crowd-callout');
  });

  it('keeps a user override even when replies grow', async () => {
    installChrome(defaultHandler({ 'cache-get': (req) => ({ verdicts: (req as Extract<Request, { type: 'cache-get' }>).hashes.map(() => ({ isSlop: false, confidence: 1, reasonCode: 'user-override', shortLabel: 'Not slop (you)', layer: 1 })) }) }));
    const adapter = {
      ...testAdapter,
      extract(el: Element, loc: { hostname: string; href: string }) {
        const base = testAdapter.extract(el, loc);
        if (!base || !el.classList.contains('thread')) return base;
        return { ...base, replyTexts: Array.from(document.querySelectorAll('.reply')).map((r) => r.textContent ?? '') };
      },
    };
    const [post] = makeItems(['clean thread post']);
    post.classList.add('thread');
    const rt = makeRuntime(settings(), {
      adapter,
      scoreItem: (item: ContentItem) => (item.replyTexts?.length ? { score: 1, decisive: true, signals: [{ code: 'crowd-callout', weight: 1 }] } : fakeScore(item)),
      engineOverrides: { raf: (cb) => setTimeout(cb, 0), location: { hostname: 'site.example', href: 'https://site.example/', pathname: '/' }, debounceMs: 0, logFlushMs: 0 },
    });
    rt.start();
    await settle();
    const r = document.createElement('div');
    r.className = 'item reply';
    r.textContent = 'chatgpt wrote this';
    document.body.appendChild(r);
    rt.engine.scan();
    await settle();
    expect(rt.treatments.forElement(post)).toBeUndefined();
  });
});
