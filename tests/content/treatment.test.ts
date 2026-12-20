import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Verdict } from '../../src/shared/types';
import { OK_ATTR, TREAT_ATTR, Treatments, stubParts, type TreatedRecord } from '../../src/content/treatment';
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

function setup(mode: 'dim' | 'collapse' | 'hide' = 'collapse') {
  document.body.innerHTML = '<div id="wrap"><div id="t" style="color: red; display: flex">content</div></div>';
  const hooks = { onDecision: vi.fn(), onChange: vi.fn() };
  const tr = new Treatments(hooks, mode);
  const target = document.getElementById('t') as HTMLElement;
  return { tr, hooks, target };
}

describe('treatments', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('collapse hides the original and inserts a stub before it', () => {
    const { tr, target } = setup('collapse');
    tr.add(record(target));
    expect(target.style.getPropertyValue('display')).toBe('none');
    expect(target.style.getPropertyPriority('display')).toBe('important');
    expect(target.getAttribute(TREAT_ATTR)).toBe('collapse');
    const stub = target.previousElementSibling!;
    expect(stub.tagName).toBe('BRAVEST-STUB');
    const { text, buttons } = stubParts(stub);
    expect(text).toContain('Bravest');
    expect(text).toContain('Collapsed');
    expect(text).toContain('(Generic AI template · 91%)');
    expect(buttons.map((b) => b.textContent)).toEqual(['Show', 'Not Slop']);
    expect(buttons.every((b) => b.type === 'button' && !!b.getAttribute('aria-label'))).toBe(true);
    const why = shadowOf(stub)!.querySelector('.why')!;
    expect(why.getAttribute('title')).toContain('template-opener');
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

  it('Show reveals in place and offers Hide again', () => {
    const { tr, target } = setup('collapse');
    tr.add(record(target));
    stubParts(target.previousElementSibling!).buttons[0].click();
    expect(target.style.getPropertyValue('display')).toBe('flex');
    const shown = stubParts(target.previousElementSibling!);
    expect(shown.text).toContain('Shown');
    expect(shown.buttons[0].textContent).toBe('Hide');
    shown.buttons[0].click();
    expect(target.style.getPropertyValue('display')).toBe('none');
  });

  it('Not Slop reveals, marks the element and calls the decision hook', () => {
    const { tr, target, hooks } = setup('collapse');
    const rec = record(target);
    tr.add(rec);
    stubParts(target.previousElementSibling!).buttons[1].click();
    expect(hooks.onDecision).toHaveBeenCalledWith(rec, 'not-slop');
    expect(target.style.getPropertyValue('display')).toBe('flex');
    expect(target.getAttribute(OK_ATTR)).toBe('h1');
    expect(document.querySelector('bravest-stub')).toBeNull();
    expect(tr.active()).toEqual([]);
  });

  it('dim lowers opacity and restores it on hover', () => {
    const { tr, target } = setup('dim');
    tr.add(record(target));
    expect(target.style.getPropertyValue('opacity')).toBe('0.25');
    target.dispatchEvent(new Event('mouseenter'));
    expect(target.style.getPropertyValue('opacity')).toBe('1');
    target.dispatchEvent(new Event('mouseleave'));
    expect(target.style.getPropertyValue('opacity')).toBe('0.25');
    expect(document.querySelector('bravest-stub')).toBeNull();
    tr.revertAll();
    expect(target.style.getPropertyValue('opacity')).toBe('');
    target.dispatchEvent(new Event('mouseenter'));
    expect(target.style.getPropertyValue('opacity')).toBe('');
  });

  it('hide uses display none with no stub but keeps a reversible record', () => {
    const { tr, target } = setup('hide');
    tr.add(record(target));
    expect(target.style.getPropertyValue('display')).toBe('none');
    expect(target.getAttribute(TREAT_ATTR)).toBe('hide');
    expect(document.querySelector('bravest-stub')).toBeNull();
    expect(tr.list().length).toBe(1);
    tr.revertAll();
    expect(target.style.getPropertyValue('display')).toBe('flex');
  });

  it('switches modes live', () => {
    const { tr, target } = setup('collapse');
    tr.add(record(target));
    tr.setMode('dim');
    expect(document.querySelector('bravest-stub')).toBeNull();
    expect(target.style.getPropertyValue('display')).toBe('flex');
    expect(target.style.getPropertyValue('opacity')).toBe('0.25');
    tr.setMode('hide');
    expect(target.style.getPropertyValue('opacity')).toBe('');
    expect(target.style.getPropertyValue('display')).toBe('none');
    tr.setMode('off');
    expect(target.style.getPropertyValue('display')).toBe('flex');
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

  it('never interprets page-derived strings as HTML', () => {
    const { tr, target } = setup('collapse');
    tr.add(record(target, { verdict: { ...verdict, shortLabel: '<img src=x onerror=alert(1)>' }, signals: ['<b>x</b>'] }));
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

  it('page records show a banner instead of hiding the page', () => {
    const { tr, target } = setup('collapse');
    tr.add(record(target, { page: true }));
    expect(target.style.getPropertyValue('display')).toBe('flex');
    const banner = document.querySelector('bravest-banner')!;
    expect(banner).not.toBeNull();
    const root = shadowOf(banner)!;
    expect(root.textContent).toContain('This page looks AI-generated');
    (root.querySelectorAll('button')[0] as HTMLButtonElement).click();
    expect(document.querySelector('bravest-banner')).toBeNull();
  });

  it('picks the stub theme from host luminance', () => {
    expect(parseColor('rgba(13, 15, 20, 0.5)')).toEqual([13, 15, 20, 0.5]);
    expect(luminance(255, 255, 255)).toBeCloseTo(1);
    document.body.innerHTML = '<div id="dark" style="background-color: rgb(15, 15, 15)"><p id="in">x</p></div><div id="light" style="background-color: rgb(250, 250, 250)"><p id="in2">y</p></div>';
    expect(themeFor(document.getElementById('in'))).toBe('dark');
    expect(themeFor(document.getElementById('in2'))).toBe('light');
    const { tr, target } = setup('collapse');
    document.getElementById('wrap')!.setAttribute('style', 'background-color: rgb(13, 15, 20)');
    tr.add(record(target));
    expect(target.previousElementSibling!.getAttribute('data-theme')).toBe('dark');
  });
});
