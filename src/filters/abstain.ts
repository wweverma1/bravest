import type { ContentItem } from '../shared/types';

export type AbstainReason = 'short' | 'non-latin' | 'code' | 'quote';

export interface Judgeability {
  judgeable: boolean;
  reason?: AbstainReason;
}

export const MIN_CHARS: Record<'comment' | 'post' | 'search-result', number> = {
  comment: 60,
  post: 300,
  'search-result': 120,
};

const LETTER_RE = /\p{L}+/gu;
const LATIN_LETTER_RE = /\p{Script=Latin}+/gu;
const CODE_SYMBOL_RE = /[{}();=<>[\]\\|$&]/g;
const CODE_FENCE_RE = /```|^\s{4,}\S|^\s*(?:import|from|def|class|function|const|let|var|return|SELECT|INSERT|#include)\b/m;

function count(re: RegExp, s: string): number {
  return s.match(re)?.length ?? 0;
}

function countChars(re: RegExp, s: string): number {
  return s.length - s.replace(re, '').length;
}

function minCharsFor(kind: ContentItem['kind']): number {
  if (kind === 'comment') return MIN_CHARS.comment;
  if (kind === 'search-result') return MIN_CHARS['search-result'];
  return MIN_CHARS.post;
}

export function assessJudgeability(item: ContentItem): Judgeability {
  const text = (item.rawText || item.text || '').trim();
  const title = (item.title || '').trim();
  const all = `${title} ${text}`.trim();

  const letters = countChars(LETTER_RE, all);
  if (letters >= 10 && countChars(LATIN_LETTER_RE, all) / letters < 0.6) return { judgeable: false, reason: 'non-latin' };

  if (text.length >= 20) {
    const lines = text.split('\n').filter((l) => l.trim());
    const quoted = lines.filter((l) => /^\s*(?:>|&gt;)/.test(l)).length;
    if (lines.length && quoted / lines.length >= 0.5) return { judgeable: false, reason: 'quote' };
    const fenced = CODE_FENCE_RE.test(text);
    if (fenced || count(CODE_SYMBOL_RE, text) / text.length > 0.06) return { judgeable: false, reason: 'code' };
  }

  if (item.kind === 'video') return title || text ? { judgeable: true } : { judgeable: false, reason: 'short' };
  const length = item.kind === 'search-result' || item.kind === 'article' ? all.length : text.length || all.length;
  if (length < minCharsFor(item.kind)) return { judgeable: false, reason: 'short' };
  return { judgeable: true };
}
