import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Request } from '../../src/shared/types';
import { shadowOf } from '../../src/content/ui';
import { FakeIO, defaultHandler, installChrome, lastIO, makeItems, makeRuntime, sent, settings, settle } from './harness';

beforeEach(() => {
  document.body.innerHTML = '';
  document.querySelectorAll('bravest-pill, bravest-panel, bravest-banner').forEach((n) => n.remove());
  FakeIO.instances = [];
});

async function setup(texts = ['SLOP a', 'SLOP b', 'clean c'], s = settings()) {
  const spy = installChrome(defaultHandler());
  const els = makeItems(texts);
  const rt = makeRuntime(s);
  rt.start();
  lastIO().fire();
  await settle();
  return { spy, els, rt };
}

function pillRoot() {
  const pill = document.querySelector('bravest-pill');
  return pill ? shadowOf(pill)! : null;
}

function panelRoot() {
  const p = document.querySelector('bravest-panel');
  return p ? shadowOf(p)! : null;
}

function buttonIn(root: ShadowRoot | Element, label: string, index = 0): HTMLButtonElement {
  const all = Array.from(root.querySelectorAll('button')).filter((b) => b.textContent === label);
  if (!all[index]) throw new Error(`button ${label} not found`);
  return all[index] as HTMLButtonElement;
}

describe('review pill', () => {
  it('shows the hidden count only when something is hidden', async () => {
    await setup();
    const root = pillRoot()!;
    expect(root.textContent).toContain('2 hidden');
    expect(root.querySelector('.pill')!.getAttribute('aria-label')).toContain('2 hidden');
  });

  it('is absent when nothing is hidden', async () => {
    await setup(['clean only']);
    expect(pillRoot()).toBeNull();
  });

  it('respects showPill: false and is dismissible', async () => {
    const { rt } = await setup(undefined, settings({ showPill: false }));
    expect(pillRoot()).toBeNull();
    rt.applySettings(settings({ showPill: true }));
    await settle();
    const root = pillRoot()!;
    expect(root).not.toBeNull();
    (root.querySelector('button.x') as HTMLButtonElement).click();
    expect(pillRoot()).toBeNull();
  });

  it('collapses to a compact dot after a few seconds', async () => {
    vi.useFakeTimers();
    installChrome(defaultHandler());
    makeItems(['SLOP a']);
    const rt = makeRuntime();
    rt.start();
    lastIO().fire();
    await vi.runAllTimersAsync();
    expect(document.querySelector('bravest-pill')!.hasAttribute('data-compact')).toBe(true);
    vi.useRealTimers();
  });
});

describe('review panel', () => {
  it('opens from the pill as an accessible modal dialog listing hidden items', async () => {
    await setup();
    (pillRoot()!.querySelector('.pill') as HTMLButtonElement).click();
    const root = panelRoot()!;
    const dialog = root.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(root.querySelectorAll('li')).toHaveLength(2);
    const li = root.querySelector('li')!;
    expect(li.textContent).toContain('SLOP a');
    expect(li.querySelector('.verdict')!.textContent).toBe('reads like a chatbot wrote it');
    expect(li.textContent).toContain('90%');
    expect(Array.from(li.querySelectorAll('details .chip')).map((c) => c.textContent)).toEqual(['template-opener', 'engagement-bait']);
    expect(Array.from(li.querySelectorAll('.actions button')).map((b) => b.textContent)).toEqual(['Not slop', 'Correct ✓', 'Peek']);
    expect(li.querySelector('.actions button:last-child')!.className).toContain('primary');
    expect(root.activeElement).not.toBeNull();
  });

  it('Peek reveals in place, Re-hide hides again', async () => {
    const { els, rt } = await setup();
    rt.review.open();
    buttonIn(panelRoot()!, 'Peek').click();
    await settle();
    expect(els[0].style.display).toBe('');
    expect(els[0].style.getPropertyValue('outline')).toContain('2px solid');
    buttonIn(panelRoot()!, 'Re-hide').click();
    expect(els[0].style.display).toBe('none');
    expect(els[0].style.getPropertyValue('outline')).toBe('');
  });

  it('Correct ✓ records a slop decision', async () => {
    const { spy, els, rt } = await setup();
    rt.review.open();
    buttonIn(panelRoot()!, 'Correct ✓').click();
    expect(sent(spy, 'decide')[0]).toMatchObject({ decision: 'slop' });
    expect(sent(spy, 'feedback')[0]).toMatchObject({ verdict: 'slop' });
    expect(els[0].style.display).toBe('none');
    await settle();
    expect(panelRoot()!.textContent).toContain('Confirmed slop');
  });

  it('Not slop stays disabled until the item was peeked', async () => {
    const { spy, rt } = await setup();
    rt.review.open();
    const ns = buttonIn(panelRoot()!, 'Not slop');
    expect(ns.getAttribute('aria-disabled')).toBe('true');
    expect(ns.title).toBe('Peek first');
    ns.click();
    expect(sent(spy, 'decide')).toHaveLength(0);
    expect(rt.treatments.active()).toHaveLength(2);
  });

  it('Not slop after Peek reverts treatment and sends feedback + decide', async () => {
    const { spy, els, rt } = await setup();
    rt.review.open();
    buttonIn(panelRoot()!, 'Peek').click();
    await settle();
    expect(buttonIn(panelRoot()!, 'Not slop').hasAttribute('aria-disabled')).toBe(false);
    buttonIn(panelRoot()!, 'Not slop').click();
    expect(els[0].style.display).toBe('');
    expect(sent(spy, 'feedback')[0]).toMatchObject({ verdict: 'not-slop' });
    expect(sent(spy, 'decide')[0]).toMatchObject({ decision: 'not-slop' });
    await settle();
    expect(pillRoot()!.textContent).toContain('1 hidden');
    expect(panelRoot()!.textContent).toContain('Marked not slop');
  });

  it('Reveal all toggles every item on the page', async () => {
    const { els, rt } = await setup();
    rt.review.open();
    buttonIn(panelRoot()!, 'Reveal all').click();
    expect(els[0].style.display).toBe('');
    expect(els[1].style.display).toBe('');
    await settle();
    const toggle = buttonIn(panelRoot()!, 'Revealed');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    toggle.click();
    expect(els[0].style.display).toBe('none');
  });

  it('Escape closes and focus is trapped with Tab', async () => {
    const { rt } = await setup();
    rt.review.open();
    const root = panelRoot()!;
    const buttons = Array.from(root.querySelectorAll('button')) as HTMLButtonElement[];
    buttons[buttons.length - 1].focus();
    root.querySelector('.panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, composed: true }));
    expect(root.activeElement).toBe(buttons[0]);
    root.querySelector('.panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, composed: true }));
    expect(root.activeElement).toBe(buttons[buttons.length - 1]);
    root.querySelector('.panel')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    expect(panelRoot()).toBeNull();
  });
});

describe('tab commands', () => {
  it('reveal scrolls to and highlights an item; rehide hides it again', async () => {
    const { els, rt } = await setup();
    const scroll = vi.fn();
    (els[0] as unknown as { scrollIntoView: typeof scroll }).scrollIntoView = scroll;
    const hash = rt.treatments.list()[0].hash;
    expect(rt.handleCommand({ type: 'reveal', hash })).toBe(true);
    expect(scroll).toHaveBeenCalled();
    expect(els[0].style.display).toBe('');
    expect(els[0].style.getPropertyValue('outline')).toContain('2px');
    expect(rt.handleCommand({ type: 'rehide', hash })).toBe(true);
    expect(els[0].style.display).toBe('none');
  });

  it('open-review opens the panel; unknown hashes report false', async () => {
    const { rt } = await setup();
    expect(rt.handleCommand({ type: 'open-review' })).toBe(true);
    expect(panelRoot()).not.toBeNull();
    expect(rt.handleCommand({ type: 'reveal', hash: 'nope' })).toBe(false);
  });

  it('index wires TabCommands through chrome.runtime.onMessage and guards double injection', async () => {
    const spy = installChrome((req: Request) => (req.type === 'get-settings' ? settings() : { verdicts: [] }));
    const chromeStub = (globalThis as unknown as { chrome: { runtime: { onMessage: { addListener: ReturnType<typeof vi.fn> } } } }).chrome;
    delete (window as unknown as Record<string, unknown>).__bravestContentLoaded;
    vi.resetModules();
    const mod = await import('../../src/content/index');
    await settle();
    expect(sent(spy, 'get-settings')).toHaveLength(1);
    expect(await mod.main()).toBeNull();
    const listener = chromeStub.runtime.onMessage.addListener.mock.calls[0][0] as (m: unknown, s: unknown, r: (x: unknown) => void) => boolean;
    const respond = vi.fn();
    listener({ type: 'open-review' }, {}, respond);
    expect(respond).toHaveBeenCalledWith({ ok: true });
    expect(listener({ type: 'judge' }, {}, respond)).toBe(false);
    expect(respond).toHaveBeenCalledTimes(1);
    document.querySelectorAll('bravest-panel').forEach((n) => n.remove());
  });
});
