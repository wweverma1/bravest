import type { HiddenEntry } from '../shared/types';
import { $, h, setSwitch, setText } from './dom';
import { pct, truncate } from './format';
import { buildFeedbackBatch, type ReportContext } from './issue';
import { call, copyText, openUrl, tabSend } from './platform';
import { emit, patchSettings, state, subscribe } from './state';

const KIND_TAG: Record<string, string> = {
  post: 'post', comment: 'cmt', video: 'vid', article: 'art', 'search-result': 'srch', image: 'img', block: 'blk',
};

const selected = new Set<string>();
const touched = new Set<string>();

export function reportContext(): ReportContext {
  const s = state.settings;
  return {
    version: state.version,
    mode: s?.mode,
    sensitivity: s?.sensitivity,
    engine: s ? (s.engine === 'auto' && state.engine ? `auto→${state.engine.active}` : s.engine) : undefined,
    rules: state.rules?.version,
  };
}

function flash(text: string, bad = false): void {
  const el = $('share-status');
  el.className = 'fine status toast';
  if (bad) el.dataset.tone = 'bad'; else delete el.dataset.tone;
  setText(el, text);
}

export async function decide(e: HiddenEntry, decision: 'slop' | 'not-slop'): Promise<void> {
  e.decision = decision;
  selected.add(e.hash);
  touched.add(e.hash);
  emit();
  await call({ type: 'decide', hash: e.hash, tabId: state.tab?.id, decision });
}

export async function peek(e: HiddenEntry): Promise<void> {
  const ok = await tabSend(state.tab?.id, { type: 'reveal', hash: e.hash });
  if (!ok) flash("Couldn't reach the page. Reload it and try again.", true);
}

export function selectedEntries(): HiddenEntry[] {
  return (state.hidden ?? []).filter((e) => selected.has(e.hash));
}

function syncDefaultSelection(entries: HiddenEntry[]): void {
  for (const e of entries) if (e.decision && !touched.has(e.hash)) selected.add(e.hash);
  const live = new Set(entries.map((e) => e.hash));
  for (const k of [...selected]) if (!live.has(k)) selected.delete(k);
}

function entryRow(e: HiddenEntry): HTMLLIElement {
  const label = e.title || e.snippet || '(no text)';
  const chips = (e.signals ?? []).slice(0, 3).map((s) => h('span', { class: 'chip', text: s }));
  const more = (e.signals?.length ?? 0) - 3;
  const btn = (text: string, cls: string, pressed: boolean | null, onclick: () => void, aria: string) =>
    h('button', { type: 'button', class: `btn xs ${cls}`, 'data-fk': `${e.hash}:${cls}`, 'aria-pressed': pressed == null ? null : String(pressed), 'aria-label': aria, onclick }, text);
  const short = truncate(label, 60);
  return h('li', { class: 'entry', 'data-decision': e.decision ?? null },
    h('input', {
      type: 'checkbox', 'data-fk': `${e.hash}:check`, 'aria-label': `Include in community share: ${short}`, checked: selected.has(e.hash),
      onchange: (ev: Event) => {
        touched.add(e.hash);
        if ((ev.target as HTMLInputElement).checked) selected.add(e.hash); else selected.delete(e.hash);
        renderShareButton();
      },
    }),
    h('div', { class: 'entry-main' },
      h('div', { class: 'entry-head' },
        h('span', { class: 'kind', text: KIND_TAG[e.kind] ?? e.kind }),
        h('span', { class: 'entry-title', title: label, text: truncate(label, 140) })),
      h('div', { class: 'entry-meta' },
        h('span', { text: e.verdict?.shortLabel || e.verdict?.reasonCode || 'Flagged' }),
        h('span', { class: 'conf', text: pct(e.verdict?.confidence ?? 0) }),
        ...chips,
        more > 0 ? h('span', { class: 'chip', text: `+${more}` }) : null)),
    h('div', { class: 'entry-actions' },
      btn('Peek', 'ghost', null, () => void peek(e), `Peek at hidden item: ${short}`),
      btn('✓ Slop', 'bad', e.decision === 'slop', () => void decide(e, 'slop'), `Confirm slop: ${short}`),
      btn('Not Slop', 'ok', e.decision === 'not-slop', () => void decide(e, 'not-slop'), `Not slop: ${short}`)),
  );
}

function renderShareButton(): void {
  const n = selected.size;
  const go = $<HTMLButtonElement>('share-go');
  setText(go, n ? `Share ${n} with community` : 'Share with community');
  go.disabled = n === 0;
  $<HTMLButtonElement>('share-copy').disabled = n === 0;
  const all = state.hidden ?? [];
  setText($('select-all'), all.length && all.every((e) => selected.has(e.hash)) ? 'Select none' : 'Select all');
  const fit = n ? buildFeedbackBatch(selectedEntries(), { includeText: $<HTMLInputElement>('share-text').checked, ctx: reportContext() }) : null;
  const status = $('share-status');
  if (fit?.dropped) flash(`Only ${fit.included} of ${n} fit in a GitHub link. Use Copy JSON to paste the rest.`, true);
  else if (status.dataset.fit) setText(status, '');
  if (fit?.dropped) status.dataset.fit = '1'; else delete status.dataset.fit;
}

export function renderReview(): void {
  const entries = state.hidden;
  const count = $('review-count');
  setText(count, entries ? String(entries.length) : '…');
  count.dataset.hot = String(!!entries?.length);
  const s = state.settings;
  setSwitch($('pill-toggle'), s ? s.showPill !== false : true);
  if (!entries) return;
  syncDefaultSelection(entries);
  $('review-empty').hidden = entries.length > 0;
  $('share').hidden = entries.length === 0;
  $('select-all').hidden = entries.length === 0;
  const sig = entries.map((e) => `${e.hash}:${e.decision ?? ''}:${selected.has(e.hash) ? 1 : 0}`).join('|');
  const list = $('review-list');
  if (list.dataset.sig !== sig) {
    list.dataset.sig = sig;
    const fk = (document.activeElement as HTMLElement | null)?.dataset?.fk;
    list.replaceChildren(...entries.map(entryRow));
    if (fk) for (const el of list.querySelectorAll<HTMLElement>('[data-fk]')) if (el.dataset.fk === fk) el.focus();
  }
  renderShareButton();
}

export function mountReview(): void {
  $('open-review').addEventListener('click', async () => {
    const ok = await tabSend(state.tab?.id, { type: 'open-review' });
    if (!ok) flash("Bravest isn't running on this page yet.", true);
  });
  $('select-all').addEventListener('click', () => {
    const all = state.hidden ?? [];
    const allOn = all.every((e) => selected.has(e.hash));
    for (const e of all) { touched.add(e.hash); if (allOn) selected.delete(e.hash); else selected.add(e.hash); }
    renderReview();
  });
  $('share-go').addEventListener('click', () => {
    const picked = selectedEntries();
    if (!picked.length) return;
    const includeText = $<HTMLInputElement>('share-text').checked;
    const r = buildFeedbackBatch(picked, { includeText, ctx: reportContext() });
    openUrl(r.url);
  });
  $('share-text').addEventListener('change', renderShareButton);
  $('share-copy').addEventListener('click', async () => {
    const includeText = $<HTMLInputElement>('share-text').checked;
    const r = buildFeedbackBatch(selectedEntries(), { includeText, ctx: reportContext() });
    flash((await copyText(r.json)) ? 'JSON copied.' : "Couldn't copy to clipboard.", false);
  });
  $('pill-toggle').addEventListener('click', () => {
    if (!state.settings) return;
    void patchSettings({ showPill: state.settings.showPill === false });
  });
  subscribe(renderReview);
  renderReview();
}
