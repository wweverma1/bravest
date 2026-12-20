import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import YAML from 'yaml';

export const REASON_CODES = new Set([
  'rule-domain', 'rule-author', 'rule-pattern', 'ai-label', 'template-opener', 'template-cadence',
  'engagement-bait', 'low-density', 'ai-voiceover', 'model-judgement', 'user-override', 'clean',
]);
const PATTERN_CODES = new Set(['rule-pattern', 'template-opener', 'template-cadence', 'engagement-bait', 'low-density', 'ai-voiceover']);
const PLATFORMS = new Set(['youtube', 'reddit', 'x', 'linkedin', 'medium', 'tiktok', 'instagram', 'facebook', 'threads', 'bluesky', 'google']);
const MAX_SOURCE = 300;
const MAX_WEIGHT = 0.5;

export function isSafeRegexSource(src) {
  if (typeof src !== 'string' || !src || src.length > MAX_SOURCE) return false;
  if (/\\[1-9]|\\k</.test(src)) return false;
  if (ADJACENT_QUANTIFIER_RE.test(src)) return false;
  if ((src.match(/(?<!\\)\.[*+]/g) || []).length > 2) return false;
  const stack = [{ unbounded: false, alt: false }];
  let unboundedTotal = 0;
  let inClass = false;
  const quantAt = (i) => {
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
      const g = stack.pop();
      const q = quantAt(i + 1);
      if (q === 'unbounded') {
        if (g.unbounded || g.alt) return false;
        unboundedTotal++;
      }
      const parent = stack[stack.length - 1];
      if (g.unbounded || q === 'unbounded') parent.unbounded = true;
      continue;
    }
    if (quantAt(i) === 'unbounded' && i > 0) { top.unbounded = true; unboundedTotal++; }
  }
  if (stack.length !== 1 || inClass) return false;
  return unboundedTotal <= MAX_UNBOUNDED;
}


const MAX_UNBOUNDED = 6;
const ADJACENT_QUANTIFIER_RE = /(\\[sSwWdD]|\.|[A-Za-z0-9 ])[*+]\??\1[*+]/;
const PROBE_LENGTHS = [200, 1000, 5000];
const PROBE_BUDGET_MS = [4, 12, 40];

export function isFastOnAdversarialInput(re, source) {
  const words = (source.match(/[a-z]{3,}/gi) ?? []).slice(0, 4);
  re.test('warm up');
  const seeds = [' ', 'a', '0', '\n', '-', 'a ', ...words.map((w) => w.toLowerCase() + ' ')];
  for (const seed of seeds) {
    for (const [step, length] of PROBE_LENGTHS.entries()) {
      const input = seed.repeat(Math.ceil(length / seed.length)).slice(0, length) + '!\u0000';
      const started = performance.now();
      re.test(input);
      if (performance.now() - started > PROBE_BUDGET_MS[step]) return false;
    }
  }
  return true;
}

function isValidDomain(d) {
  return typeof d === 'string' && d.length <= 253 &&
    /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d) &&
    !/^\d+\.\d+\.\d+\.\d+$/.test(d);
}

function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

function readYaml(file) {
  if (!fs.existsSync(file)) return {};
  return YAML.parse(fs.readFileSync(file, 'utf8')) ?? {};
}

export function compileRules(root, { date = new Date() } = {}) {
  const dir = path.join(root, 'rules');
  const errors = [];
  const d = readYaml(path.join(dir, 'domains.yaml'));
  const a = readYaml(path.join(dir, 'authors.yaml'));
  const p = readYaml(path.join(dir, 'patterns.yaml'));

  const domains = [];
  for (const [i, e] of (d.domains ?? []).entries()) {
    const dom = String(e?.domain ?? '').trim().toLowerCase().replace(/^www\./, '');
    if (!isValidDomain(dom)) { errors.push(`domains[${i}]: invalid domain "${e?.domain}"`); continue; }
    if (!e.reason) errors.push(`domains[${i}] ${dom}: missing reason`);
    if (!e.source) errors.push(`domains[${i}] ${dom}: missing source`);
    if (domains.includes(dom)) errors.push(`domains[${i}]: duplicate ${dom}`);
    else domains.push(dom);
  }

  const authors = [];
  for (const [i, e] of (a.authors ?? []).entries()) {
    const platform = String(e?.platform ?? '').toLowerCase();
    const id = String(e?.id ?? '').trim();
    if (!PLATFORMS.has(platform)) { errors.push(`authors[${i}]: unknown platform "${platform}"`); continue; }
    if (!id || id.length > 100) { errors.push(`authors[${i}]: invalid id`); continue; }
    if (!e.reason) errors.push(`authors[${i}] ${platform}:${id}: missing reason`);
    authors.push({ platform, id });
  }

  const patterns = [];
  const ids = new Set();
  for (const [i, e] of (p.patterns ?? []).entries()) {
    const id = String(e?.id ?? '');
    const where = `patterns[${i}] ${id}`;
    if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) { errors.push(`${where}: bad id`); continue; }
    if (ids.has(id)) { errors.push(`${where}: duplicate id`); continue; }
    ids.add(id);
    const source = e.re ?? e.source;
    const flags = e.flags ?? 'i';
    const weight = Number(e.weight);
    const code = e.code ?? 'rule-pattern';
    const label = String(e.label ?? '');
    if (!/^[imu]*$/.test(flags) || new Set(flags).size !== flags.length) { errors.push(`${where}: flags must be a subset of "imu"`); continue; }
    if (!isSafeRegexSource(source)) { errors.push(`${where}: regex rejected (too long or catastrophic-backtracking shape)`); continue; }
    let compiledRe;
    try { compiledRe = new RegExp(source, flags); } catch (err) { errors.push(`${where}: ${err.message}`); continue; }
    if (!isFastOnAdversarialInput(compiledRe, source)) { errors.push(`${where}: regex too slow on adversarial input`); continue; }
    if (!(weight > 0 && weight <= MAX_WEIGHT)) { errors.push(`${where}: weight must be in (0, ${MAX_WEIGHT}]`); continue; }
    if (!PATTERN_CODES.has(code)) { errors.push(`${where}: code "${code}" not allowed`); continue; }
    if (!label || label.length > 32) { errors.push(`${where}: label must be 1..32 chars`); continue; }
    patterns.push({ id, source, flags, weight, code, label });
  }

  if (errors.length) throw new Error('Rule compilation failed:\n  ' + errors.join('\n  '));

  const body = JSON.stringify({ domains, authors, patterns });
  const ymd = `${date.getUTCFullYear()}.${date.getUTCMonth() + 1}.${date.getUTCDate()}`;
  return { version: `${ymd}-${fnv(body)}`, domains, authors, patterns };
}

const isCli = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isCli) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const outArg = process.argv.find((x) => x.startsWith('--out='));
  const out = outArg ? path.resolve(outArg.slice(6)) : path.join(root, 'src/generated/rules.json');
  try {
    const rules = compileRules(root);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(rules));
    console.log(`rules ${rules.version}: ${rules.domains.length} domains, ${rules.authors.length} authors, ${rules.patterns.length} patterns -> ${path.relative(root, out)}`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
