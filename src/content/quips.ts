import type { QuipSet } from '../shared/types';
import type { SendFn } from './scheduler';

export const QUIP_MAX = 90;

export const FALLBACK_QUIPS: readonly string[] = [
  'Someone just used the word “delve”.',
  'What a rich tapestry.',
  'I hope this helps!',
  'Humbled and excited to announce.',
  'Dead internet theory, but make it a feed.',
  'Somewhere, a content farm is having a great day.',
  'Count the em-dashes. Go on.',
  'Another game-changer.',
  'Nobody is talking about this.',
  'You might be the only human on this page.',
];

export function cleanQuip(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const t = raw.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  const chars = [...t];
  return chars.length > QUIP_MAX ? chars.slice(0, QUIP_MAX - 1).join('').trimEnd() + '…' : t;
}

export function parseQuipSet(res: unknown): string[] {
  const set = res as Partial<QuipSet> | null | undefined;
  if (!set || typeof set !== 'object' || !Array.isArray(set.quips)) return [];
  const out: string[] = [];
  for (const q of set.quips) {
    const t = cleanQuip((q as { text?: unknown } | null)?.text);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= 500) break;
  }
  return out;
}

export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export class QuipBook {
  private quips: string[] = [...FALLBACK_QUIPS];
  private last = -1;
  private loading: Promise<boolean> | null = null;
  private listeners: (() => void)[] = [];
  readonly offset: number;
  loaded = false;

  constructor(offset = Math.floor(Math.random() * 9973)) {
    this.offset = offset;
  }

  get size(): number {
    return this.quips.length;
  }

  onLoad(fn: () => void): void {
    this.listeners.push(fn);
  }

  set(list: string[]): void {
    const clean = list.map(cleanQuip).filter(Boolean);
    if (!clean.length) return;
    this.quips = clean;
    this.loaded = true;
    this.last = -1;
    for (const fn of this.listeners) fn();
  }

  load(send: SendFn): Promise<boolean> {
    if (this.loading) return this.loading;
    this.loading = send({ type: 'get-quips' })
      .then((res) => {
        const list = parseQuipSet(res);
        if (list.length) this.set(list);
        return list.length > 0;
      })
      .catch(() => false);
    return this.loading;
  }

  pick(key: string): string {
    const n = this.quips.length;
    let i = (hash32(key) + this.offset) % n;
    if (n > 1 && i === this.last) i = (i + 1) % n;
    this.last = i;
    return this.quips[i];
  }
}
