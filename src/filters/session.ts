const LEAD_EMOJI_RE = /^(?:\p{Extended_Pictographic}|[0-9#*]\uFE0F?\u20E3|[\u{1F1E6}-\u{1F1FF}])/u;
const BULLET_RE = /^(?:[-*•·▪◦►▶→➡➜✓✔☑–—]\s|\d{1,2}[.)]\s|\(?[a-z]\)\s)/u;
const FNV64_OFFSET = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;
const MASK64 = 0xffffffffffffffffn;

export const DEFAULT_MAX_DISTANCE = 3;
export const DEFAULT_CAPACITY = 2000;

function lineToken(line: string): string {
  const t = line.trim();
  if (!t) return '_';
  if (LEAD_EMOJI_RE.test(t)) return 'E';
  if (BULLET_RE.test(t)) return 'B';
  if (t.length <= 60 && /[:?]$/.test(t)) return 'H';
  if (t.length < 50) return 's';
  if (t.length < 140) return 'm';
  return 'l';
}

const SKELETON_CACHE_SIZE = 256;
const skeletonCache = new Map<string, string>();

export function skeletonOf(raw: string): string {
  const key = raw || '';
  const cached = skeletonCache.get(key);
  if (cached !== undefined) return cached;
  const result = computeSkeleton(key);
  if (skeletonCache.size >= SKELETON_CACHE_SIZE) {
    const oldest = skeletonCache.keys().next().value;
    if (oldest !== undefined) skeletonCache.delete(oldest);
  }
  skeletonCache.set(key, result);
  return result;
}

function computeSkeleton(raw: string): string {
  const out: string[] = [];
  for (const line of (raw || '').replace(/\r\n?/g, '\n').split('\n')) {
    const tok = lineToken(line);
    if (tok === '_' && (out.length === 0 || out[out.length - 1] === '_')) continue;
    out.push(tok);
  }
  while (out.length && out[out.length - 1] === '_') out.pop();
  return out.join('');
}

export function skeletonLines(skeleton: string): number {
  let n = 0;
  for (const c of skeleton) if (c !== '_') n++;
  return n;
}

export function structuralTokens(skeleton: string): number {
  let n = 0;
  for (const c of skeleton) if (c === 'E' || c === 'B' || c === 'H') n++;
  return n;
}

function fnv64(s: string): bigint {
  let h = FNV64_OFFSET;
  for (let i = 0; i < s.length; i++) {
    h ^= BigInt(s.charCodeAt(i));
    h = (h * FNV64_PRIME) & MASK64;
  }
  return h;
}

export function simhash64(tokens: string[]): bigint {
  if (!tokens.length) return 0n;
  const shingles: string[] = [];
  if (tokens.length < 3) shingles.push(tokens.join('\u0001'));
  else for (let i = 0; i + 3 <= tokens.length; i++) shingles.push(`${tokens[i]}\u0001${tokens[i + 1]}\u0001${tokens[i + 2]}`);
  const acc = new Int32Array(64);
  for (const sh of shingles) {
    const h = fnv64(sh);
    const lo = Number(h & 0xffffffffn);
    const hi = Number(h >> 32n);
    for (let b = 0; b < 32; b++) {
      acc[b] += (lo >>> b) & 1 ? 1 : -1;
      acc[b + 32] += (hi >>> b) & 1 ? 1 : -1;
    }
  }
  let lo = 0;
  let hi = 0;
  for (let b = 0; b < 32; b++) {
    if (acc[b] > 0) lo |= 1 << b;
    if (acc[b + 32] > 0) hi |= 1 << b;
  }
  return (BigInt(hi >>> 0) << 32n) | BigInt(lo >>> 0);
}

function popcount32(x: number): number {
  x -= (x >>> 1) & 0x55555555;
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  x = (x + (x >>> 4)) & 0x0f0f0f0f;
  return Math.imul(x, 0x01010101) >>> 24;
}

function halves(h: bigint): [number, number] {
  const v = h & MASK64;
  return [Number(v >> 32n) >>> 0, Number(v & 0xffffffffn) >>> 0];
}

export function hamming(a: bigint, b: bigint): number {
  const [ah, al] = halves(a);
  const [bh, bl] = halves(b);
  return popcount32((ah ^ bh) >>> 0) + popcount32((al ^ bl) >>> 0);
}

export function parseSimhash(hex: string): bigint | null {
  if (!/^[0-9a-f]{16}$/i.test(hex)) return null;
  return BigInt('0x' + hex);
}

export function formatSimhash(h: bigint): string {
  return (h & MASK64).toString(16).padStart(16, '0');
}

interface Entry { hi: number; lo: number; author: string | undefined }

export class SessionTemplateIndex {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly capacity: number = DEFAULT_CAPACITY) {}

  get size(): number {
    return this.entries.size;
  }

  private key(h: bigint, authorKey: string | undefined): string {
    return `${formatSimhash(h)}|${authorKey ?? ''}`;
  }

  has(h: bigint, authorKey: string | undefined): boolean {
    return this.entries.has(this.key(h, authorKey));
  }

  observe(h: bigint, authorKey: string | undefined): void {
    const key = this.key(h, authorKey);
    const existing = this.entries.get(key);
    if (existing) {
      this.entries.delete(key);
      this.entries.set(key, existing);
      return;
    }
    const [hi, lo] = halves(h);
    this.entries.set(key, { hi, lo, author: authorKey || undefined });
    while (this.entries.size > this.capacity) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
  }

  near(h: bigint, maxDistance: number = DEFAULT_MAX_DISTANCE, excludeAuthor?: string): { count: number; distinctAuthors: number } {
    const [hi, lo] = halves(h);
    const authors = new Set<string>();
    let count = 0;
    for (const e of this.entries.values()) {
      if (excludeAuthor !== undefined && e.author === excludeAuthor && e.hi === hi && e.lo === lo) continue;
      const d = popcount32((e.hi ^ hi) >>> 0) + popcount32((e.lo ^ lo) >>> 0);
      if (d > maxDistance) continue;
      count++;
      if (e.author) authors.add(e.author);
    }
    return { count, distinctAuthors: authors.size };
  }
}
