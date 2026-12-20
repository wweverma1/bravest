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
  await esbuild.build({
    entryPoints: [path.join(root, 'src/filters/layer1.ts')],
    bundle: true,
    format: 'esm',
    platform: 'neutral',
    outfile,
    logLevel: 'error',
  });
  const mod = await import(pathToFileURL(outfile).href);
  fs.rmSync(outfile, { force: true });
  return mod;
}

function readCorpus(name) {
  const file = path.join(root, 'tests/fixtures/corpus', `${name}.jsonl`);
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l, i) => ({ ...JSON.parse(l), _line: i + 1, _split: name }));
}

const pct = (x) => (Number.isFinite(x) ? x.toFixed(3) : '  n/a');
const preview = (it) => (it.title ? `[${it.title}] ` : '') + (it.text || '').replace(/\s+/g, ' ').slice(0, 90);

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
    if (args.verbose) {
      for (const { it, r } of fns) console.log(`    FN ${it._split}:${it._line} score=${r.score} ${preview(it).slice(0, 60)}\n       ${r.signals.map((x) => x.detail).join(" | ")}`);
    }
  }
  return report;
}

const { scoreItem } = await loadLayer1();
const rules = compileRules(root);
const ctx = { rules, blockedDomains: [], blockedAuthors: [] };
const splits = args.split ? [String(args.split)] : ['dev', 'holdout', 'holdout2'];
const all = [];
for (const split of splits) {
  const items = readCorpus(split);
  if (!items.length) { console.log(`(no ${split}.jsonl)`); continue; }
  const results = items.map((it) => scoreItem({ hash: '', ...it }, ctx));
  evaluate(items, results, split);
  all.push(...items);
}
if (splits.length > 1 && all.length) evaluate(all, all.map((it) => scoreItem({ hash: '', ...it }, ctx)), 'combined');

const rounds = 50;
const t0 = performance.now();
for (let r = 0; r < rounds; r++) for (const it of all) scoreItem({ hash: '', ...it }, ctx);
const per = (performance.now() - t0) / (rounds * all.length);
const long = { hash: '', kind: 'article', domain: 'example.org', text: all.map((i) => i.text).join('\n').slice(0, 5000) };
const t1 = performance.now();
for (let r = 0; r < 200; r++) scoreItem(long, ctx);
const perLong = (performance.now() - t1) / 200;
console.log(`\nperf: ${per.toFixed(4)} ms/item average over ${rounds * all.length} scorings; ${perLong.toFixed(3)} ms for a 5,000-char item (rules ${rules.version}, ${rules.patterns.length} patterns)`);
