import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import YAML from 'yaml';

export const QUIP_LIMITS = { maxQuips: 500, maxChars: 90, maxId: 48 };
const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const FORBIDDEN_RE = /[<>]|https?:|www\.|javascript:|\bon\w+=/i;

export function validateQuips(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.quips)) throw new Error('quips.yaml must contain a quips list');
  if (raw.quips.length === 0 || raw.quips.length > QUIP_LIMITS.maxQuips) throw new Error(`quips count must be 1..${QUIP_LIMITS.maxQuips}`);
  const seen = new Set();
  return raw.quips.map((q, i) => {
    const where = `quip #${i + 1}`;
    if (!q || typeof q.id !== 'string' || typeof q.text !== 'string') throw new Error(`${where}: needs id and text`);
    if (!ID_RE.test(q.id) || q.id.length > QUIP_LIMITS.maxId) throw new Error(`${where}: bad id "${q.id}"`);
    if (seen.has(q.id)) throw new Error(`${where}: duplicate id "${q.id}"`);
    seen.add(q.id);
    const text = q.text.normalize('NFC').trim();
    if (!text || text.length > QUIP_LIMITS.maxChars) throw new Error(`${where}: text must be 1..${QUIP_LIMITS.maxChars} chars`);
    if (FORBIDDEN_RE.test(text)) throw new Error(`${where}: links, markup and handlers are not allowed`);
    return { id: q.id, text };
  });
}

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function compileQuips(root) {
  const file = path.join(root, 'quips', 'quips.yaml');
  const quips = validateQuips(YAML.parse(fs.readFileSync(file, 'utf8')));
  const now = new Date();
  const version = `${now.getUTCFullYear()}.${String(now.getUTCMonth() + 1).padStart(2, '0')}.${String(now.getUTCDate()).padStart(2, '0')}-${fnv1a(JSON.stringify(quips))}`;
  return { version, quips };
}

const isCli = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isCli) {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
  const outArg = process.argv.find((x) => x.startsWith('--out='));
  const out = outArg ? path.resolve(outArg.slice(6)) : path.join(root, 'src', 'generated', 'quips.json');
  const set = compileQuips(root);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(set));
  console.log(`quips ${set.version} (${set.quips.length}) -> ${path.relative(root, out)}`);
}
