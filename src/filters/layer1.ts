import type { AuthorStats, CompiledRules, ContentItem, HeuristicResult, ReasonCode, Verdict } from '../shared/types';
import { SENSITIVITY_THRESHOLD } from '../shared/types';
import { domainMatches } from '../shared/settings';
import { CONTENT_CREDENTIALS, isAiLabel } from './metadata';
import { assessJudgeability, type Judgeability } from './abstain';
import { crowdCallouts, crowdSignal, CROWD_DECISIVE, groundingSignal, markdownFinding, quotedOrDiscussed, weakPasteFindings, type PasteFinding } from './forensics';
import { parseSimhash, hamming, SessionTemplateIndex, simhash64, skeletonLines, skeletonOf, structuralTokens } from './session';
import { applyAuthorPrior, authorPrior } from './authors';

export interface Layer1Context {
  rules: CompiledRules;
  blockedDomains: string[];
  blockedAuthors: string[];
  extraSignals?: HeuristicResult['signals'];
  session?: SessionTemplateIndex;
  authors?: Record<string, AuthorStats>;
  now?: number;
}

type Signal = HeuristicResult['signals'][number];

const MAX_TEXT = 5000;

const FAMILY_CAP: Record<string, number> = {
  opener: 0.75,
  reply: 0.6,
  title: 0.3,
  vocab: 0.35,
  extra: 0.6,
  cadence: 0.45,
  bait: 0.6,
  hashtags: 0.3,
  video: 0.75,
  density: 0.4,
  rule: 0.5,
  label: 0.2,
  paste: 0.45,
  crowd: 0.5,
  template: 0.35,
};

const CODE_FAMILY: Record<string, string> = {
  'template-opener': 'opener',
  'template-cadence': 'cadence',
  'engagement-bait': 'bait',
  'low-density': 'density',
  'ai-voiceover': 'video',
  'rule-pattern': 'rule',
  'paste-artifact': 'paste',
  'crowd-callout': 'crowd',
  'template-cluster': 'template',
  'rule-template': 'template',
  'ungrounded-reply': 'density',
};

export const CODE_LABEL: Record<ReasonCode, string> = {
  'rule-domain': 'Content farm',
  'rule-author': 'Listed slop account',
  'rule-pattern': 'Community rule',
  'ai-label': 'Made with AI label',
  'template-opener': 'Generic AI template',
  'template-cadence': 'Template cadence',
  'engagement-bait': 'Engagement bait',
  'low-density': 'Low information',
  'ai-voiceover': 'AI voiceover compilation',
  'model-judgement': 'Model judgement',
  'user-override': 'Blocked by you',
  'template-cluster': 'Copy-paste template',
  'ungrounded-reply': 'Off-topic generic reply',
  'author-history': 'Repeat slop account',
  'lm-likelihood': 'Machine-like text',
  provenance: 'Chatbot output',
  'paste-artifact': 'Pasted chatbot output',
  'crowd-callout': 'Called out as AI',
  'rule-template': 'Known slop template',
  clean: 'Looks fine',
};

interface CompiledPattern { re: RegExp; weight: number; code: ReasonCode; label: string; id: string }
interface CompiledTemplate { id: string; hash: bigint; maxDistance: number; label: string }
interface CompiledRuleSet { patterns: CompiledPattern[]; paste: CompiledPattern[]; authors: Set<string>; templates: CompiledTemplate[] }
const compiledCache = new WeakMap<CompiledRules, CompiledRuleSet>();

function compiled(rules: CompiledRules): CompiledRuleSet {
  const cached = compiledCache.get(rules);
  if (cached) return cached;
  const patterns: CompiledPattern[] = [];
  const paste: CompiledPattern[] = [];
  for (const p of rules.patterns) {
    try {
      const entry = { re: new RegExp(p.source, p.flags.replace(/[gy]/g, '')), weight: p.weight, code: p.code, label: p.label, id: p.id };
      (p.code === 'paste-artifact' ? paste : patterns).push(entry);
    } catch {
      continue;
    }
  }
  const authors = new Set(rules.authors.map((a) => `${a.platform}:${a.id}`.toLowerCase()));
  const templates: CompiledTemplate[] = [];
  for (const t of rules.templates ?? []) {
    const hash = parseSimhash(t.simhash);
    if (hash !== null) templates.push({ id: t.id, hash, maxDistance: Math.max(0, Math.min(8, t.maxDistance)), label: t.label });
  }
  const result = { patterns, paste, authors, templates };
  compiledCache.set(rules, result);
  return result;
}

const PLATFORM_BY_HOST: [string, string][] = [
  ['youtube.com', 'youtube'], ['youtu.be', 'youtube'], ['reddit.com', 'reddit'], ['x.com', 'x'],
  ['twitter.com', 'x'], ['linkedin.com', 'linkedin'], ['medium.com', 'medium'], ['tiktok.com', 'tiktok'],
  ['instagram.com', 'instagram'], ['facebook.com', 'facebook'], ['threads.net', 'threads'],
  ['bsky.app', 'bluesky'], ['google.com', 'google'],
];

export function platformOf(host: string): string {
  const h = (host || '').toLowerCase();
  for (const [d, p] of PLATFORM_BY_HOST) if (h === d || h.endsWith('.' + d)) return p;
  return '';
}

function authorKeys(item: ContentItem): string[] {
  const keys: string[] = [];
  const plat = platformOf(item.domain);
  for (const v of [item.authorId, item.author]) {
    const x = v?.trim().toLowerCase();
    if (!x) continue;
    keys.push(x);
    if (plat && !x.startsWith(plat + ':')) keys.push(`${plat}:${x}`);
  }
  return keys;
}

const EMOJI_RE = /\p{Extended_Pictographic}/gu;
const LINE_EMOJI_BULLET = /^\s*(?:\p{Extended_Pictographic}|[0-9#*]\uFE0F?\u20E3|[→➡➜▶►•✓✔☑])/u;
const WORD_RE = /[\p{L}\p{N}'’-]+/gu;

const VOCAB_PREFIX = '· vocab-';
const STRONG_PATTERN_WEIGHT = 0.2;
const TITLE_KINDS = new Set<ContentItem['kind']>(['video', 'article', 'search-result']);
const VIDEO_ONLY_LABEL = 'AI voiceover compilation';

function patternFits(p: { code: ReasonCode; label: string }, kind: ContentItem['kind']): boolean {
  if (p.code !== 'ai-voiceover') return true;
  if (p.label === VIDEO_ONLY_LABEL) return kind === 'video';
  return TITLE_KINDS.has(kind);
}

const PROVENANCE_RE = /(?:^|[.!?:]\s+|\n)(as an ai language model,|i cannot fulfill (?:this|that|your) request|i'?m sorry,? but i (?:can(?:no|')t|am unable to) (?:assist|help|fulfill|comply)(?: you)? with (?:this|that|your) request|as of my last (?:knowledge )?update|my knowledge cut-?off (?:date )?is)/i;
const REGENERATE_RE = /(?:^|\n)\s*regenerate response\s*$/i;
const META_DISCUSSION_RE = /\b(?:chatgpt|gpt|llm|bot|bots|lol|lmao|phrase|tell|copy[- ]?pasted?|screenshot)\b|["'“‘]\s*$/i;

function provenanceMatch(text: string): string | null {
  if (REGENERATE_RE.test(text)) return 'regenerate response';
  const m = PROVENANCE_RE.exec(text);
  if (!m) return null;
  const before = text.slice(Math.max(0, m.index - 120), m.index + (m[0].length - m[1].length));
  if (META_DISCUSSION_RE.test(before)) return null;
  return m[1].toLowerCase();
}

const FLUFF_WORDS = new Set([
  'great', 'amazing', 'awesome', 'insightful', 'insights', 'insight', 'thanks', 'thank', 'you', 'for', 'sharing',
  'post', 'love', 'this', 'so', 'really', 'very', 'valuable', 'inspiring', 'well', 'said', 'absolutely', 'agree',
  'totally', 'such', 'a', 'an', 'the', 'is', 'and', 'of', 'perspective', 'point', 'points', 'share', 'nice',
  'fantastic', 'excellent', 'powerful', 'reminder', 'spot', 'on', 'brilliant', 'incredible', 'informative',
  'helpful', 'content', 'keep', 'it', 'up', 'work', 'job', 'interesting', 'wow', 'couldn', 't', 'more', 'what',
  'take', 'truly', 'game', 'changer', 'needed', 'to', 'hear', 'today', 'thought', 'provoking', 'resonates',
  'congrats', 'congratulations', 'well-deserved', 'deserved', 'much', 'appreciate', 'it’s', "it's",
]);

const INFORMAL_RE = /\b(?:lol|lmao|lmfao|rofl|tbh|tbf|idk|imo|imho|ngl|fwiw|btw|smh|wtf|omg|kinda|sorta|gonna|wanna|gotta|dunno|yeah|yep|nope|nah|meh|ugh|haha+|hehe|bruh|dude|pls|plz|thx|ur|cuz)\b/gi;
const DROPPED_APOSTROPHE_RE = /\b(?:dont|cant|wont|didnt|doesnt|isnt|wasnt|arent|couldnt|shouldnt|wouldnt|ive|youre|thats|whats|theres)\b/gi;
const LOWERCASE_SENTENCE_START_RE = /[.!?] [a-z]/g;
const CODE_RE = /```|`[^`\n]{2,60}`|\b[a-z_]+\([^)]{0,40}\)|=>|\bnpm\b|\bpip install\b|\bsudo\b|\.(?:js|ts|py|rs|go|cpp|json|yaml)\b/;
const HOOK_RE = /(?:^|\n)\s*(?:here'?s (?:the thing|the kicker|the truth|why|how|what happened|the catch)|the (?:result|truth|lesson|secret|kicker|catch|problem|answer|best part|twist|reality|difference|takeaway)|the (?:best|worst) part|plot twist|my take|the bottom line)\s*[?:]/gi;
const TRIADIC_NEGATION_RE = /\b(?:not|no) [\w’']+(?: [\w’']+)?[.,]\s+(?:not|no) [\w’']+(?: [\w’']+)?[.,]/i;
const TRIPLET_RE = /\b[\w’'-]+, [\w’'-]+,? and [\w’'-]+\b/g;
const HASHTAG_RE = /(?:^|\s)#[\p{L}\p{N}_]{2,}/gu;

function saturate(weights: number[]): number {
  let keep = 1;
  for (const w of weights) keep *= 1 - Math.max(0, Math.min(1, w));
  return 1 - keep;
}

function countMatches(re: RegExp, s: string): number {
  re.lastIndex = 0;
  let n = 0;
  while (re.exec(s)) n++;
  re.lastIndex = 0;
  return n;
}

function sentencesOf(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => /\p{L}/u.test(s));
}

function wordsOf(s: string): string[] {
  return s.match(WORD_RE) ?? [];
}

function decisiveResult(code: ReasonCode, detail: string, ruleId?: string): HeuristicResult {
  const signal: Signal = ruleId ? { code, weight: 1, detail, ruleId } : { code, weight: 1, detail };
  return { score: 1, signals: [signal], decisive: true };
}

function hardRuleResult(item: ContentItem, ctx: Layer1Context, rules: CompiledRuleSet): HeuristicResult | null {
  const hosts = [item.domain, item.linkDomain].filter((h): h is string => !!h);
  if (ctx.blockedDomains.length && hosts.some((h) => domainMatches(h, ctx.blockedDomains))) {
    return decisiveResult('user-override', 'Blocked by you · domain');
  }
  if (ctx.blockedAuthors.length) {
    const blocked = new Set(ctx.blockedAuthors.map((a) => a.trim().toLowerCase()));
    if (authorKeys(item).some((k) => blocked.has(k))) return decisiveResult('user-override', 'Blocked by you · author');
  }
  if (ctx.rules.domains.length) {
    for (const h of hosts) {
      const entry = ctx.rules.domains.find((d) => domainMatches(h, [d]));
      if (entry) return decisiveResult('rule-domain', 'Content farm · community list', `domain:${entry}`);
    }
  }
  const plat = platformOf(item.domain);
  if (rules.authors.size && plat) {
    const listed = authorKeys(item).map((k) => (k.startsWith(plat + ':') ? k : `${plat}:${k}`)).find((k) => rules.authors.has(k));
    if (listed) return decisiveResult('rule-author', 'Listed slop account · community list', `author:${listed}`);
  }
  const published = item.kind === 'article' || item.kind === 'search-result';
  const leaked = published ? provenanceMatch((item.rawText || item.text || '').slice(0, MAX_TEXT)) : null;
  if (leaked) return decisiveResult('provenance', `Chatbot output · ${leaked.slice(0, 40)}`);
  const aiLabel = item.labels?.find((l) => isAiLabel(l) || l === 'AI-generated (Content Credentials)');
  if (aiLabel) return decisiveResult('ai-label', `Made with AI label · ${aiLabel.slice(0, 40)}`);
  return null;
}

function cadenceSignals(text: string, lines: string[], nWords: number): Signal[] {
  const out: Signal[] = [];
  if (lines.length >= 6 && text.length >= 200) {
    const shortLines = lines.filter((l) => wordsOf(l).length <= 16 && sentencesOf(l).length <= 1).length;
    if (shortLines / lines.length >= 0.75) {
      out.push({ code: 'template-cadence', weight: 0.12 + 0.1 * Math.min(1, (lines.length - 6) / 10), detail: `Template cadence · broetry ${lines.length} lines` });
    }
  }
  const emojiBullets = lines.filter((l) => LINE_EMOJI_BULLET.test(l)).length;
  if (emojiBullets >= 3) {
    out.push({ code: 'template-cadence', weight: Math.min(0.3, 0.12 + 0.03 * (emojiBullets - 3)), detail: `Template cadence · ${emojiBullets} emoji bullets` });
  }
  const nEmoji = countMatches(EMOJI_RE, text);
  if (nEmoji >= 5 && nWords > 0 && nEmoji / nWords > 0.06) {
    out.push({ code: 'template-cadence', weight: 0.08, detail: 'Template cadence · emoji density' });
  }
  const dashes = countMatches(/—/g, text);
  if (dashes >= 3 && nWords > 0 && (dashes / nWords) * 100 >= 1.2) {
    out.push({ code: 'template-cadence', weight: 0.08, detail: 'Template cadence · em-dash density' });
  }
  const hooks = countMatches(HOOK_RE, text);
  if (hooks) out.push({ code: 'template-cadence', weight: Math.min(0.3, 0.14 * hooks), detail: `Template cadence · ${hooks} colon hook(s)` });
  if (TRIADIC_NEGATION_RE.test(text)) out.push({ code: 'template-cadence', weight: 0.14, detail: 'Template cadence · triadic negation' });
  const triplets = countMatches(TRIPLET_RE, text);
  if (triplets >= 3) out.push({ code: 'template-cadence', weight: Math.min(0.15, 0.05 * triplets), detail: `Template cadence · rule of three x${triplets}` });
  const sentences = sentencesOf(text);
  if (sentences.length >= 6 && nWords >= 60) {
    const lens = sentences.map((s) => wordsOf(s).length);
    const mean = lens.reduce((a, b) => a + b, 0) / lens.length;
    const sd = Math.sqrt(lens.reduce((a, b) => a + (b - mean) ** 2, 0) / lens.length);
    const cv = sd / (mean || 1);
    if (cv < 0.3 && mean >= 12) out.push({ code: 'template-cadence', weight: 0.12, detail: `Template cadence · uniform sentences cv=${cv.toFixed(2)}` });
  }
  const anaphora = anaphoraCount(sentences);
  if (anaphora >= 3) out.push({ code: 'template-cadence', weight: Math.min(0.25, 0.08 * anaphora), detail: `Template cadence · anaphora x${anaphora}` });
  if (STACCATO_RE.test(text)) out.push({ code: 'template-cadence', weight: 0.1, detail: 'Template cadence · staccato emphasis' });
  return out;
}

const STACCATO_RE = /(?:^|\s)[A-Z][a-z]+\. [A-Z][a-z]+\. [A-Z][a-z]+\.(?:\s|$)/;

function anaphoraCount(sentences: string[]): number {
  const openers = new Map<string, number>();
  for (const sentence of sentences) {
    const head = wordsOf(sentence).slice(0, 2).join(' ').toLowerCase();
    if (head.split(' ').length === 2) openers.set(head, (openers.get(head) ?? 0) + 1);
  }
  return Math.max(0, ...openers.values());
}

const STRUCTURAL_DETAIL_RE = /broetry|emoji bullets|colon hook|hashtags|anaphora|triadic negation|staccato/;

function densitySignals(words: string[]): Signal[] {
  const out: Signal[] = [];
  const n = words.length;
  if (n >= 3 && n <= 40) {
    const fluff = words.filter((w) => FLUFF_WORDS.has(w.toLowerCase())).length / n;
    if (fluff >= 0.75) out.push({ code: 'low-density', weight: 0.3, detail: 'Low information · generic praise' });
  }
  if (n >= 80) {
    const sample = words.slice(0, 200).map((w) => w.toLowerCase());
    const ttr = new Set(sample).size / sample.length;
    if (ttr < 0.38) out.push({ code: 'low-density', weight: 0.1, detail: `Low information · repetitive (ttr ${ttr.toFixed(2)})` });
  }
  return out;
}

function titleSignals(item: ContentItem, title: string): Signal[] {
  if (!title || !(item.kind === 'video' || item.kind === 'article' || item.kind === 'search-result')) return [];
  const out: Signal[] = [];
  const titleWords = title.match(/[A-Za-z][A-Za-z']+/g) ?? [];
  const caps = titleWords.filter((w) => w.length >= 4 && w === w.toUpperCase()).length;
  if (caps >= 2) out.push({ code: 'ai-voiceover', weight: caps >= 4 ? 0.2 : 0.12, detail: `Clickbait title · format: ${caps} all-caps words` });
  if (/[!?]{2,}|!\s*$/.test(title)) out.push({ code: 'ai-voiceover', weight: 0.06, detail: 'Clickbait title · format: punctuation' });
  if (countMatches(EMOJI_RE, title) >= 2) out.push({ code: 'ai-voiceover', weight: 0.08, detail: 'Clickbait title · format: emoji' });
  return out;
}

function familyOf(s: Signal): string {
  if (s.detail?.includes(VOCAB_PREFIX)) return 'vocab';
  if (s.detail?.includes('hashtags')) return 'hashtags';
  if (s.code === 'ai-label') return 'label';
  if (s.detail?.startsWith('Generic reply') || s.detail?.startsWith('Generic review')) return 'reply';
  if (s.detail?.includes('· format:')) return 'title';
  return CODE_FAMILY[s.code] ?? 'extra';
}

function combine(signals: Signal[], corroborationBoost = true): number {
  const families = new Map<string, number[]>();
  for (const s of signals) {
    if (s.weight <= 0) continue;
    const key = familyOf(s);
    const list = families.get(key);
    if (list) list.push(s.weight);
    else families.set(key, [s.weight]);
  }
  const familyScores = [...families].map(([k, ws]) => Math.min(FAMILY_CAP[k] ?? 0.5, saturate(ws)));
  const raw = saturate(familyScores);
  const single = familyScores.filter((x) => x >= CORROBORATION_MIN).length <= 1;
  if (!corroborationBoost) return single ? Math.min(raw, SINGLE_FAMILY_CEILING) : raw;
  const phrases = signals.filter((x) => x.weight >= 0.1 && /· [a-z0-9-]+$/.test(x.detail ?? '') && !x.detail?.includes(VOCAB_PREFIX)).length;
  const independent = familyScores.filter((x) => x >= CORROBORATION_MIN).length + (phrases >= 3 ? 1 : 0) + (phrases >= 5 ? 1 : 0);
  const exponent = CORROBORATION_EXPONENT[Math.min(independent, CORROBORATION_EXPONENT.length - 1)];
  const boosted = 1 - (1 - raw) ** exponent;
  return single ? Math.min(boosted, SINGLE_FAMILY_CEILING) : boosted;
}

const SINGLE_FAMILY_CEILING = 0.69;
const PASTE_ALONE_CEILING = 0.5;
export const VIDEO_ALONE_CEILING = 0.54;

const CORROBORATION_MIN = 0.1;
const CORROBORATION_EXPONENT = [1, 1, 1.8, 2.6];

function humanRegisterMarkers(text: string, nWords: number): number {
  const trimmed = text.trim();
  const unterminatedLowercase = nWords > 8 && /^[a-z]/.test(trimmed) && !/[.!?)]$/.test(trimmed) ? 1 : 0;
  return countMatches(INFORMAL_RE, text) + countMatches(DROPPED_APOSTROPHE_RE, text) +
    countMatches(LOWERCASE_SENTENCE_START_RE, text) + (CODE_RE.test(text) ? 2 : 0) + unterminatedLowercase;
}

function finish(signals: Signal[], score: number): HeuristicResult {
  signals.sort((a, b) => b.weight - a.weight);
  return { score: Math.round(Math.min(1, Math.max(0, score)) * 1000) / 1000, signals, decisive: false };
}

const PASTE_SOCIAL_KINDS = new Set<ContentItem['kind']>(['post', 'comment']);
const TEMPLATE_SHARING_RE = /\b(?:templates?|swipe file|fill in the|fill-in|copy (?:and|&) paste|steal (?:this|my|these)|scripts?|placeholders?|mail merge|merge tags?|samples?|examples?|cover letters?|how to write|format(?:ting)?)\b/i;
const PASTE_DECISIVE_MIN = 0.2;
const PARODY_DAMPING = 0.3;
const PARODY_PLATFORMS = new Set(['reddit']);
const JOKE_MARKER_RE = /\b(?:lol|lmao|lmfao|rofl|jk|haha+|kidding|joke|joking)\b|(?:^|\s)\/s\b|[😂🤣😅🙃😭]|\([^()\n]{3,80}\)\s*$/iu;
const PASTE_CORROBORATION_MIN = 0.3;
const META_AI_RE = /\b(?:ai|a\.i\.|chatgpt|gpt|llms?|chatbots?|machines?|bots?|language models?)\b/i;
const META_CUE_RE = /\b(?:students?|graders?|class(?:room)?|teach(?:er|ing)?|essays?|examples?|phrases?(?: like)?|watch out for|red flags?|tells?|giveaways?|clich[eé]s?|detectors?|spot(?:ted|ting)?|wrote|writes|written by|sounds? like|reads? like|sentences|workshop)\b/gi;
const META_DAMPING = 0.25;
const QUOTED_SPAN_RE = /(^|[\s(\[:—–-])["“][^"”\n]{12,300}["”](?=$|[\s.,;:!?)\]—–-])/gm;
const TEMPLATE_MIN_LINES = 4;
const TEMPLATE_MIN_STRUCTURAL = 2;
const CLUSTER_MIN_COUNT = 3;
const CLUSTER_MIN_AUTHORS = 2;
const CLUSTER_MAX_DISTANCE = 3;
const CONTEXT_CORROBORATION_EXPONENT = 1.8;

interface Forensics {
  decisive: HeuristicResult | null;
  context: Signal[];
  reply: Signal[];
  pasteLead: PasteFinding | null;
  allowPasteDecisive: boolean;
}

export function isMetaAiDiscussion(text: string): boolean {
  if (!META_AI_RE.test(text)) return false;
  const cues = new Set<string>();
  META_CUE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = META_CUE_RE.exec(text)) && cues.size < 2) cues.add(m[0].toLowerCase());
  META_CUE_RE.lastIndex = 0;
  return cues.size >= 2;
}

function pasteFindings(item: ContentItem, text: string, rules: CompiledRuleSet, judgeability: Judgeability): PasteFinding[] {
  const out: PasteFinding[] = [];
  const codeLike = judgeability.reason === 'code' || CODE_RE.test(text);
  const sharingTemplate = TEMPLATE_SHARING_RE.test(text);
  const social = PASTE_SOCIAL_KINDS.has(item.kind);
  for (const p of rules.paste) {
    const m = p.re.exec(text);
    if (!m) continue;
    const kind = p.id.split('-')[1] || 'pattern';
    if (kind === 'placeholder' && (codeLike || sharingTemplate)) continue;
    if (kind === 'title' && !PASTE_SOCIAL_KINDS.has(item.kind)) continue;
    if (quotedOrDiscussed(text, m.index)) continue;
    out.push({ kind, weight: p.weight, unambiguous: social && kind === 'placeholder' && p.weight >= 0.45, detail: `${p.id}` });
  }
  if (!codeLike) {
    const md = markdownFinding(text, platformOf(item.domain));
    if (md) out.push({ ...md, unambiguous: social && md.unambiguous });
  }
  out.push(...weakPasteFindings(text));
  return out;
}

function pasteResult(findings: PasteFinding[], allowDecisive: boolean): { decisive: HeuristicResult | null; signals: Signal[]; lead: PasteFinding | null; kinds: PasteFinding[] } {
  const byKind = new Map<string, PasteFinding>();
  for (const f of findings) {
    const prev = byKind.get(f.kind);
    if (!prev || f.weight > prev.weight || (f.unambiguous && !prev.unambiguous)) byKind.set(f.kind, f);
  }
  const kinds = [...byKind.values()];
  const signals: Signal[] = kinds.map((f) => ({
    code: 'paste-artifact',
    weight: allowDecisive ? f.weight : Math.round(f.weight * PARODY_DAMPING * 1000) / 1000,
    detail: `Pasted chatbot output · ${f.kind} (${f.detail})`,
    ruleId: `paste:${f.kind}`,
  }));
  const strong = kinds.filter((f) => f.weight >= PASTE_DECISIVE_MIN);
  const unambiguous = kinds.find((f) => f.unambiguous);
  const lead = unambiguous ?? [...strong].sort((a, b) => b.weight - a.weight)[0] ?? null;
  return { decisive: null, signals, lead, kinds };
}

function sessionAuthorKey(item: ContentItem): string | undefined {
  const id = (item.authorId || item.author || '').trim().toLowerCase();
  if (!id) return undefined;
  const plat = platformOf(item.domain) || item.domain.toLowerCase();
  return id.startsWith(plat + ':') ? id : `${plat}:${id}`;
}

function templateSignals(item: ContentItem, text: string, ctx: Layer1Context, rules: CompiledRuleSet): Signal[] {
  if (!ctx.session && !rules.templates.length) return [];
  if (!text.includes('\n')) return [];
  const skeleton = skeletonOf(text);
  if (skeletonLines(skeleton) < TEMPLATE_MIN_LINES || structuralTokens(skeleton) < TEMPLATE_MIN_STRUCTURAL) return [];
  const h = simhash64([...skeleton]);
  const out: Signal[] = [];
  for (const t of rules.templates) {
    if (hamming(h, t.hash) <= t.maxDistance) {
      out.push({ code: 'rule-template', weight: 0.3, detail: `Known slop template · ${t.label} (${t.id})`, ruleId: `template:${t.id}` });
      break;
    }
  }
  if (ctx.session) {
    const author = sessionAuthorKey(item);
    const near = ctx.session.near(h, CLUSTER_MAX_DISTANCE, author);
    ctx.session.observe(h, author);
    if (near.count >= CLUSTER_MIN_COUNT && near.distinctAuthors >= CLUSTER_MIN_AUTHORS) {
      out.push({
        code: 'template-cluster',
        weight: Math.min(0.35, 0.25 + 0.02 * (near.count - CLUSTER_MIN_COUNT)),
        detail: `Copy-paste template · ${near.count} similar posts, ${near.distinctAuthors} authors`,
        ruleId: 'template:session',
      });
    }
  }
  return out;
}

function forensicSignals(item: ContentItem, text: string, ctx: Layer1Context, rules: CompiledRuleSet, judgeability: Judgeability, meta: boolean): Forensics {
  const crowd = crowdCallouts(item.replyTexts);
  const allowPasteDecisive = !meta && !PARODY_PLATFORMS.has(platformOf(item.domain)) && !JOKE_MARKER_RE.test(text);
  if (crowd >= CROWD_DECISIVE) {
    return { decisive: decisiveResult('crowd-callout', `Called out as AI · ${crowd} replies`, 'crowd'), context: [], reply: [], pasteLead: null, allowPasteDecisive };
  }
  const context: Signal[] = [];
  let pasteLead: PasteFinding | null = null;
  if (text.trim()) {
    const paste = pasteResult(pasteFindings(item, text, rules, judgeability), allowPasteDecisive);
    context.push(...paste.signals);
    if (paste.lead && paste.lead.weight >= PASTE_DECISIVE_MIN) pasteLead = paste.lead;
  }
  const cs = crowdSignal(crowd);
  if (cs) context.push(cs);
  if (text.trim()) context.push(...templateSignals(item, text, ctx, rules));
  const grounding = groundingSignal(item);
  return { decisive: null, context, reply: grounding ? [grounding] : [], pasteLead, allowPasteDecisive };
}

function hasPastePartner(others: Signal[]): boolean {
  return others.some((s) => s.weight >= PASTE_CORROBORATION_MIN && s.code !== 'paste-artifact' && s.code !== 'clean' && familyOf(s) !== 'template');
}

function dampMeta(list: Signal[]): Signal[] {
  return list.map((s) => (s.ruleId?.startsWith('pattern:') ? { ...s, weight: Math.round(s.weight * META_DAMPING * 1000) / 1000 } : s));
}

function lookupAuthorPrior(item: ContentItem, ctx: Layer1Context): number {
  if (!ctx.authors) return 0;
  const plat = platformOf(item.domain) || item.domain.toLowerCase();
  for (const v of [item.authorId, item.author]) {
    const id = v?.trim();
    if (!id) continue;
    for (const key of [`${plat}:${id}`, `${plat}:${id.toLowerCase()}`, id, id.toLowerCase()]) {
      const stats = ctx.authors[key];
      if (stats) return authorPrior(stats, ctx.now ?? Date.now());
    }
  }
  return 0;
}

function withContext(textScore: number, context: Signal[], boost: boolean, others: Signal[] = []): number {
  const nonPaste = context.filter((s) => s.code !== 'paste-artifact');
  if (nonPaste.length === context.length || hasPastePartner([...others, ...nonPaste])) return mergeContext(textScore, context, boost);
  const without = mergeContext(textScore, nonPaste, boost);
  return Math.max(without, Math.min(mergeContext(textScore, context, boost), PASTE_ALONE_CEILING));
}

function mergeContext(textScore: number, context: Signal[], boost: boolean): number {
  const contextScore = combine(context, false);
  if (contextScore <= 0) return textScore;
  const merged = saturate([textScore, contextScore]);
  const independent = combine(context.filter((s) => familyOf(s) !== 'template'), false);
  if (boost && textScore >= CORROBORATION_MIN && independent >= CORROBORATION_MIN) return 1 - (1 - merged) ** CONTEXT_CORROBORATION_EXPONENT;
  return merged;
}

function onlyVoiceover(signals: Signal[]): boolean {
  const evidence = signals.filter((s) => s.weight > 0 && s.code !== 'clean' && s.code !== 'author-history');
  return evidence.length > 0 && evidence.every((s) => s.code === 'ai-voiceover');
}

function scoreCeiling(signals: Signal[]): number {
  const evidence = signals.filter((s) => s.weight > 0 && s.code !== 'clean' && s.code !== 'author-history');
  let ceiling = 1;
  const families = new Map<string, number[]>();
  for (const s of evidence) {
    const key = familyOf(s);
    const list = families.get(key);
    if (list) list.push(s.weight);
    else families.set(key, [s.weight]);
  }
  const strongFamilies = [...families].filter(([k, ws]) => Math.min(FAMILY_CAP[k] ?? 0.5, saturate(ws)) >= CORROBORATION_MIN).length;
  if (strongFamilies <= 1) ceiling = SINGLE_FAMILY_CEILING;
  if (evidence.some((s) => s.code === 'paste-artifact') && !hasPastePartner(evidence)) ceiling = Math.min(ceiling, PASTE_ALONE_CEILING);
  if (onlyVoiceover(evidence)) ceiling = Math.min(ceiling, VIDEO_ALONE_CEILING);
  return ceiling;
}

function finalize(signals: Signal[], score: number, item: ContentItem, ctx: Layer1Context): HeuristicResult {
  if (onlyVoiceover(signals)) score = Math.min(score, VIDEO_ALONE_CEILING);
  const prior = lookupAuthorPrior(item, ctx);
  if (prior !== 0 && score > 0) {
    const adjusted = Math.min(applyAuthorPrior(score, prior), Math.max(score, scoreCeiling(signals)));
    signals.push({
      code: 'author-history',
      weight: Math.round((adjusted - score) * 1000) / 1000,
      detail: `Repeat slop account · prior ${prior >= 0 ? '+' : ''}${prior.toFixed(2)}`,
      ruleId: 'author-history',
    });
    score = adjusted;
  }
  return finish(signals, score);
}

export function scoreItem(item: ContentItem, ctx: Layer1Context): HeuristicResult {
  const rules = compiled(ctx.rules);
  const hard = hardRuleResult(item, ctx, rules);
  if (hard) return hard;

  const extra = (ctx.extraSignals ?? []).filter((x) => x.weight > 0);
  const signals: Signal[] = [];
  if (item.labels?.includes(CONTENT_CREDENTIALS)) {
    signals.push({ code: 'ai-label', weight: 0.05, detail: 'Content Credentials · provenance present' });
  }

  const title = (item.title ?? '').slice(0, 300);
  const text = (item.rawText || item.text || '').slice(0, MAX_TEXT);
  const body = title && !text.startsWith(title) ? `${title}\n${text}` : text || title;
  const judgeability = assessJudgeability(item);
  const meta = isMetaAiDiscussion(body);
  const forensic = forensicSignals(item, text, ctx, rules, judgeability, meta);
  if (forensic.decisive) return forensic.decisive;
  const context = forensic.context;

  if (!body.trim()) return finalize([...signals, ...extra, ...context], withContext(combine(extra), context, false), item, ctx);

  let patternSignals: Signal[] = [];
  const unquoted = body.includes('"') || body.includes('“') ? body.replace(QUOTED_SPAN_RE, '$1 ') : body;
  for (const p of rules.patterns) {
    if (!patternFits(p, item.kind)) continue;
    if (p.re.test(unquoted)) patternSignals.push({ code: p.code, weight: p.weight, detail: `${p.label} · ${p.id}`, ruleId: `pattern:${p.id}` });
  }
  if (meta) patternSignals = dampMeta(patternSignals);

  if (!judgeability.judgeable) {
    const strong = patternSignals.filter((p) => p.weight >= STRONG_PATTERN_WEIGHT);
    const kept = [...signals, ...strong, ...extra, ...forensic.reply];
    if (judgeability.reason === 'short') {
      const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
      const structural = cadenceSignals(text, lines, wordsOf(text).length).filter((x) => STRUCTURAL_DETAIL_RE.test(x.detail ?? ''));
      const tags = countMatches(HASHTAG_RE, body);
      if (tags >= 4) structural.push({ code: 'engagement-bait', weight: Math.min(0.3, 0.1 + 0.04 * (tags - 4)), detail: `Engagement bait · ${tags} hashtags` });
      kept.push(...structural);
    }
    let score = combine(kept, false);
    if (item.kind !== 'video' && body.trim().length < 40) score *= 0.6;
    score = withContext(score, context, false, kept);
    kept.push(...context);
    if (meta) kept.push({ code: 'clean', weight: 0, detail: 'Discusses AI writing · patterns damped' });
    kept.push({ code: 'clean', weight: 0, detail: `Abstained · ${judgeability.reason}` });
    return finalize(kept, score, item, ctx);
  }

  const words = wordsOf(text);
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const soft: Signal[] = [...patternSignals.filter((p) => !p.detail?.includes(VOCAB_PREFIX))];
  soft.push(...cadenceSignals(text, lines, words.length));
  const tags = countMatches(HASHTAG_RE, body);
  if (tags >= 4) soft.push({ code: 'engagement-bait', weight: Math.min(0.3, 0.1 + 0.04 * (tags - 4)), detail: `Engagement bait · ${tags} hashtags` });
  soft.push(...densitySignals(words));
  soft.push(...titleSignals(item, title));
  soft.push(...forensic.reply);

  const vocab = patternSignals.filter((p) => p.detail?.includes(VOCAB_PREFIX));
  const openerPhrases = soft.filter((x) => familyOf(x) === 'opener').length;
  const corroborated = extra.length > 0 || openerPhrases >= 2 || soft.some((x) => familyOf(x) !== 'opener');
  if (vocab.length >= 2 || (vocab.length === 1 && corroborated)) soft.push(...vocab);

  signals.push(...soft, ...extra);
  if (meta) signals.push({ code: 'clean', weight: 0, detail: 'Discusses AI writing · patterns damped' });
  let score = combine(signals);

  const markers = humanRegisterMarkers(text, words.length);
  if (score > 0 && markers >= 1) {
    const factor = markers >= 3 ? 0.6 : markers === 2 ? 0.72 : 0.85;
    signals.push({ code: 'clean', weight: -(1 - factor), detail: `Human register · ${markers} informal marker(s)` });
    score *= factor;
  }

  const length = body.trim().length;
  if (item.kind !== 'video') {
    if (length < 40) score *= 0.6;
    else if (length < 80) score *= 0.85;
  }

  score = withContext(score, context, true, signals);
  signals.push(...context);
  return finalize(signals, score, item, ctx);
}

export function toVerdict(r: HeuristicResult, slopThreshold: number = SENSITIVITY_THRESHOLD.balanced.slop): Verdict {
  const isSlop = r.decisive || r.score >= slopThreshold;
  const top = r.signals.find((s) => s.weight > 0);
  if (!isSlop || !top) {
    return { isSlop: false, confidence: Math.round((1 - r.score) * 100) / 100, reasonCode: 'clean', shortLabel: CODE_LABEL.clean, layer: 1 };
  }
  const fromDetail = top.detail?.split(' · ')[0];
  const shortLabel = (fromDetail && fromDetail.length <= 32 ? fromDetail : CODE_LABEL[top.code]).slice(0, 32);
  return {
    isSlop: true,
    confidence: r.decisive ? 0.99 : Math.round(r.score * 100) / 100,
    reasonCode: top.code,
    shortLabel,
    layer: 1,
  };
}
