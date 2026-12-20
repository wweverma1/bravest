import { REPO_URL } from '../shared/settings';
import type { HiddenEntry } from '../shared/types';

export const ISSUE_URL = `${REPO_URL}/issues/new`;
export const MAX_ISSUE_URL = 7500;

export const BUG_ENGINE: Record<string, string> = {
  layer1: 'Built-in rules only',
  nano: 'Chrome built-in AI (Gemini Nano)',
  ollama: 'Ollama',
  llamacpp: 'llama.cpp',
  lmstudio: 'LM Studio',
  transformers: 'Transformers.js (experimental)',
  byok: 'OpenRouter or my own key',
};

export interface ReportContext {
  version: string;
  mode?: string;
  sensitivity?: string;
  engine?: string;
  rules?: string;
}

export function buildUrl(base: string, params: [string, string | undefined][]): string {
  const q = params
    .filter((p): p is [string, string] => typeof p[1] === 'string' && p[1] !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
  return q ? `${base}?${q}` : base;
}

export function contextLine(ctx: ReportContext): string {
  const bits = [`Bravest v${ctx.version}`];
  if (ctx.mode) bits.push(`mode: ${ctx.mode}`);
  if (ctx.sensitivity) bits.push(`sensitivity: ${ctx.sensitivity}`);
  if (ctx.engine) bits.push(`engine: ${ctx.engine}`);
  if (ctx.rules) bits.push(`rules: ${ctx.rules}`);
  return bits.join(' · ');
}

export interface BugEnv {
  browser?: string;
  os?: string;
}

export function detectBrowser(nav: { userAgent?: string; brave?: unknown } | undefined = typeof navigator !== 'undefined' ? navigator as Navigator & { brave?: unknown } : undefined): string {
  if (nav?.brave) return 'Brave';
  const ua = nav?.userAgent ?? '';
  if (/Firefox\//.test(ua)) return 'Firefox';
  if (/Edg\//.test(ua)) return 'Edge';
  if (/OPR\//.test(ua)) return 'Opera';
  if (/Vivaldi\//.test(ua)) return 'Vivaldi';
  if (/Chrome\//.test(ua)) return 'Chrome';
  if (/Safari\//.test(ua)) return 'Safari';
  return 'Other';
}

const OS_OPTION: Record<string, string> = { windows: 'Windows', mac: 'macOS', linux: 'Linux' };

function bugTitle(details: string): string {
  const first = details.split('\n').map((l) => l.trim()).find(Boolean) ?? '';
  const short = first.length > 80 ? `${first.slice(0, 79).trimEnd()}…` : first;
  return `[Bug] ${short}`;
}

export function buildBugUrl(what: string, steps: string, ctx: ReportContext, env: BugEnv = {}): string {
  const make = (details: string, how: string) => buildUrl(ISSUE_URL, [
    ['template', 'bug.yml'],
    ['labels', 'bug'],
    ['title', bugTitle(what)],
    ['details', details],
    ['steps', how],
    ['browser', env.browser],
    ['os', env.os ? OS_OPTION[env.os] ?? 'Other' : undefined],
    ['engine', ctx.engine ? BUG_ENGINE[ctx.engine] : undefined],
    ['context', contextLine(ctx)],
  ]);
  let details = what.trim().slice(0, 3000);
  let how = steps.trim().slice(0, 2000);
  let url = make(details, how);
  while (url.length > MAX_ISSUE_URL && how.length > 0) {
    how = how.slice(0, Math.max(0, how.length - Math.ceil((url.length - MAX_ISSUE_URL) / 3) - 1)).trimEnd();
    url = make(details, how ? `${how}…` : '');
  }
  while (url.length > MAX_ISSUE_URL && details.length > 0) {
    details = details.slice(0, Math.max(0, details.length - Math.ceil((url.length - MAX_ISSUE_URL) / 3) - 1)).trimEnd();
    url = make(details ? `${details}…` : '', '');
  }
  return url;
}

export interface BatchItem {
  domain: string;
  linkDomain?: string;
  authorId?: string;
  kind: string;
  reasonCode: string;
  confidence: number;
  layer: number;
  signals: string[];
  ruleIds?: string[];
  decision?: 'slop' | 'not-slop';
  hash: string;
  title?: string;
  snippet?: string;
}

export function toBatchItem(e: HiddenEntry, includeText: boolean): BatchItem {
  const item: BatchItem = {
    domain: e.domain,
    linkDomain: e.linkDomain || undefined,
    authorId: e.authorId || undefined,
    kind: e.kind,
    reasonCode: e.verdict?.reasonCode ?? 'clean',
    confidence: Math.round((e.verdict?.confidence ?? 0) * 100) / 100,
    layer: e.verdict?.layer ?? 1,
    signals: e.signals ?? [],
    ruleIds: e.ruleIds?.length ? e.ruleIds : undefined,
    decision: e.decision,
    hash: e.hash,
  };
  if (includeText) {
    if (e.title) item.title = e.title.slice(0, 160);
    if (e.snippet) item.snippet = e.snippet.slice(0, 200);
  }
  return item;
}

export interface BatchResult {
  url: string;
  json: string;
  included: number;
  dropped: number;
}

function batchReport(items: BatchItem[], dropped: number, ctx: ReportContext): string {
  const slop = items.filter((i) => i.decision === 'slop').length;
  const notSlop = items.filter((i) => i.decision === 'not-slop').length;
  const lines = [
    `Community feedback batch: ${items.length} item(s) — ${slop} confirmed slop, ${notSlop} not slop, ${items.length - slop - notSlop} unreviewed.`,
    '',
    '```json',
    JSON.stringify(items),
    '```',
  ];
  if (dropped > 0) lines.push('', `_${dropped} more item(s) omitted to fit GitHub's URL limit (use "Copy JSON" in the popup to paste them)._`);
  lines.push('', '---', `<sub>${contextLine(ctx)}</sub>`);
  return lines.join('\n');
}

export function buildFeedbackBatch(entries: HiddenEntry[], opts: { includeText: boolean; ctx: ReportContext; maxLen?: number }): BatchResult {
  const max = opts.maxLen ?? MAX_ISSUE_URL;
  const all = entries.map((e) => toBatchItem(e, opts.includeText));
  const domains = [...new Set(all.map((i) => i.domain))];
  const make = (items: BatchItem[]) =>
    buildUrl(ISSUE_URL, [
      ['template', 'feedback-batch.yml'],
      ['labels', 'community-feedback'],
      ['title', `[Feedback] ${items.length} item(s) from ${domains.slice(0, 3).join(', ')}${domains.length > 3 ? ' +' + (domains.length - 3) : ''}`],
      ['report', batchReport(items, all.length - items.length, opts.ctx)],
    ]);
  let n = all.length;
  let url = make(all);
  while (url.length > max && n > 0) url = make(all.slice(0, --n));
  return { url, json: JSON.stringify(all, null, 2), included: n, dropped: all.length - n };
}
