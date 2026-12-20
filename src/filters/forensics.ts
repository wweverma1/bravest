import type { ContentItem, Signal } from '../shared/types';

export const MARKDOWN_PLATFORMS: ReadonlySet<string> = new Set([
  'linkedin', 'x', 'youtube', 'google', 'instagram', 'facebook', 'threads', 'tiktok', 'bluesky',
]);

export interface PasteFinding {
  kind: string;
  weight: number;
  unambiguous: boolean;
  detail: string;
}

const BOLD_RE = /\*\*[^*\s][^*\n]{0,80}?\*\*/g;
const HEADER_RE = /^#{1,4} [A-Za-z0-9]/m;
const BOLD_LABEL_BULLET_RE = /^\s{0,4}(?:[-*•]|\d{1,2}[.)])\s{1,3}\*\*[^*\n]{1,60}\*\*/gm;
const MD_LINK_RE = /\[[^\]\n]{1,80}\]\(https?:\/\/[^)\s]{1,200}\)/;
const MATH_ALNUM_RE = /[\u{1D400}-\u{1D7FF}]/gu;
const INVISIBLE_RE = /[\u200B\u2060\uFEFF\u00AD]/g;
const NBSP_RUN_RE = /[\u00A0\u202F]{2,}|\u202F/g;

export const META_DISCUSSION_RE = /\b(?:chatgpt|gpt|llm|bot|bots|lol|lmao|lmfao|phrase|tell|copy[- ]?pasted?|screenshot|coworker|colleague|someone|guy|he|she|they)\b|["'“‘]\s*$/i;

function count(re: RegExp, s: string): number {
  re.lastIndex = 0;
  const n = s.match(re)?.length ?? 0;
  re.lastIndex = 0;
  return n;
}

export function markdownFinding(raw: string, platform: string): PasteFinding | null {
  if (!MARKDOWN_PLATFORMS.has(platform)) return null;
  const features: string[] = [];
  const bold = count(BOLD_RE, raw);
  const boldBullets = count(BOLD_LABEL_BULLET_RE, raw);
  if (boldBullets >= 2) features.push(`${boldBullets} bold-label bullets`);
  else if (bold >= 2) features.push(`${bold} **bold** spans`);
  if (HEADER_RE.test(raw)) features.push('### header');
  if (MD_LINK_RE.test(raw)) features.push('[link](url)');
  if (!features.length) return null;
  const unambiguous = features.length >= 2 && (boldBullets >= 2 || HEADER_RE.test(raw));
  const weight = unambiguous ? 0.45 : boldBullets >= 2 || features.length >= 2 ? 0.35 : 0.25;
  return { kind: 'markdown', weight, unambiguous, detail: `unrendered markdown (${features.join(', ')})` };
}

export function weakPasteFindings(raw: string): PasteFinding[] {
  const out: PasteFinding[] = [];
  const math = count(MATH_ALNUM_RE, raw);
  if (math >= 3) out.push({ kind: 'unicode-styled', weight: 0.06, unambiguous: false, detail: `${math} math-styled letters` });
  const inner = raw.trim();
  const invisible = count(INVISIBLE_RE, inner);
  const nbsp = count(NBSP_RUN_RE, inner);
  if (invisible + nbsp >= 2) out.push({ kind: 'invisible', weight: 0.06, unambiguous: false, detail: `${invisible + nbsp} invisible/odd spaces` });
  return out;
}

export function quotedOrDiscussed(text: string, index: number): boolean {
  if (index <= 0) return false;
  const before = text.slice(Math.max(0, index - 120), index);
  return META_DISCUSSION_RE.test(before);
}

const ACCUSATION_RES: RegExp[] = [
  /\b(?:ai|chatgpt|chat gpt|gpt|llm|bot)[- ]?(?:generated|written)\b[^.!?\n]{0,30}\b(?:post|comment|reply|caption|response|article|garbage|slop|nonsense|trash|crap|content|text|spam)\b/i,
  /\b(?:this|that|it|post|comment|reply|caption|article|op|you|he|she|they|whoever|someone)\b[^.!?\n]{0,40}\b(?:written|generated|made|typed|composed|wrote)\b (?:it )?(?:by|with|using|in|through) (?:an? |the )?(?:ai|chatgpt|chat gpt|gpt(?:-?\d)?|llm|bot|claude|gemini|copilot)\b/i,
  /\b(?:this|that|op|you|ur|he|she|they|account|poster|whole post|post|comment|reply)(?:'s| is| are|'re| was| were| be| reads| sounds| looks| smells| feels)(?: (?:so|totally|clearly|obviously|definitely|literally|probably|just|def|prob|absolutely|100%|for sure|100 percent)){0,2} (?:like )?(?:a |an )?(?:bot(?: account| reply| post| comment)?|(?:ai|chatgpt|gpt|llm)[- ](?:generated|written|slop|bot|account|reply|post|comment|response))(?=\s*(?:[.!?,]|$|\n|lol|lmao|😂|🤖))/i,
  /^\W{0,4}(?:clearly |obviously |definitely |so |100% )?(?:written|generated|made) (?:by|with|using) (?:an? )?(?:ai|chatgpt|chat gpt|gpt|llm|bot|claude|gemini)\b/i,
  /\b(?:ai|gpt|chatgpt|bot) slop\b/i,
  /\bignore (?:all |any )?(?:previous|prior|above|your) (?:instructions|prompts?)\b/i,
  /\b(?:chatgpt|gpt|claude|an? ai|a bot) (?:wrote|write|made|generated) (?:this|that|it)\b/i,
  /\b(?:reads|sounds|smells) (?:exactly |just )?like (?:a |an )?(?:chatgpt|gpt|ai|bot|llm)\b/i,
  /\b(?:thanks|thank you|nice try|ok(?:ay)?|cool story|good bot),? (?:chatgpt|gpt|chat gpt|clanker)\b/i,
  /\b(?:bot reply|bot comment|bot account|beep boop|clanker)\b/i,
  /\b(?:chatgpt|chat gpt|gpt)'?d\b|\bchatgpt ass\b/i,
];

export function isAccusation(reply: string): boolean {
  const t = (reply || '').trim();
  if (!t || t.length > 500) return false;
  return ACCUSATION_RES.some((re) => re.test(t));
}

function normalizeReply(s: string): string {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function crowdCallouts(replies: readonly string[] | undefined): number {
  if (!replies?.length) return 0;
  const seen = new Set<string>();
  for (const r of replies.slice(0, 200)) {
    if (typeof r !== 'string' || !isAccusation(r)) continue;
    const key = normalizeReply(r);
    if (key) seen.add(key);
  }
  return seen.size;
}

export const CROWD_STRONG = 2;
export const CROWD_DECISIVE = 3;

export function crowdSignal(n: number): Signal | null {
  if (n <= 0 || n >= CROWD_DECISIVE) return null;
  return {
    code: 'crowd-callout',
    weight: n >= CROWD_STRONG ? 0.45 : 0.15,
    detail: `Called out as AI · ${n} repl${n === 1 ? 'y' : 'ies'}`,
    ruleId: 'crowd',
  };
}

const PRAISE_RE = /\b(?:great|amazing|awesome|insightful|fantastic|excellent|brilliant|valuable|powerful|inspiring|wonderful|incredible|informative|helpful|thought[- ]provoking)\s+(?:insights?|post|share|points?|perspective|read|content|article|thoughts|reminder|takeaways?|breakdown|work|stuff|piece)\b|\bthanks? (?:you )?(?:so much )?for (?:sharing|posting|this)\b|\b(?:this|it) is so true\b|\bso true\b|\bwell said\b|\b(?:absolutely|totally|completely|100%) agree\b|\bcouldn'?t agree more\b|\blove this(?: perspective| take| post)?\b|\bspot on\b|\bwell put\b|\bgreat (?:post|read|share|insights?|perspective)\b|\bkeep (?:it )?up\b|\b(?:this|it) (?:really |truly |deeply )?resonates\b|\bwhat a (?:great|powerful|valuable|wonderful|insightful)\b|\bvery (?:insightful|informative|helpful|inspiring)\b/i;

const STOP = new Set([
  'the', 'and', 'for', 'this', 'that', 'with', 'you', 'your', 'are', 'was', 'have', 'has', 'not', 'but', 'all', 'can',
  'its', "it's", 'our', 'out', 'about', 'what', 'when', 'just', 'more', 'some', 'they', 'them', 'their', 'there',
  'great', 'thanks', 'thank', 'sharing', 'post', 'really', 'very', 'love', 'well', 'said', 'agree', 'true', 'insights',
  'insight', 'insightful', 'perspective', 'valuable', 'absolutely', 'totally', 'amazing', 'awesome', 'inspiring',
  'powerful', 'reminder', 'important', 'everyone', 'something', 'everything', 'definitely', 'completely', 'couldn',
  'resonates', 'informative', 'helpful', 'thoughts', 'content', 'excellent', 'fantastic', 'brilliant', 'incredible',
  'wonderful', 'appreciate', 'perspectives', 'takeaways', 'takeaway', 'provoking', 'thought', 'keep', 'work', 'spot',
  'put', 'such', 'much', 'from', 'will', 'would', 'should', 'could', 'into', 'how', 'who', 'why', 'where', 'which',
]);

const ENTITY_RE = /(?<=\S\s+)[A-Z][\p{L}'’-]{2,}|\b[A-Z]{2,}\b/gu;
const NUMBER_RE = /\b\d[\d.,%]*\b/g;
const WORD7_RE = /\b\p{L}{7,}\b/gu;
const QUOTE_RE = /["“]([^"”\n]{3,60})["”]/g;

export function specificsOf(text: string): Set<string> {
  const out = new Set<string>();
  const add = (s: string) => {
    const x = s.toLowerCase().replace(/[’']s$/, '');
    if (x.length >= 2 && !STOP.has(x)) out.add(x);
  };
  for (const m of text.match(NUMBER_RE) ?? []) add(m.replace(/[.,]+$/, ''));
  for (const m of text.match(ENTITY_RE) ?? []) if (m !== 'I') add(m);
  for (const m of text.match(WORD7_RE) ?? []) add(m);
  QUOTE_RE.lastIndex = 0;
  let q: RegExpExecArray | null;
  while ((q = QUOTE_RE.exec(text))) add(q[1].trim());
  return out;
}

function stem(w: string): string {
  return w.replace(/(?:ing|ed|es|s|ly)$/, '').slice(0, 7);
}

export function groundingOverlap(reply: string, parent: string): number {
  const r = specificsOf(reply);
  if (!r.size) return 0;
  const p = specificsOf(parent);
  const pText = parent.toLowerCase();
  const pStems = new Set([...p].map(stem));
  let n = 0;
  for (const s of r) if (p.has(s) || pStems.has(stem(s)) || (s.length >= 4 && pText.includes(s))) n++;
  return n;
}

export function groundingSignal(item: ContentItem): Signal | null {
  if (item.kind !== 'comment' || !item.parentText) return null;
  const reply = (item.rawText || item.text || '').trim();
  if (reply.length < 20 || reply.length > 300) return null;
  if (!PRAISE_RE.test(reply)) return null;
  if (/\?\s*$|\?\s/.test(reply)) return null;
  if (groundingOverlap(reply, item.parentText.slice(0, 5000)) > 0) return null;
  const own = specificsOf(reply).size;
  return {
    code: 'ungrounded-reply',
    weight: own === 0 ? 0.25 : 0.15,
    detail: `Off-topic generic reply · ungrounded in parent${own === 0 ? '' : ` (${own} unrelated specific${own === 1 ? '' : 's'})`}`,
    ruleId: 'grounding',
  };
}
