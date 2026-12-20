import type { AuditItem, ImpactReport } from '../shared/types';
import { $, h, setText } from '../popup/dom';
import { fmtDuration, fmtInt, fmtUsd, platformLabel } from '../popup/format';
import { call } from '../popup/platform';
import { state, subscribe } from '../popup/state';
import { helmet, setScan } from '../ui/helmet';
import { odometer } from '../ui/odometer';
import { illus } from './illus';
import { toast } from './toast';

export const AUDIT_MIN = 5;

export function platformRows(by: Record<string, number>, max = 5): { key: string; label: string; n: number }[] {
  const merged = new Map<string, number>();
  for (const [k, v] of Object.entries(by)) {
    const label = platformLabel(k);
    merged.set(label, (merged.get(label) ?? 0) + (v || 0));
  }
  const rows = [...merged.entries()].filter(([, n]) => n > 0).map(([label, n]) => ({ key: label, label, n })).sort((a, b) => b.n - a.n);
  if (rows.length <= max) return rows;
  const rest = rows.slice(max - 1).reduce((s, r) => s + r.n, 0);
  return [...rows.slice(0, max - 1), { key: 'other', label: 'Everything else', n: rest }];
}

export function accuracySentence(audit: { sampled: number; correct: number }): string | null {
  if (!audit || audit.sampled < AUDIT_MIN) return null;
  return `Bravest was right ${fmtInt(audit.correct)} out of ${fmtInt(audit.sampled)} times you checked (${Math.round((audit.correct / audit.sampled) * 100)}%).`;
}

export function spendSentence(sp: ImpactReport['spend']): { say: string; note: string } {
  const about = sp.estimated ? 'about ' : '';
  const say = `Your own key cost ${about}${fmtUsd(sp.monthUsd)} this month.`;
  const bits = [`Today ${about}${fmtUsd(sp.todayUsd)}`, `all time ${about}${fmtUsd(sp.allTimeUsd)}`, `${fmtInt(sp.cloudCalls)} checks sent`, `${fmtInt(sp.keptLocal)} checked free on this device`];
  let note = bits.join(' · ') + '.';
  if (sp.estimated) note += ' Costs are estimates from the prices you entered.';
  if (sp.budgetHitToday) note = `Daily limit reached, using rules until tomorrow. ${note}`;
  return { say, note };
}

const SEEN_KEY = 'bravest-medals-seen';
function seenMedals(): Set<number> {
  try { return new Set(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as number[]); } catch { return new Set(); }
}
function saveSeen(s: Set<number>): void {
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...s])); } catch { void 0; }
}

function medal(at: number, reached: boolean): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 96 96');
  svg.setAttribute('width', '88');
  svg.setAttribute('height', '88');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'medal-svg');
  const id = `m${at}`;
  svg.innerHTML =
    `<defs><linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#E2C27E"/><stop offset=".5" stop-color="#A8823F"/><stop offset="1" stop-color="#6E5426"/></linearGradient></defs>` +
    `<circle cx="48" cy="48" r="44" fill="url(#${id}r)"/>` +
    `<circle cx="48" cy="48" r="37" fill="${reached ? '#B3202B' : '#6A645B'}"/>` +
    `<circle cx="48" cy="48" r="37" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="1.5"/>` +
    `<g transform="translate(26 22) scale(.34)"><path fill="#0E0B0A" d="M64 12C39 12 20 31 20 58v48c0 4 3 7 7 7h19l3.6-26h28.8l3.6 26h19c4 0 7-3 7-7V58c0-27-19-46-44-46z"/><path fill="#F3E9D8" d="M31 53h66a7.5 7.5 0 0 1 0 15H74l-1.9 12h-16.2L54 68H31a7.5 7.5 0 0 1 0-15z"/></g>` +
    `<path d="M14 40 A36 36 0 0 1 40 13" stroke="rgba(255,255,255,.55)" stroke-width="3" fill="none" stroke-linecap="round"/>`;
  return svg;
}

export function renderMedals(imp: ImpactReport, celebrate?: number | null): number[] {
  const seen = seenMedals();
  const fresh: number[] = [];
  const list = $('medals');
  list.replaceChildren(...imp.milestones.map((m) => {
    const reached = m.reachedAt != null || imp.totals.allTime >= m.at;
    const isNew = reached && (!seen.has(m.at) || celebrate === m.at);
    if (isNew) fresh.push(m.at);
    const left = Math.max(0, m.at - imp.totals.allTime);
    return h('li', { class: `medal ${reached ? 'got' : 'locked'} ${isNew ? 'celebrate' : ''}`, 'data-at': String(m.at) },
      h('span', { class: 'medal-art' }, illus(`medal-${m.at}`, 88, '', () => medal(m.at, reached)), isNew ? h('span', { class: 'sparks', 'aria-hidden': 'true' }, ...Array.from({ length: 8 }, () => h('i'))) : null),
      h('b', { class: 'mono', text: fmtInt(m.at) }),
      h('span', { class: 'muted', text: reached ? (m.reachedAt ? `Earned ${new Date(m.reachedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'Earned') : `${fmtInt(left)} to go` }));
  }));
  for (const at of fresh) seen.add(at);
  if (fresh.length) {
    saveSeen(seen);
    toast(`New badge: ${fmtInt(Math.max(...fresh))} kept out!`, 3200);
  }
  return fresh;
}

export function renderImpact(): void {
  const imp = state.impact;
  if (!imp) return;
  odometer($('imp-total'), imp.totals.allTime);
  setText($('imp-total-words'), imp.totals.allTime === 1 ? 'junk post kept out of your feeds' : 'junk posts kept out of your feeds');
  const facts: [string, string][] = [
    [fmtInt(imp.totals.today), 'today'],
    [`≈ ${fmtDuration(imp.timeSavedSeconds)}`, 'of scrolling saved (a guess)'],
  ];
  $('imp-facts').replaceChildren(...facts.map(([b, t]) => h('li', {}, h('b', { class: 'mono', text: b }), h('span', { class: 'muted', text: t }))));

  const rows = platformRows(imp.totals.byPlatform);
  const top = rows[0];
  setText($('plat-say'), top ? `Most came from ${top.label}.` : 'Nothing yet. Go browse!');
  $('plat-empty').replaceChildren(...(top ? [] : [illus('empty-state', 160)]));
  const max = top?.n ?? 1;
  $('plat-bars').replaceChildren(...rows.map((r) => h('li', { class: 'bar-row' },
    h('span', { class: 'bar-label', text: r.label }),
    h('span', { class: 'bar-track', 'aria-hidden': 'true' }, h('span', { class: 'bar-fill', style: `--w:${Math.max(2, (r.n / max) * 100).toFixed(1)}%` })),
    h('span', { class: 'bar-n mono', text: fmtInt(r.n) }))));

  const acc = accuracySentence(imp.audit);
  setText($('acc-say'), acc ?? 'Check a few catches to find out. It takes 30 seconds.');
  $('acc-meter').hidden = !acc;
  if (acc) $('acc-fill').style.setProperty('--w', `${(imp.audit.correct / imp.audit.sampled) * 100}%`);
  const self = imp.reviewed.confirmed + imp.reviewed.rejected;
  setText($('acc-note'), self > 0 ? `You also marked ${fmtInt(imp.reviewed.confirmed)} as junk and ${fmtInt(imp.reviewed.rejected)} as fine on pages (self-reported).` : '');
  setText($('audit-start'), acc ? 'Check 5 more' : 'Check 5 random catches');

  const sp = imp.spend;
  const showSpend = state.settings?.engine === 'byok' || sp.cloudCalls > 0 || sp.allTimeUsd > 0;
  $('spend-card').hidden = !showSpend;
  if (showSpend) {
    const t = spendSentence(sp);
    setText($('spend-say'), t.say);
    setText($('spend-note'), t.note);
  }
  setText($('mast-sub'), `${fmtInt(imp.totals.allTime)} junk posts kept out so far.`);
}

interface AuditRun { items: AuditItem[]; i: number; right: number }
let run: AuditRun | null = null;

function showAuditItem(): void {
  if (!run) return;
  const it = run.items[run.i];
  setText($('audit-step'), `${run.i + 1} of ${run.items.length}`);
  $('audit-pips').replaceChildren(...run.items.map((_, k) => h('i', { class: k < run!.i ? 'done' : k === run!.i ? 'now' : '' })));
  setText($('audit-where'), `${platformLabel(it.domain)} · ${it.kind.replace('-', ' ')}`);
  setText($('audit-title'), it.title ?? '');
  $('audit-title').hidden = !it.title;
  setText($('audit-snippet'), it.snippet || '(no text)');
  const card = $('audit-item');
  card.classList.remove('rise');
  void card.offsetWidth;
  card.classList.add('rise');
  $('audit-yes').focus();
}

export async function startAudit(): Promise<void> {
  const btn = $<HTMLButtonElement>('audit-start');
  btn.disabled = true;
  const r = await call({ type: 'audit-sample', n: 5 }, 6000);
  btn.disabled = false;
  const items = r && Array.isArray(r.items) ? r.items : [];
  if (!items.length) { toast('Nothing to check yet. Come back after some browsing.'); return; }
  run = { items, i: 0, right: 0 };
  $('acc-view').hidden = true;
  $('audit-done').hidden = true;
  $('audit').hidden = false;
  showAuditItem();
}

async function answer(correct: boolean): Promise<void> {
  if (!run) return;
  const it = run.items[run.i];
  if (correct) run.right++;
  void call({ type: 'audit-answer', hash: it.hash, correct });
  run.i++;
  if (run.i < run.items.length) { showAuditItem(); return; }
  const done = run;
  run = null;
  const imp = state.impact;
  if (imp) { imp.audit = { sampled: imp.audit.sampled + done.items.length, correct: imp.audit.correct + done.right }; }
  $('audit').hidden = true;
  $('audit-done').hidden = false;
  $('done-helmet').replaceChildren(illus('audit-complete', 112, '', () => helmet({ size: 64, scan: 'once' })));
  setText($('done-title'), done.right === done.items.length ? 'Perfect score!' : 'Thanks for checking!');
  const trained = (imp ? imp.reviewed.confirmed + imp.reviewed.rejected + imp.audit.sampled : done.items.length);
  setText($('done-say'), `Bravest was right ${done.right} of ${done.items.length} times. You've trained Bravest ${fmtInt(trained)} times now.`);
  $('audit-again').focus();
  renderImpact();
}

export function mountImpact(): void {
  $('imp-helmet').replaceChildren(helmet({ size: 88, scan: 'once' }));
  $('audit-start').addEventListener('click', () => void startAudit());
  $('audit-again').addEventListener('click', () => { $('audit-done').hidden = true; $('acc-view').hidden = false; void startAudit(); });
  $('audit-yes').addEventListener('click', () => void answer(true));
  $('audit-no').addEventListener('click', () => void answer(false));
  subscribe(renderImpact);
}

export function replayHeroScan(): void {
  setScan(document.querySelector('#imp-helmet .helmet'), 'once');
}
