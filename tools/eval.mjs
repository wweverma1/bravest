import * as esbuild from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compileRules } from './compile-rules.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? true];
}));

const THRESHOLDS = {
  chill: { slop: 0.85, uncertain: 0.6 },
  balanced: { slop: 0.7, uncertain: 0.45 },
  strict: { slop: 0.55, uncertain: 0.3 },
};

async function loadLayer1() {
  const outfile = path.join(os.tmpdir(), `bravest-eval-${process.pid}.mjs`);
  const entry = path.join(os.tmpdir(), `bravest-eval-entry-${process.pid}.ts`);
  const rel = (p) => path.relative(path.dirname(entry), path.join(root, p)).split(path.sep).join('/');
  fs.writeFileSync(entry, `export * from '${rel('src/filters/layer1.ts')}';\nexport * from '${rel('src/filters/session.ts')}';\n`);
  await esbuild.build({
    entryPoints: [entry],
    absWorkingDir: root,
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    outfile,
    logLevel: 'error',
  });
  const mod = await import(pathToFileURL(outfile).href);
  fs.rmSync(outfile, { force: true });
  fs.rmSync(entry, { force: true });
  return mod;
}

function readCorpus(name) {
  const file = path.join(root, 'tests/fixtures/corpus', `${name}.jsonl`);
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l, i) => ({ ...JSON.parse(l), _line: i + 1, _split: name }));
}

const pct = (x) => (Number.isFinite(x) ? x.toFixed(3) : '  n/a');
const preview = (it) => (it.title ? `[${it.title}] ` : '') + (it.text || '').replace(/\s+/g, ' ').slice(0, 90);

function signalName(sig) {
  if (sig.ruleId) return sig.ruleId;
  const tail = (sig.detail ?? '').split(' · ')[1] ?? '';
  const key = tail.toLowerCase().replace(/[^a-z\s-]/g, ' ').trim().split(/\s+/).filter((w) => w.length > 2)[0];
  return key ? `${sig.code}:${key}` : sig.code;
}

function signalNames(r) {
  return [...new Set(r.signals.filter((x) => x.weight > 0).map(signalName))];
}

function attribution(items, results, t, sens) {
  const table = new Map();
  const lines = [];
  items.forEach((it, i) => {
    const r = results[i];
    if (!(r.decisive || r.score >= t.slop)) return;
    const outcome = it.label === 'slop' ? 'TP' : 'FP';
    const names = signalNames(r);
    lines.push(`    ${outcome} ${it._split}:${it._line} score=${r.decisive ? 'decisive' : r.score} ${names.join(', ')}`);
    for (const n of names) {
      const row = table.get(n) ?? { tp: 0, fp: 0 };
      row[outcome === 'TP' ? 'tp' : 'fp']++;
      table.set(n, row);
    }
  });
  console.log(`  attribution @${sens} (signal names on predicted-slop items):`);
  for (const l of lines) console.log(l);
  console.log(`  per-signal @${sens}: ` + [...table].sort((a, b) => b[1].tp + b[1].fp - a[1].tp - a[1].fp).map(([n, v]) => `${n} tp=${v.tp} fp=${v.fp}`).join(' | '));
}

function evaluate(items, results, name) {
  console.log(`\n=== ${name}: ${items.length} items (${items.filter((i) => i.label === 'slop').length} slop / ${items.filter((i) => i.label === 'clean').length} clean) ===`);
  const abstained = results.filter((r) => r.signals.some((s) => s.detail?.startsWith('Abstained'))).length;
  console.log(`abstained (soft signals off): ${abstained}`);
  if (args.dist) {
    for (const label of ['clean', 'slop']) {
      const scores = items.map((it, i) => [it, results[i]]).filter(([it]) => it.label === label).map(([, r]) => (r.decisive ? 1 : r.score)).sort((a, b) => b - a);
      console.log(`  ${label} scores: ${scores.map((x) => x.toFixed(2)).join(' ')}`);
    }
    items.forEach((it, i) => {
      if (it.label === 'clean' && results[i].score > 0.1) console.log(`    clean ${it._split}:${it._line} ${results[i].score} ${results[i].signals.map((x) => x.detail).join(' | ')}\n       ${preview(it)}`);
    });
  }
  console.log('sensitivity  precision  recall     F1     TP  FP  FN  TN  clean-in-uncertain  slop-in-uncertain (sent to Layer 2)');
  const report = {};
  for (const [sens, t] of Object.entries(THRESHOLDS)) {
    let tp = 0, fp = 0, fn = 0, tn = 0, band = 0, slopBand = 0;
    const fps = [], fns = [];
    items.forEach((it, i) => {
      const r = results[i];
      const pred = r.decisive || r.score >= t.slop;
      const slop = it.label === 'slop';
      if (pred && slop) tp++;
      else if (pred && !slop) { fp++; fps.push({ it, r }); }
      else if (!pred && slop) { fn++; fns.push({ it, r }); if (r.score >= t.uncertain) slopBand++; }
      else { tn++; if (r.score >= t.uncertain) band++; }
    });
    const p = tp / (tp + fp), rc = tp / (tp + fn), f1 = (2 * p * rc) / (p + rc);
    report[sens] = { precision: p, recall: rc, f1, tp, fp, fn, tn, band, slopBand };
    console.log(`${sens.padEnd(11)}  ${pct(p)}      ${pct(rc)}   ${pct(f1)}  ${String(tp).padStart(3)} ${String(fp).padStart(3)} ${String(fn).padStart(3)} ${String(tn).padStart(3)}  ${String(band).padStart(18)}  ${slopBand}`);
    for (const { it, r } of fps) {
      console.log(`    FP ${it._split}:${it._line} score=${r.score} ${r.signals.filter((s) => s.weight > 0).map((s) => s.detail).join(' | ')}\n       ${preview(it)}`);
    }
    if (args.split || args.attribution) attribution(items, results, t, sens);
    if (args.verbose) {
      for (const { it, r } of fns) console.log(`    FN ${it._split}:${it._line} score=${r.score} ${preview(it).slice(0, 60)}\n       ${r.signals.map((x) => x.detail).join(" | ")}`);
    }
  }
  return report;
}

const { scoreItem, SessionTemplateIndex } = await loadLayer1();
const rules = compileRules(root);
const baseCtx = { rules, blockedDomains: [], blockedAuthors: [] };
const NOW = Date.UTC(2026, 11, 20);
const splits = args.split ? String(args.split).split(',') : ['dev'];
const asItem = (it) => {
  const { label, note, _line, _split, ...rest } = it;
  return { hash: '', ...rest };
};
const runSplit = (items) => {
  const ctx = { ...baseCtx, session: new SessionTemplateIndex(), authors: {}, now: NOW };
  return items.map((it) => scoreItem(asItem(it), ctx));
};
const all = [];
for (const split of splits) {
  const items = readCorpus(split);
  if (!items.length) { console.log(`(no ${split}.jsonl)`); continue; }
  evaluate(items, runSplit(items), split);
  all.push(...items);
}
if (splits.length > 1 && all.length) evaluate(all, runSplit(all), 'combined');
const ctx = { ...baseCtx, session: new SessionTemplateIndex(), authors: {}, now: NOW };
let seed = 12345;
const rnd = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0);
for (let i = 0; i < 2000; i++) ctx.session.observe((BigInt(rnd()) << 32n) | BigInt(rnd()), `x:a${i % 500}`);

const rounds = 50;
const t0 = performance.now();
for (let r = 0; r < rounds; r++) for (const it of all) scoreItem(asItem(it), ctx);
const per = (performance.now() - t0) / (rounds * all.length);
const long = { hash: '', kind: 'article', domain: 'example.org', text: all.map((i) => i.text).join('\n').slice(0, 5000) };
for (let r = 0; r < 100; r++) scoreItem(long, ctx);
const batches = [];
for (let b = 0; b < 9; b++) {
  const t1 = performance.now();
  for (let r = 0; r < 50; r++) scoreItem(long, ctx);
  batches.push((performance.now() - t1) / 50);
}
batches.sort((x, y) => x - y);
const perLong = batches[Math.floor(batches.length / 2)];
const perLongMax = batches[batches.length - 1];
console.log(`\nperf: ${per.toFixed(4)} ms/item average over ${rounds * all.length} scorings; ${perLong.toFixed(3)} ms median (${perLongMax.toFixed(3)} worst batch) for a 5,000-char item; session index ${ctx.session.size} entries (rules ${rules.version}, ${rules.patterns.length} patterns)`);
