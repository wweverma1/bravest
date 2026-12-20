import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Verdict } from '../../src/shared/types';
import { OK_ATTR, TREAT_ATTR, Treatments, pageBarParts, plainReason, stubParts, type Appearance, type TreatedRecord } from '../../src/content/treatment';
import { QuipBook, cleanQuip, parseQuipSet } from '../../src/content/quips';
import { MAX_PIECES, floorPoint, hopPath, planStack, STACK_FOOTER } from '../../src/content/stack';
import { luminance, parseColor, shadowOf, themeFor } from '../../src/content/ui';

const verdict: Verdict = { isSlop: true, confidence: 0.91, reasonCode: 'template-opener', shortLabel: 'Generic AI template', layer: 1 };

function record(target: HTMLElement, over: Partial<TreatedRecord> = {}): TreatedRecord {
  return {
    el: target,
    target,
    hash: 'h1',
    item: { hash: 'h1', kind: 'post', domain: 'site.example', text: 'Some slop text', authorId: '@a' },
    verdict,
    signals: ['template-opener', 'engagement-bait'],
    ruleIds: [],
    ts: 1,
    page: false,
    state: 'hidden',
    ...over,
  };
}

function setup(mode: 'dim' | 'collapse' | 'hide' = 'collapse', look: Partial<Appearance> = { placeholder: 'quip' }, quips?: QuipBook) {
  document.body.innerHTML = '<div id="wrap"><div id="t" style="color: red; display: flex">content</div></div>';
  const hooks = { onDecision: vi.fn(), onChange: vi.fn() };
  const tr = new Treatments(hooks, mode, look, quips);
  const target = document.getElementById('t') as HTMLElement;
  return { tr, hooks, target };
}

function fakeHeight(target: HTMLElement, height: number) {
  target.getBoundingClientRect = () => ({ top: 2000, bottom: 2000 + height, left: 0, right: 600, width: 600, height, x: 0, y: 2000, toJSON: () => ({}) }) as DOMRect;
}

function mockReducedMotion(reduce: boolean) {
  window.matchMedia = ((q: string) => ({ matches: reduce && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
}

afterEach(() => {
  delete (window as unknown as { matchMedia?: unknown }).matchMedia;
  delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
});

describe('treatments', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('collapse hides the original and shows only Show plus a plain reason', () => {
    const { tr, target } = setup('collapse');
    tr.add(record(target));
    expect(target.style.getPropertyValue('display')).toBe('none');
    expect(target.style.getPropertyPriority('display')).toBe('important');
    expect(target.getAttribute(TREAT_ATTR)).toBe('collapse');
    const stub = target.previousElementSibling!;
    expect(stub.tagName).toBe('BRAVEST-STUB');
    expect(stub.getAttribute('data-variant')).toBe('quip');
    const { text, buttons } = stubParts(stub);
    expect(text).toContain('reads like a chatbot wrote it');
    expect(text).toContain('91%');
    expect(buttons.map((b) => b.textContent)).toEqual(['Show']);
    expect(buttons[0].className).toContain('primary');
    expect(buttons.every((b) => b.type === 'button' && !!b.getAttribute('aria-label'))).toBe(true);
    const root = shadowOf(stub)!;
    expect(root.querySelector('svg.mark')).not.toBeNull();
    expect(root.querySelector('.bar')!.getAttribute('title')).toContain('template-opener');
  });

  it('uses everyday words for every reason', () => {
    expect(plainReason({ verdict: { ...verdict, reasonCode: 'template-cluster' } })).toBe('same post copy-pasted around');
    expect(plainReason({ verdict, pref: 'ai-overview' })).toBe("Google's AI answer");
  });

  it('revert restores original inline styles exactly', () => {
    const { tr, target } = setup('collapse');
    tr.add(record(target));
    tr.revertAll();
    expect(target.style.getPropertyValue('display')).toBe('flex');
    expect(target.style.getPropertyPriority('display')).toBe('');
    expect(target.style.getPropertyValue('color')).toBe('red');
    expect(target.hasAttribute(TREAT_ATTR)).toBe(false);
    expect(document.querySelector('bravest-stub')).toBeNull();
  });

  it('Show reveals in place with an attached bar: Hide again, then Not slop on the right', () => {
    const { tr, target } = setup('collapse');
    tr.add(record(target));
    stubParts(target.previousElementSibling!).buttons[0].click();
    expect(target.style.getPropertyValue('display')).toBe('flex');
    const bar = target.previousElementSibling!;
    expect(bar.getAttribute('data-variant')).toBe('shown');
    const shown = stubParts(bar);
    expect(shown.text).toContain('Hidden by Bravest');
    expect(shown.buttons.map((b) => b.textContent)).toEqual(['Hide again', 'Not slop']);
    expect(shown.buttons[1].className).toContain('primary');
    shown.buttons[0].click();
    expect(target.style.getPropertyValue('display')).toBe('none');
  });

  it('Not slop (after Show) keeps content shown, marks the element and calls the decision hook', () => {
    const { tr, target, hooks } = setup('collapse');
    const rec = record(target);
    tr.add(rec);
    stubParts(target.previousElementSibling!).buttons[0].click();
    stubParts(target.previousElementSibling!).buttons[1].click();
    expect(hooks.onDecision).toHaveBeenCalledWith(rec, 'not-slop');
    expect(target.style.getPropertyValue('display')).toBe('flex');
    expect(target.getAttribute(OK_ATTR)).toBe('h1');
    expect(document.querySelector('bravest-stub')).toBeNull();
    expect(tr.active()).toEqual([]);
  });

  it('dim fades and desaturates, restores on hover, with a single Show badge', () => {
    const { tr, target } = setup('dim');
    tr.add(record(target));
    expect(target.style.getPropertyValue('opacity')).toBe('0.35');
    expect(target.style.getPropertyValue('filter')).toContain('grayscale');
    target.dispatchEvent(new Event('mouseenter'));
    expect(target.style.getPropertyValue('opacity')).toBe('1');
    expect(target.style.getPropertyValue('filter')).toBe('none');
    target.dispatchEvent(new Event('mouseleave'));
    expect(target.style.getPropertyValue('opacity')).toBe('0.35');
    const badge = target.previousElementSibling!;
    expect(badge.getAttribute('data-variant')).toBe('badge');
    expect(stubParts(badge).buttons).toHaveLength(1);
    expect(stubParts(badge).text).toBe('Show');
    tr.revertAll();
    expect(target.style.getPropertyValue('opacity')).toBe('');
    target.dispatchEvent(new Event('mouseenter'));
    expect(target.style.getPropertyValue('opacity')).toBe('');
  });

  it('hide removes content from flow but leaves a seam that opens on focus and hover', () => {
    const { tr, target } = setup('hide');
    tr.add(record(target));
    expect(target.style.getPropertyValue('display')).toBe('none');
    expect(target.getAttribute(TREAT_ATTR)).toBe('hide');
    const seam = target.previousElementSibling as HTMLElement;
    expect(seam.getAttribute('data-variant')).toBe('seam');
    expect(seam.hasAttribute('data-open')).toBe(false);
    const root = shadowOf(seam)!;
    expect(root.querySelector('.seam .dot')).not.toBeNull();
    const show = root.querySelector('button')!;
    expect(show.textContent).toBe('Show');
    show.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
    expect(seam.hasAttribute('data-open')).toBe(true);
    show.dispatchEvent(new FocusEvent('focusout', { bubbles: true, composed: true }));
    expect(seam.hasAttribute('data-open')).toBe(false);
    seam.dispatchEvent(new Event('mouseenter'));
    expect(seam.hasAttribute('data-open')).toBe(true);
    expect(tr.list().length).toBe(1);
    tr.revertAll();
    expect(target.style.getPropertyValue('display')).toBe('flex');
  });

  it('switches modes live', () => {
    const { tr, target } = setup('collapse');
    tr.add(record(target));
    tr.setMode('dim');
    expect(target.previousElementSibling!.getAttribute('data-variant')).toBe('badge');
    expect(target.style.getPropertyValue('display')).toBe('flex');
    expect(target.style.getPropertyValue('opacity')).toBe('0.35');
    tr.setMode('hide');
    expect(target.style.getPropertyValue('opacity')).toBe('');
    expect(target.style.getPropertyValue('display')).toBe('none');
    tr.setMode('off');
    expect(target.style.getPropertyValue('display')).toBe('flex');
    expect(document.querySelector('bravest-stub')).toBeNull();
    tr.setMode('collapse');
    expect(document.querySelectorAll('bravest-stub').length).toBe(1);
  });

  it('copies the slot attribute so stubs render inside web-component slots', () => {
    document.body.innerHTML = '<shreddit-comment><div slot="comment" id="t">x</div></shreddit-comment>';
    const tr = new Treatments({ onDecision: vi.fn(), onChange: vi.fn() }, 'collapse');
    const target = document.getElementById('t') as HTMLElement;
    tr.add(record(target));
    expect(target.previousElementSibling!.getAttribute('slot')).toBe('comment');
  });

  it('never interprets quips or page-derived strings as HTML', () => {
    const book = new QuipBook(0);
    book.set(['<img src=x onerror=alert(1)>']);
    const { tr, target } = setup('collapse', { placeholder: 'quip' }, book);
    tr.add(record(target, { verdict: { ...verdict, shortLabel: '<b>x</b>' }, signals: ['<b>x</b>'] }));
    const root = shadowOf(target.previousElementSibling!)!;
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('b')).toBeNull();
    expect(stubParts(target.previousElementSibling!).text).toContain('<img src=x onerror=alert(1)>');
  });

  it('reveal-all shows every hidden item and re-hides on toggle off', () => {
    const { tr, target } = setup('collapse');
    tr.add(record(target));
    tr.setRevealAll(true);
    expect(target.style.getPropertyValue('display')).toBe('flex');
    tr.setRevealAll(false);
    expect(target.style.getPropertyValue('display')).toBe('none');
  });

  it('page records show a banner with a single action instead of hiding the page', () => {
    const { tr, target } = setup('collapse');
    tr.add(record(target, { page: true }));
    expect(target.style.getPropertyValue('display')).toBe('flex');
    const banner = document.querySelector('bravest-banner')!;
    const root = shadowOf(banner)!;
    expect(root.textContent).toContain('This page looks made by AI');
    const buttons = root.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    (buttons[0] as HTMLButtonElement).click();
    expect(document.querySelector('bravest-banner:not([data-variant])')).toBeNull();
    const bar = pageBarParts();
    expect(bar.text).toContain('Flagged by Bravest');
    expect(bar.buttons.map((b) => b.textContent)).toEqual(['Not slop', '×']);
    bar.buttons[1].click();
    expect(document.querySelector('bravest-banner')).toBeNull();
  });

  it('after Got it, Not slop on the page bar records the decision', () => {
    const { tr, target, hooks } = setup('collapse');
    const rec = record(target, { page: true });
    tr.add(rec);
    (shadowOf(document.querySelector('bravest-banner')!)!.querySelector('button') as HTMLButtonElement).click();
    pageBarParts().buttons[0].click();
    expect(hooks.onDecision).toHaveBeenCalledWith(rec, 'not-slop');
    expect(document.querySelector('bravest-banner')).toBeNull();
  });

  it('picks the palette from the chosen theme and host luminance', () => {
    expect(parseColor('rgba(13, 15, 20, 0.5)')).toEqual([13, 15, 20, 0.5]);
    expect(luminance(255, 255, 255)).toBeCloseTo(1);
    document.body.innerHTML = '<div id="dark" style="background-color: rgb(15, 15, 15)"><p id="in">x</p></div><div id="light" style="background-color: rgb(250, 250, 250)"><p id="in2">y</p></div>';
    expect(themeFor(document.getElementById('in'))).toBe('dark');
    expect(themeFor(document.getElementById('in2'))).toBe('light');

    const light = setup('collapse', { theme: 'vellum', placeholder: 'quip' });
    light.tr.add(record(light.target));
    const v = light.target.previousElementSibling!;
    expect([v.getAttribute('data-theme'), v.getAttribute('data-tone'), v.getAttribute('data-palette')]).toEqual(['vellum', 'light', 'day']);

    const onDark = setup('collapse', { theme: 'vellum', placeholder: 'quip' });
    document.getElementById('wrap')!.setAttribute('style', 'background-color: rgb(13, 15, 20)');
    onDark.tr.add(record(onDark.target));
    const d = onDark.target.previousElementSibling!;
    expect([d.getAttribute('data-theme'), d.getAttribute('data-tone'), d.getAttribute('data-palette')]).toEqual(['vellum', 'dark', 'night']);

    const spartan = setup('collapse', { theme: 'spartan', placeholder: 'quip' });
    spartan.tr.add(record(spartan.target));
    expect(spartan.target.previousElementSibling!.getAttribute('data-palette')).toBe('night');
    spartan.tr.setAppearance({ theme: 'vellum' });
    expect(spartan.target.previousElementSibling!.getAttribute('data-palette')).toBe('day');
  });
});

describe('placeholders', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('stack is a screensaver card exactly as tall as the hidden post, with a Show footer', () => {
    const { tr, target } = setup('collapse', { placeholder: 'stack' });
    target.style.marginTop = '12px';
    target.style.marginBottom = '20px';
    fakeHeight(target, 320);
    tr.add(record(target));
    const stub = target.previousElementSibling! as HTMLElement;
    expect(stub.getAttribute('data-variant')).toBe('stack');
    const root = shadowOf(stub)!;
    const stage = root.querySelector('.stage') as HTMLElement;
    expect(stage.style.height).toBe('276px');
    expect(stub.style.getPropertyValue('--bv-h')).toBe('320px');
    expect(stub.style.getPropertyValue('--bv-mt')).toBe('12px');
    expect(stub.style.getPropertyValue('--bv-mb')).toBe('20px');
    const pieces = root.querySelectorAll('.p svg.piece');
    expect(pieces.length).toBeGreaterThan(0);
    expect(pieces.length).toBeLessThanOrEqual(MAX_PIECES + 8);
    const { text, buttons } = stubParts(stub);
    expect(text).toContain('Bravest hid this');
    expect(text).toContain('reads like a chatbot wrote it');
    expect(buttons.map((b) => b.textContent)).toEqual(['Show']);
  });

  it('stack never grows taller than short content and falls back to the quip bar', () => {
    const { tr, target } = setup('collapse', { placeholder: 'stack' });
    fakeHeight(target, 120);
    tr.add(record(target));
    expect((shadowOf(target.previousElementSibling!)!.querySelector('.stage') as HTMLElement).style.height).toBe('76px');
    tr.revertAll();
    fakeHeight(target, 60);
    tr.add(record(target, { hash: 'h2' }));
    expect(target.previousElementSibling!.getAttribute('data-variant')).toBe('quip');
  });

  it('mix picks deterministically by hash, about one in four quip bars', () => {
    document.body.innerHTML = '';
    const tr = new Treatments({ onDecision: vi.fn(), onChange: vi.fn() }, 'collapse', { placeholder: 'mix' });
    const kinds: string[] = [];
    for (let i = 0; i < 80; i++) {
      const d = document.createElement('div');
      document.body.appendChild(d);
      fakeHeight(d, 300);
      const rec = record(d, { hash: `item-${i}` });
      tr.add(rec);
      kinds.push(d.previousElementSibling!.getAttribute('data-variant')!);
      expect(tr.placeholderFor(rec, 300)).toBe(kinds[i]);
    }
    const quips = kinds.filter((k) => k === 'quip').length;
    expect(quips).toBeGreaterThan(8);
    expect(quips).toBeLessThan(35);
  });

  it('reduced motion shows a static stack with no animation and no fold', () => {
    mockReducedMotion(true);
    const animate = vi.fn(() => ({ pause: vi.fn(), play: vi.fn(), cancel: vi.fn() }));
    (HTMLElement.prototype as unknown as { animate: unknown }).animate = animate;
    const { tr, target } = setup('collapse', { placeholder: 'stack' });
    fakeHeight(target, 300);
    tr.add(record(target));
    expect(animate).not.toHaveBeenCalled();
    expect(target.style.getPropertyValue('display')).toBe('none');
    const stub = target.previousElementSibling!;
    expect(stub.hasAttribute('data-land')).toBe(false);
    const pile = shadowOf(stub)!.querySelectorAll('.pile .p').length;
    expect(pile).toBeGreaterThanOrEqual(6);
    expect(pile).toBeLessThanOrEqual(8);
    expect(shadowOf(stub)!.querySelectorAll('.live .p').length).toBe(0);
    expect(tr.isAnimating(tr.list()[0])).toBe(false);
  });

  it('a quip placeholder keeps the hidden post height too', () => {
    const { tr, target } = setup('collapse', { placeholder: 'quip' });
    fakeHeight(target, 410);
    tr.add(record(target));
    const stub = target.previousElementSibling! as HTMLElement;
    expect(stub.getAttribute('data-variant')).toBe('quip');
    expect(stub.hasAttribute('data-fill')).toBe(true);
    expect(stub.style.getPropertyValue('--bv-h')).toBe('410px');
  });

  it('with motion, the post is swapped at once and the same-size stub lands (no height animation)', () => {
    mockReducedMotion(false);
    const anims: { onfinish: null | (() => void); cancel: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn>; play: ReturnType<typeof vi.fn>; opts: KeyframeAnimationOptions }[] = [];
    (HTMLElement.prototype as unknown as { animate: unknown }).animate = function (_k: Keyframe[], opts: KeyframeAnimationOptions) {
      const a = { onfinish: null, cancel: vi.fn(), pause: vi.fn(), play: vi.fn(), opts, playState: 'paused' };
      anims.push(a);
      return a;
    };
    const { tr, target } = setup('collapse', { placeholder: 'quip' });
    target.getBoundingClientRect = () => ({ top: 10, bottom: 210, left: 0, right: 600, width: 600, height: 200, x: 0, y: 10, toJSON: () => ({}) }) as DOMRect;
    tr.add(record(target));
    expect(anims).toHaveLength(0);
    expect(target.style.getPropertyValue('display')).toBe('none');
    expect(target.previousElementSibling!.hasAttribute('data-land')).toBe(true);
  });
});

describe('screensaver plan', () => {
  it('is a calm Tetris well: 6 to 9 columns, at most 13 pieces, uneven columns of at most 3, never a full wall', () => {
    for (let i = 0; i < 400; i++) {
      const plan = planStack(`seed-${i}`, 96);
      expect(plan.cols).toBeGreaterThanOrEqual(6);
      expect(plan.cols).toBeLessThanOrEqual(9);
      expect(plan.drops.length).toBeLessThanOrEqual(MAX_PIECES);
      const heights = new Array(plan.cols).fill(0);
      for (const d of plan.drops) {
        expect(d.level).toBe(heights[d.col]);
        if (d.slide) expect(heights[d.col + d.slide]).toBeLessThanOrEqual(d.level);
        heights[d.col]++;
      }
      const pileHeights = new Array(plan.cols).fill(0);
      for (const p of plan.pile) {
        expect(p.level).toBe(pileHeights[p.col]);
        pileHeights[p.col]++;
      }
      expect(pileHeights.some((h) => h === 0)).toBe(true);
      expect(pileHeights.some((h) => h >= 2)).toBe(true);
      expect(Math.max(...heights)).toBeLessThanOrEqual(3);
      const second = heights.filter((h) => h >= 2).length;
      expect(second).toBeLessThan(plan.cols);
      expect(plan.drops.filter((d) => d.level === 0)).toHaveLength(plan.cols);
      expect(plan.cycleMs).toBeGreaterThanOrEqual(8000);
      expect(plan.pile.length).toBeGreaterThanOrEqual(6);
      expect(plan.pile.length).toBeLessThanOrEqual(8);
    }
    expect(new Set(Array.from({ length: 12 }, (_, i) => planStack(`x${i}`, 96).cycleMs)).size).toBeGreaterThan(6);
  });

  it('only animates the three placeholders nearest the viewport centre', () => {
    mockReducedMotion(false);
    (HTMLElement.prototype as unknown as { animate: unknown }).animate = function () {
      const a = { playState: 'paused', pause() { a.playState = 'paused'; }, play() { a.playState = 'running'; }, cancel() { a.playState = 'idle'; }, onfinish: null };
      return a;
    };
    document.body.innerHTML = '';
    const tr = new Treatments({ onDecision: vi.fn(), onChange: vi.fn() }, 'collapse', { placeholder: 'stack' });
    const recs: TreatedRecord[] = [];
    for (let i = 0; i < 6; i++) {
      const d = document.createElement('div');
      document.body.appendChild(d);
      fakeHeight(d, 300);
      const rec = record(d, { hash: `live-${i}` });
      recs.push(rec);
      tr.add(rec);
    }
    for (const r of recs) (r.stub as HTMLElement).getBoundingClientRect = () => ({ top: 0, height: 0, bottom: 0, left: 0, right: 0, width: 0, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
    tr.setAppearance({ theme: 'spartan' });
    const playing = recs.filter((r) => tr.isAnimating(r)).length;
    expect(playing).toBe(3);
    expect(recs.filter((r) => r.stub!.hasAttribute('data-live')).length).toBe(3);
  });
});

describe('helmet hop', () => {
  it('arcs above both screensavers and lands on the second floor', () => {
    const from = floorPoint({ left: 0, width: 600, bottom: 400 }, 0.5);
    const to = floorPoint({ left: 0, width: 600, bottom: 900 }, 0.5);
    expect(from.y).toBe(400 - STACK_FOOTER - 8 - 18);
    const pts = hopPath(from, to);
    expect(pts[0]).toEqual(from);
    expect(pts[pts.length - 1].x).toBeCloseTo(to.x);
    expect(pts[pts.length - 1].y).toBeCloseTo(to.y);
    expect(Math.min(...pts.map((p) => p.y))).toBeLessThan(from.y);
  });
});

describe('quips', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('cleans untrusted quips and caps them at 90 characters', () => {
    expect(cleanQuip('  hi\u0000 there\n ')).toBe('hi there');
    const long = cleanQuip('x'.repeat(200));
    expect([...long].length).toBe(90);
    expect(long.endsWith('…')).toBe(true);
    expect(parseQuipSet({ ok: true })).toEqual([]);
    expect(parseQuipSet({ version: '1', quips: [{ id: 'a', text: 'A' }, { id: 'b', text: 5 }, null, { id: 'c', text: 'A' }] })).toEqual(['A']);
  });

  it('adjacent stubs never repeat a quip, even when hashes collide', () => {
    const book = new QuipBook(3);
    book.set(['one', 'two', 'three']);
    const picks = ['same', 'same', 'same', 'same'].map((h) => book.pick(h));
    for (let i = 1; i < picks.length; i++) expect(picks[i]).not.toBe(picks[i - 1]);
  });

  it('quipsInStubs off shows plain copy instead of a quip', () => {
    const { tr, target } = setup('collapse', { placeholder: 'quip', quipsInStubs: false });
    tr.add(record(target));
    const root = shadowOf(target.previousElementSibling!)!;
    expect(root.querySelector('[data-quip]')).toBeNull();
    expect(root.querySelector('.lead')!.textContent).toBe('Bravest hid this');
    tr.setAppearance({ quipsInStubs: true });
    expect(shadowOf(target.previousElementSibling!)!.querySelector('[data-quip]')).not.toBeNull();
  });

  it('swaps fallback quips in place when the quip set arrives', async () => {
    const book = new QuipBook(0);
    const { tr, target } = setup('collapse', { placeholder: 'quip' }, book);
    tr.add(record(target));
    const before = shadowOf(target.previousElementSibling!)!.querySelector('[data-quip]')!.textContent;
    expect(before).toBeTruthy();
    await book.load(async () => ({ version: 'v', quips: [{ id: 'x', text: 'Fresh from the background.' }] }) as never);
    expect(shadowOf(target.previousElementSibling!)!.querySelector('[data-quip]')!.textContent).toBe('Fresh from the background.');
  });
});
