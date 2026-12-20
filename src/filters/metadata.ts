
export const CONTENT_CREDENTIALS = 'Content Credentials';

const MAX_BADGE_LEN = 48;

const AI_LABEL_RE = new RegExp(
  '^(?:' +
    [
      'made with ai',
      'ai info',
      'ai[- ]?generated(?: (?:content|image|video|media|audio))?',
      'generated (?:with|by|using) (?:an )?ai(?: tool)?',
      'created (?:with|by|using) (?:an )?ai(?: tool)?',
      'altered or synthetic content',
      'synthetic content',
      'ai[- ]?modified',
      'ai[- ]?edited',
      'edited with ai',
      'creator labell?ed as ai[- ]?generated',
      'labell?ed as ai[- ]?generated',
      'contains ai[- ]?generated (?:media|content)',
      'includes ai[- ]?generated (?:media|content)',
      'digitally (?:altered|generated)(?: content)?',
      'ai[- ]?assisted(?: content)?',
      'imagined with ai',
      'ai[- ]?created(?: content)?',
      'made with (?:meta|google|microsoft) ai',
      'trained ?algorithmic ?media',
      'composite (?:with|of) trained ?algorithmic ?media',
    ].join('|') +
    ')$',
  'i',
);

const C2PA_RE = /\b(?:c2pa|content ?credentials|contentcredentials|cai-manifest|jumbf)\b/i;
const C2PA_AI_RE = /trainedalgorithmicmedia|compositewithtrainedalgorithmicmedia|algorithmicmedia|generated (?:with|by) (?:an )?ai/i;

function squash(s: string): string {
  return s
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/[\s\u00a0]+/g, ' ')
    .replace(/^[\s·•|:()\[\]-]+|[\s·•|:()\[\].!-]+$/g, '')
    .trim();
}

export function isAiLabel(s: string): boolean {
  if (!s) return false;
  const t = squash(s);
  if (!t || t.length > MAX_BADGE_LEN) return false;
  return AI_LABEL_RE.test(t);
}

function canonical(s: string): string {
  const t = squash(s);
  return t.length <= MAX_BADGE_LEN ? t : t.slice(0, MAX_BADGE_LEN);
}

const ATTRS = ['aria-label', 'title', 'alt', 'data-tooltip', 'data-label', 'data-testid'];
const MAX_SCAN = 600;

export function detectAiLabels(el: Element): string[] {
  const out = new Set<string>();
  const els: Element[] = [el];
  const all = el.querySelectorAll('*');
  for (let i = 0; i < all.length && els.length < MAX_SCAN; i++) els.push(all[i]);

  let c2pa = false;
  let c2paAi = false;
  for (const e of els) {
    for (const a of ATTRS) {
      const v = e.getAttribute(a);
      if (!v) continue;
      if (isAiLabel(v)) out.add(canonical(v));
      else if (C2PA_RE.test(v)) {
        c2pa = true;
        if (C2PA_AI_RE.test(v)) c2paAi = true;
      }
    }
    for (const attr of Array.from(e.attributes)) {
      const n = attr.name;
      if (n.startsWith('data-c2pa') || n === 'data-content-credentials' || n === 'data-cai') {
        c2pa = true;
        if (C2PA_AI_RE.test(attr.value)) c2paAi = true;
      }
    }
    if (e.tagName === 'IMG' || e.tagName === 'SOURCE') {
      const src = (e.getAttribute('src') || '') + ' ' + (e.getAttribute('srcset') || '');
      if (/[?&/._-]c2pa\b|content-?credentials/i.test(src)) c2pa = true;
    }
    if (e.childElementCount === 0) {
      const tx = e.textContent;
      if (tx && tx.length <= MAX_BADGE_LEN * 2) {
        if (isAiLabel(tx)) out.add(canonical(tx));
        else if (/^\s*content credentials\s*$/i.test(tx)) c2pa = true;
      }
    }
  }
  if (c2paAi) out.add('AI-generated (Content Credentials)');
  if (c2pa) out.add(CONTENT_CREDENTIALS);
  return [...out];
}

const VOICEOVER_MARKERS: [RegExp, string][] = [
  [/\bai (?:voice|narrat(?:ed|ion|or)|voiceover)\b/i, 'AI voice'],
  [/\b(?:text[- ]to[- ]speech|tts)\b/i, 'TTS'],
  [/\breddit stor(?:y|ies)\b|\br\/(?:aita|amitheasshole|prorevenge|maliciouscompliance|entitledparents|tifu|nuclearrevenge)\b/i, 'Reddit story narration'],
  [/\b(?:full|complete) (?:story|movie|series)\b.*\b(?:recap|explained|summary)\b|\b(?:movie|series|manhwa|anime) recap\b/i, 'Recap compilation'],
  [/\b\d+\s*(?:hours?|hrs?)\b.*\b(?:compilation|stories|facts|sleep|relaxing)\b|\bcompilation\b/i, 'Compilation'],
  [/\bbest of (?:r\/|reddit)\b|\bfor sleep\b.*\bstor(?:y|ies)\b|\bstor(?:y|ies)\b.*\bfor sleep\b/i, 'Sleep-story compilation'],
  [/\bwhat (?:ai|chatgpt|midjourney) thinks\b|\bai (?:imagines|predicts|reveals)\b/i, 'AI imagines'],
];

export function videoVoiceoverMarkers(s: string): string[] {
  if (!s) return [];
  const out: string[] = [];
  for (const [re, name] of VOICEOVER_MARKERS) if (re.test(s)) out.push(name);
  return out;
}
