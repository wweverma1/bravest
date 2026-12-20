// Bravest build: esbuild bundles + rule compilation + manifest per target.
// Usage: node tools/build.mjs --target=chrome|firefox [--watch]
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { compileRules } from './compile-rules.mjs';

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, v] = a.replace(/^--/, '').split('=');
  return [k, v ?? true];
}));
const target = args.target === 'firefox' ? 'firefox' : 'chrome';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const out = path.join(root, target === 'chrome' ? 'dist' : 'dist-firefox');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

// 1. Rules (YAML -> JSON, validated) — bundled into content + background via import.
const rules = compileRules(root);
fs.mkdirSync(path.join(root, 'src/generated'), { recursive: true });
fs.writeFileSync(path.join(root, 'src/generated/rules.json'), JSON.stringify(rules));

// 2. Bundles
const common = {
  bundle: true,
  minify: !args.watch,
  sourcemap: args.watch ? 'inline' : false,
  target: target === 'chrome' ? 'chrome120' : 'firefox128',
  define: { __TARGET__: JSON.stringify(target), __VERSION__: JSON.stringify(pkg.version) },
  logLevel: 'info',
  legalComments: 'none',
};
const entries = [
  { in: 'src/background/index.ts', out: 'background', format: 'esm' },
  { in: 'src/content/index.ts', out: 'content', format: 'iife' },
  { in: 'src/popup/popup.ts', out: 'popup', format: 'iife' },
];
if (target === 'chrome') entries.push({ in: 'src/offscreen/offscreen.ts', out: 'offscreen', format: 'esm' });

const contexts = [];
for (const e of entries) {
  if (!fs.existsSync(path.join(root, e.in))) { console.warn(`skip missing entry ${e.in}`); continue; }
  const opts = { ...common, entryPoints: { [e.out]: path.join(root, e.in) }, outdir: out, format: e.format };
  if (args.watch) { const ctx = await esbuild.context(opts); await ctx.watch(); contexts.push(ctx); }
  else await esbuild.build(opts);
}

// 3. Static files
const copy = (from, to) => { if (fs.existsSync(from)) fs.cpSync(from, to, { recursive: true }); };
copy(path.join(root, 'public'), out);
for (const f of ['popup.html', 'popup.css']) copy(path.join(root, 'src/popup', f), path.join(out, f));
if (target === 'chrome') copy(path.join(root, 'src/offscreen/offscreen.html'), path.join(out, 'offscreen.html'));
copy(path.join(root, 'LICENSE'), path.join(out, 'LICENSE'));

// 4. Manifest
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
manifest.version = pkg.version;
if (target === 'firefox') {
  manifest.background = { scripts: ['background.js'], type: 'module' };
  manifest.permissions = manifest.permissions.filter((p) => p !== 'offscreen');
  manifest.browser_specific_settings = { gecko: { id: 'bravest@wweverma1.github.io', strict_min_version: '128.0' } };
  delete manifest.minimum_chrome_version;
}
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`Built ${target} -> ${path.relative(root, out)} (rules ${rules.version})`);
