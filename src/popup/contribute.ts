import { REPO_URL, SPONSOR_URL } from '../shared/settings';
import { siteKey } from './coverage';
import { $, h, setSwitch, setText } from './dom';
import { fmtInt } from './format';
import { buildReportUrl, REPORT_KINDS, type ReportKind } from './issue';
import { openUrl } from './platform';
import { reportContext } from './review';
import { patchSettings, state, subscribe } from './state';

export const PRIVACY_URL = `${REPO_URL}/blob/main/PRIVACY.md`;

let targetDirty = false;

function prefill(kind: ReportKind): string {
  const url = state.tab?.url ?? '';
  if (!/^https?:/.test(url)) return '';
  return kind === 'slop-domain' ? siteKey(url) ?? '' : url;
}

function wireLink(id: string, href: string): void {
  const a = $<HTMLAnchorElement>(id);
  a.href = href;
  a.addEventListener('click', (e) => { e.preventDefault(); openUrl(href); });
}

export function renderContribute(): void {
  const r = state.rules;
  if (r) {
    setText($('rules-version'), r.version);
    const ul = $('rules-counts');
    const sig = JSON.stringify(r.counts);
    if (ul.dataset.sig !== sig) {
      ul.dataset.sig = sig;
      ul.replaceChildren(...Object.entries(r.counts).slice(0, 6).map(([k, v]) => h('li', {}, h('b', { text: fmtInt(v) }), h('span', { text: k }))));
    }
  }
  setSwitch($('sync-toggle'), state.settings?.ruleSync ?? true);
  const target = $<HTMLInputElement>('report-target');
  if (!targetDirty && document.activeElement !== target) target.value = prefill($<HTMLSelectElement>('report-kind').value as ReportKind);
  setText($('version'), `v${state.version}`);
}

export function mountContribute(): void {
  const kind = $<HTMLSelectElement>('report-kind');
  const target = $<HTMLInputElement>('report-target');
  kind.addEventListener('change', () => {
    const k = kind.value as ReportKind;
    setText($('report-target-label'), REPORT_KINDS[k].field);
    target.placeholder = k === 'slop-channel' ? 'https://www.youtube.com/@channel' : k === 'slop-domain' ? 'example.com' : 'https://…';
    if (!targetDirty) target.value = prefill(k);
  });
  target.addEventListener('input', () => { targetDirty = true; });
  $<HTMLFormElement>('report').addEventListener('submit', (e) => {
    e.preventDefault();
    const url = buildReportUrl(kind.value as ReportKind, target.value, $<HTMLTextAreaElement>('report-note').value, reportContext());
    openUrl(url);
  });
  $('sync-toggle').addEventListener('click', () => {
    if (state.settings) void patchSettings({ ruleSync: !state.settings.ruleSync });
  });
  wireLink('star', REPO_URL);
  wireLink('sponsor', SPONSOR_URL);
  wireLink('privacy', PRIVACY_URL);
  subscribe(renderContribute);
  renderContribute();
}
