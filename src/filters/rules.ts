import type { CompiledRules, ReasonCode } from '../shared/types';
import bundled from '../generated/rules.json';

export const LIMITS = {
  maxDomains: 20000,
  maxAuthors: 20000,
  maxPatterns: 500,
  maxSource: 300,
  maxWeight: 0.5,
  maxLabel: 32,
  maxVersion: 64,
  maxTemplates: 500,
  maxTemplateDistance: 8,
} as const;

const PATTERN_CODES: ReadonlySet<ReasonCode> = new Set<ReasonCode>([
  'rule-pattern', 'template-opener', 'template-cadence', 'engagement-bait', 'low-density', 'ai-voiceover', 'paste-artifact',
]);

const EMPTY: CompiledRules = { version: '0', domains: [], authors: [], patterns: [] };

export function loadBundledRules(): CompiledRules {
  return validateRules(bundled, { probe: false }) ?? EMPTY;
}

export function isSafeRegexSource(src: unknown): boolean {
  if (typeof src !== 'string' || !src || src.length > LIMITS.maxSource) return false;
  if (/\\[1-9]|\\k</.test(src)) return false;
  if (ADJACENT_QUANTIFIER_RE.test(src)) return false;
  if ((src.match(/(?<!\\)\.[*+]/g) || []).length > 2) return false;
  const stack: { unbounded: boolean; alt: boolean }[] = [{ unbounded: false, alt: false }];
  let unboundedTotal = 0;
  let inClass = false;
  const quantAt = (i: number): 'unbounded' | 'bounded' | null => {
    const c = src[i];
    if (c === '*' || c === '+') return 'unbounded';
    if (c === '?') return 'bounded';
    if (c === '{') {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(src.slice(i));
      if (!m) return null;
      if (m[2] && m[3] === '') return 'unbounded';
      if (m[3] && Number(m[3]) > 50) return 'unbounded';
      return 'bounded';
    }
    return null;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') { i++; continue; }
    if (inClass) { if (c === ']') inClass = false; continue; }
    if (c === '[') { inClass = true; continue; }
    const top = stack[stack.length - 1];
    if (c === '(') { stack.push({ unbounded: false, alt: false }); continue; }
    if (c === '|') { top.alt = true; continue; }
    if (c === ')') {
      if (stack.length < 2) return false;
      const g = stack.pop()!;
      const q = quantAt(i + 1);
      if (q === 'unbounded') {
        if (g.unbounded || g.alt) return false;
        unboundedTotal++;
      }
      if (g.unbounded || q === 'unbounded') stack[stack.length - 1].unbounded = true;
      continue;
    }
    if (i > 0 && quantAt(i) === 'unbounded') { top.unbounded = true; unboundedTotal++; }
  }
  if (stack.length !== 1 || inClass) return false;
  return unboundedTotal <= MAX_UNBOUNDED;
}


const MAX_UNBOUNDED = 6;
const ADJACENT_QUANTIFIER_RE = /(\\[sSwWdD]|\.|[A-Za-z0-9 ])[*+]\??\1[*+]/;
const PROBE_LENGTHS = [200, 1000, 5000];
const PROBE_BUDGET_MS = [4, 12, 40];

const LINEAR_REFERENCE_RE = /(?:\w|\s|[^\w\s])z$/;
const SLOWDOWN_TOLERANCE = 60;

function elapsedMs(re: RegExp, input: string): number {
  const started = performance.now();
  re.test(input);
  return performance.now() - started;
}

function completesWithinBudget(re: RegExp, input: string, budgetMs: number, attempts = 3): boolean {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const reference = elapsedMs(LINEAR_REFERENCE_RE, input);
    const allowed = Math.max(budgetMs, reference * SLOWDOWN_TOLERANCE);
    if (elapsedMs(re, input) <= allowed) return true;
  }
  return false;
}

export function isFastOnAdversarialInput(re: RegExp, source: string): boolean {
  const words = (source.match(/[a-z]{3,}/gi) ?? []).slice(0, 4);
  re.test('warm up');
  const seeds = [' ', 'a', '0', '\n', '-', 'a ', ...words.map((w) => w.toLowerCase() + ' ')];
  for (const seed of seeds) {
    for (const [step, length] of PROBE_LENGTHS.entries()) {
      const input = seed.repeat(Math.ceil(length / seed.length)).slice(0, length) + '!\u0000';
      if (!completesWithinBudget(re, input, PROBE_BUDGET_MS[step])) return false;
    }
  }
  return true;
}

const DOMAIN_RE = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

function isObj(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

export function validateRules(raw: unknown, options: { probe?: boolean } = {}): CompiledRules | null {
  const probe = options.probe ?? true;
  if (!isObj(raw)) return null;
  const { version, domains, authors, patterns } = raw;
  if (typeof version !== 'string' || !version || version.length > LIMITS.maxVersion) return null;
  if (!Array.isArray(domains) || !Array.isArray(authors) || !Array.isArray(patterns)) return null;
  if (domains.length > LIMITS.maxDomains || authors.length > LIMITS.maxAuthors || patterns.length > LIMITS.maxPatterns) return null;

  const outDomains: string[] = [];
  for (const d of domains) {
    if (typeof d !== 'string') return null;
    const x = d.trim().toLowerCase();
    if (!DOMAIN_RE.test(x) || /^\d+\.\d+\.\d+\.\d+$/.test(x)) return null;
    outDomains.push(x);
  }

  const outAuthors: CompiledRules['authors'] = [];
  for (const a of authors) {
    if (!isObj(a) || typeof a.platform !== 'string' || typeof a.id !== 'string') return null;
    if (!/^[a-z]{1,20}$/.test(a.platform) || !a.id || a.id.length > 100) return null;
    outAuthors.push({ platform: a.platform, id: a.id });
  }

  const outPatterns: CompiledRules['patterns'] = [];
  const ids = new Set<string>();
  for (const p of patterns) {
    if (!isObj(p)) return null;
    const { id, source, flags, weight, code, label } = p;
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id) || ids.has(id)) return null;
    if (typeof flags !== 'string' || !/^[imu]{0,3}$/.test(flags) || new Set(flags).size !== flags.length) return null;
    if (typeof weight !== 'number' || !(weight > 0 && weight <= LIMITS.maxWeight)) return null;
    if (typeof code !== 'string' || !PATTERN_CODES.has(code as ReasonCode)) return null;
    if (typeof label !== 'string' || !label || label.length > LIMITS.maxLabel) return null;
    if (!isSafeRegexSource(source)) return null;
    let compiledRe: RegExp;
    try {
      compiledRe = new RegExp(source as string, flags);
    } catch {
      return null;
    }
    if (probe && !isFastOnAdversarialInput(compiledRe, source as string)) return null;
    ids.add(id);
    outPatterns.push({ id, source: source as string, flags, weight, code: code as ReasonCode, label });
  }

  const out: CompiledRules = { version, domains: outDomains, authors: outAuthors, patterns: outPatterns };
  if (raw.templates !== undefined) {
    const templates = validateTemplates(raw.templates);
    if (!templates) return null;
    out.templates = templates;
  }
  return out;
}

export function validateTemplates(raw: unknown): NonNullable<CompiledRules['templates']> | null {
  if (!Array.isArray(raw) || raw.length > LIMITS.maxTemplates) return null;
  const out: NonNullable<CompiledRules['templates']> = [];
  const ids = new Set<string>();
  for (const t of raw) {
    if (!isObj(t)) return null;
    const { id, simhash, maxDistance, label } = t;
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(id) || ids.has(id)) return null;
    if (typeof simhash !== 'string' || !/^[0-9a-f]{16}$/.test(simhash)) return null;
    if (typeof maxDistance !== 'number' || !Number.isInteger(maxDistance) || maxDistance < 0 || maxDistance > LIMITS.maxTemplateDistance) return null;
    if (typeof label !== 'string' || !label || label.length > LIMITS.maxLabel) return null;
    ids.add(id);
    out.push({ id, simhash, maxDistance, label });
  }
  return out;
}
