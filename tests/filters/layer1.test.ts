import { scoreItem, toVerdict } from '../../src/filters/layer1';
import { assessJudgeability } from '../../src/filters/abstain';
import { loadBundledRules } from '../../src/filters/rules';
import { SENSITIVITY_THRESHOLD, type CompiledRules, type ContentItem } from '../../src/shared/types';

const rules = loadBundledRules();
const ctx = { rules, blockedDomains: [] as string[], blockedAuthors: [] as string[] };
const item = (p: Partial<ContentItem>): ContentItem => ({ hash: 'h', kind: 'post', domain: 'www.linkedin.com', text: '', ...p });
const score = (p: Partial<ContentItem>, c = ctx) => scoreItem(item(p), c);
const BALANCED = SENSITIVITY_THRESHOLD.balanced.slop;
const STRICT_UNCERTAIN = SENSITIVITY_THRESHOLD.strict.uncertain;

describe('hard rules', () => {
  it('user-blocked domain is decisive, including subdomains and link targets', () => {
    const c = { ...ctx, blockedDomains: ['spamfarm.example'] };
    expect(score({ domain: 'news.spamfarm.example', text: 'hi' }, c).decisive).toBe(true);
    expect(score({ domain: 'www.google.com', kind: 'search-result', linkDomain: 'spamfarm.example', text: 'x' }, c).decisive).toBe(true);
    expect(score({ domain: 'notspamfarm.example', text: 'hi' }, c).decisive).toBe(false);
  });

  it('user-blocked author is decisive', () => {
    const c = { ...ctx, blockedAuthors: ['youtube:@slopfactory'] };
    const r = score({ domain: 'www.youtube.com', kind: 'video', authorId: '@SlopFactory', title: 'Lovely video' }, c);
    expect(r.decisive).toBe(true);
    expect(toVerdict(r)).toMatchObject({ isSlop: true, reasonCode: 'user-override', shortLabel: 'Blocked by you' });
  });

  it('community domain list is decisive', () => {
    const custom: CompiledRules = { ...rules, domains: ['contentfarm.example'] };
    const r = scoreItem(item({ domain: 'www.google.com', kind: 'search-result', linkDomain: 'www.contentfarm.example', text: 'x' }), { ...ctx, rules: custom });
    expect(r.decisive).toBe(true);
    expect(toVerdict(r)).toMatchObject({ reasonCode: 'rule-domain', shortLabel: 'Content farm' });
  });

  it('community author list matches per platform', () => {
    const custom: CompiledRules = { ...rules, authors: [{ platform: 'youtube', id: 'UCabc' }] };
    const c = { ...ctx, rules: custom };
    expect(scoreItem(item({ domain: 'www.youtube.com', kind: 'video', authorId: 'UCabc', title: 't' }), c).decisive).toBe(true);
    expect(scoreItem(item({ domain: 'www.reddit.com', authorId: 'UCabc', text: 't' }), c).decisive).toBe(false);
  });

  it('platform AI label is decisive, Content Credentials alone is not', () => {
    const labelled = score({ domain: 'www.instagram.com', labels: ['AI info'], text: 'Sunset' });
    expect(labelled.decisive).toBe(true);
    expect(toVerdict(labelled).shortLabel).toBe('Made with AI label');
    const c2pa = score({ domain: 'www.instagram.com', labels: ['Content Credentials'], text: 'Sunset' });
    expect(c2pa.decisive).toBe(false);
    expect(c2pa.score).toBeLessThan(STRICT_UNCERTAIN);
  });

  it('chatbot boilerplate in published articles is decisive provenance', () => {
    const r = score({ kind: 'article', domain: 'dealsoutlet.example', text: "I'm sorry, but I can't assist with that request. However, here are some tips for writing product descriptions that convert." });
    expect(r.decisive).toBe(true);
    expect(toVerdict(r).reasonCode).toBe('provenance');
  });

  it('chatbot phrases quoted or joked about in comments are not decisive', () => {
    expect(score({ kind: 'comment', domain: 'www.reddit.com', text: "The phrase 'as an AI language model' in Amazon reviews is the funniest tell lol" }).decisive).toBe(false);
    expect(score({ kind: 'comment', domain: 'www.reddit.com', text: 'As an AI language model, I cannot explain why I bought a third mechanical keyboard this month.' }).decisive).toBe(false);
  });
});

describe('calibration', () => {
  it('a single weak phrase never comes close to a threshold', () => {
    for (const text of [
      'In conclusion, the effect disappears once you control for the 2019 coding change, which the original report omitted entirely.',
      'We delve into why tokenization hurts Yoruba more than expected, and we release the full evaluation set with the paper today.',
      'Honestly the biggest game changer for my back pain was raising my monitor about fifteen centimetres. Cheaper than any chair.',
    ]) {
      expect(score({ kind: 'comment', domain: 'www.reddit.com', text }).score).toBeLessThan(STRICT_UNCERTAIN);
    }
  });

  it('short texts score low without hard rules', () => {
    expect(score({ kind: 'comment', text: 'Great insights! Thanks for sharing 🙌' }).score).toBeLessThan(STRICT_UNCERTAIN);
    expect(score({ kind: 'comment', text: 'Thoughts?' }).score).toBeLessThan(STRICT_UNCERTAIN);
  });

  it('templated LinkedIn bait crosses Balanced', () => {
    const text = "I'm humbled to announce that I've been named one of the Top 50 Voices in Growth.\n\nHere's what I learned along the way:\n\n✅ Show up every day\n✅ Add value before asking\n✅ Be authentic\n✅ Never stop learning\n✅ Celebrate others\n\nIn today's fast-paced world, this journey wouldn't be possible without this community. 🙏\n\nAgree? 👇\n\n#leadership #marketing #growth #community #mindset";
    const r = score({ text });
    expect(r.score).toBeGreaterThanOrEqual(BALANCED);
    const v = toVerdict(r);
    expect(v.isSlop).toBe(true);
    expect(v.shortLabel.length).toBeLessThanOrEqual(32);
  });

  it('generic SEO article built from one signal family reaches Strict but is held just under Balanced', () => {
    const text = "When it comes to choosing the perfect hiking boots, there are several factors to consider. Comfort, durability, and support all play a crucial role in ensuring a positive experience on the trail. Additionally, it's important to note that every hiker's needs are unique. In today's fast-paced world, by following these tips, you'll be well on your way to finding the ideal pair. Happy hiking!";
    const r = score({ kind: 'article', domain: 'trailgear.example', text });
    expect(r.score).toBeGreaterThanOrEqual(SENSITIVITY_THRESHOLD.strict.slop);
    expect(r.score).toBeLessThan(BALANCED);
  });

  it('faceless clickbait titles reach at least the strict uncertain band', () => {
    const r = score({ kind: 'video', domain: 'www.youtube.com', title: 'r/AITA - I Refused To Pay For My Sister\'s Wedding... | Reddit Stories' });
    expect(r.score).toBeGreaterThanOrEqual(STRICT_UNCERTAIN);
  });

  it('is monotonic: adding bait never lowers the score', () => {
    const basePost = 'We shipped a new onboarding flow this quarter and activation went up by eleven percent, mostly from removing two steps nobody used. The rest of the gains came from better empty states and clearer copy on the pricing page for new trial accounts.';
    const a = score({ text: basePost }).score;
    const b = score({ text: basePost + '\n\nAgree? 👇\n\n#growth #product #saas #startups #leadership' }).score;
    expect(b).toBeGreaterThanOrEqual(a);
  });
});

describe('false-positive traps stay below Balanced', () => {
  const traps: Partial<ContentItem>[] = [
    { kind: 'comment', domain: 'www.reddit.com', text: "It's important to note that the 2.0 API removed implicit retries, so if your jobs started failing after the upgrade that's probably why. Add retry=3 to the client constructor." },
    { kind: 'comment', domain: 'www.reddit.com', text: 'I am from Brazil and my english is not so good. I buy this same model of bike last year, the gears was bad after 2 months but the shop change for free. So I think it depends of the shop also.' },
    { kind: 'post', domain: 'x.com', text: "Hot take: most 'AI-generated' slop detectors are just checking for em-dashes and the word delve. I use em-dashes — always have — and I'm not a robot." },
    { kind: 'post', domain: 'x.com', text: '✅ Fixed the login bug\n✅ Migrated the DB\n✅ Wrote the postmortem\n❌ Still no idea why staging is slow\n\nFriday well spent I guess' },
    { kind: 'video', domain: 'www.youtube.com', title: 'THIS IS INSANE!! New M5 MacBook Pro Unboxing', text: '' },
    { kind: 'video', domain: 'www.youtube.com', title: "I tried the 'AI voice' features in 5 editing apps so you don't have to", text: '' },
    { kind: 'article', domain: 'academia.example', text: 'Furthermore, it is crucial to recognise that the comprehensive survey data are notably incomplete for the 1990s. We therefore leverage administrative records, which underscore a pivotal discontinuity in 1994 that earlier studies missed. The intricate coding changes are documented in the appendix together with the full replication package and the cleaned microdata.' },
    { kind: 'post', domain: 'www.linkedin.com', text: 'Our paper on low-resource speech recognition got accepted at Interspeech. We delve into why tokenization choices hurt Yoruba and Hausa more than expected, and release the eval set. Link in the comments, preprint is free.' },
    { kind: 'comment', domain: 'www.reddit.com', text: '这个更新把我的蓝牙搞坏了，重启三次才好。有人遇到同样的问题吗？在设置里关掉再打开也没用。' },
  ];
  it.each(traps.map((t, i) => [i, t] as const))('trap %i', (_i, t) => {
    const r = score(t);
    expect(r.decisive).toBe(false);
    expect(r.score).toBeLessThan(BALANCED);
  });
});

describe('abstention', () => {
  it('abstains on short, non-Latin, code-heavy and quoted text', () => {
    expect(assessJudgeability(item({ kind: 'comment', text: 'Thanks, this fixed it!' }))).toEqual({ judgeable: false, reason: 'short' });
    expect(assessJudgeability(item({ kind: 'post', text: 'A short post that is well under three hundred characters.' })).reason).toBe('short');
    expect(assessJudgeability(item({ kind: 'comment', text: 'Это обновление сломало мне блютус, пришлось перезагружать телефон три раза подряд.' })).reason).toBe('non-latin');
    expect(assessJudgeability(item({ kind: 'comment', text: 'Try this:\n```\nconst x = await fetch(url, { cache: "no-store" });\nif (!x.ok) throw new Error(x.statusText);\n```' })).reason).toBe('code');
    expect(assessJudgeability(item({ kind: 'comment', text: '> In today\'s fast-paced world, leadership matters\n> more than ever\nlol' })).reason).toBe('quote');
    expect(assessJudgeability(item({ kind: 'video', title: 'Some title' })).judgeable).toBe(true);
  });

  it('zeroes soft signals when abstaining but keeps strong bait', () => {
    const vocabOnly = score({ kind: 'comment', text: 'A pivotal, intricate tapestry.' });
    expect(vocabOnly.score).toBe(0);
    const bait = score({ kind: 'post', text: "Comment 'GUIDE' and I'll DM you my free 30-page playbook." });
    expect(bait.score).toBeGreaterThan(0.2);
    expect(bait.signals.some((s) => s.detail?.startsWith('Abstained'))).toBe(true);
  });

  it('uses rawText for structure when provided', () => {
    const flat = 'Stop chasing motivation. Build systems instead. Motivation fades. Systems scale. Motivation is a feeling. Systems are a strategy. The best leaders know this. Read that again. Follow me for more insights on leadership and growth every single week.';
    const raw = flat.replace(/\. /g, '.\n\n');
    expect(score({ text: flat, rawText: raw }).score).toBeGreaterThan(score({ text: flat }).score);
  });
});

describe('extraSignals and verdicts', () => {
  it('merges extra signals into the combination', () => {
    const text = 'A perfectly ordinary update about our team offsite in Porto. We hiked, ate too much bacalhau, and argued about tabs versus spaces for two hours. Next year we are going somewhere with fewer hills and more coffee shops, and with a smaller budget too.';
    const without = score({ text }).score;
    const withExtra = scoreItem(item({ text }), { ...ctx, extraSignals: [{ code: 'template-cluster', weight: 0.5, detail: 'Copy-paste template · 12 near-duplicates' }] });
    expect(withExtra.score).toBeGreaterThan(without);
    expect(withExtra.signals.some((s) => s.code === 'template-cluster')).toBe(true);
  });

  it('toVerdict respects the threshold argument and labels clean results', () => {
    const r = { score: 0.6, decisive: false, signals: [{ code: 'engagement-bait' as const, weight: 0.4, detail: 'Engagement bait · agree-q' }] };
    expect(toVerdict(r).isSlop).toBe(false);
    expect(toVerdict(r).reasonCode).toBe('clean');
    expect(toVerdict(r, SENSITIVITY_THRESHOLD.strict.slop)).toMatchObject({ isSlop: true, reasonCode: 'engagement-bait', shortLabel: 'Engagement bait', layer: 1, confidence: 0.6 });
  });
});

describe('performance', () => {
  it('scores a 5,000-char item in under 2 ms on average', () => {
    const text = ("In today's fast-paced world, let's dive in. " + 'Plain sentence about bicycles and bread. '.repeat(3) + '\n').repeat(60).slice(0, 5000);
    const it = item({ kind: 'article', text });
    scoreItem(it, ctx);
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) scoreItem(it, ctx);
    expect((performance.now() - t0) / 100).toBeLessThan(2);
  });
});

describe('short structured human posts', () => {
  it('emoji bullets + hashtags + Thoughts? on a short post stay below Strict slop', () => {
    const text = 'Quarter wrap-up from our small team:\n✅ Shipped offline mode\n✅ Cut cold start to 1.2s\n✅ Hired our first designer\n\nThoughts?\n\n#mobile #android #startups #engineering';
    const r = score({ text });
    expect(r.score).toBeLessThan(SENSITIVITY_THRESHOLD.strict.slop);
  });

  it('a single phrase does not corroborate its own vocabulary word', () => {
    const text = "Every time someone writes 'let's delve into' at work now I assume they pasted from ChatGPT, which is unfair to the two people I know who always talked like that.";
    const r = score({ kind: 'comment', domain: 'www.reddit.com', text });
    expect(r.signals.some((s) => s.detail?.includes('vocab-delve'))).toBe(false);
  });
});

describe('robot-voice clues alone', () => {
  it('can never hide a video by themselves, only ask the AI', () => {
    const r = score({ kind: 'video', domain: 'www.youtube.com', title: '3 Hours of AITA Reddit Stories to Fall Asleep To | AI Narrated' });
    expect(r.score).toBeLessThan(SENSITIVITY_THRESHOLD.strict.slop);
    expect(r.score).toBeGreaterThanOrEqual(SENSITIVITY_THRESHOLD.balanced.uncertain);
  });
});

describe('reaction bait and scams', () => {
  it('sends reaction bait and scam giveaways to the AI without hiding them on rules alone', () => {
    const amen = score({ kind: 'post', domain: 'x.com', text: 'Grandma turned 101 today and this is her first cake in years. Type Amen if you think she deserves a smile.' });
    expect(amen.signals.some((s) => s.ruleId === 'pattern:amen-bait')).toBe(true);
    const scam = score({ kind: 'video', domain: 'www.youtube.com', title: 'LIVE: send 0.5 BTC and receive 1 BTC back, limited event' });
    expect(scam.signals.some((s) => s.ruleId === 'pattern:crypto-giveaway')).toBe(true);
    for (const r of [amen, scam]) {
      expect(r.decisive).toBe(false);
      expect(r.score).toBeLessThan(SENSITIVITY_THRESHOLD.balanced.slop);
    }
  });

  it('leaves people who merely mention these words alone', () => {
    const r = score({ kind: 'comment', domain: 'www.reddit.com', text: 'My aunt keeps commenting amen on those fake AI birthday cake posts and I do not know how to explain it to her gently.' });
    expect(r.signals.some((s) => s.ruleId === 'pattern:amen-bait')).toBe(false);
  });
});

describe('video-only patterns', () => {
  const title = 'AITAH for being upset about what happened a few nights ago?';
  const text = 'Just some background info first: my husband and I have been together for 8 years. He has always been the type of person that loves to work and prioritizes it over everything.';

  it('does not treat a real AITAH post on Reddit as an AI voiceover', () => {
    const r = score({ kind: 'post', domain: 'www.reddit.com', title, text });
    expect(r.signals.some((s) => s.code === 'ai-voiceover')).toBe(false);
    expect(r.score).toBeLessThan(SENSITIVITY_THRESHOLD.strict.uncertain);
  });

  it('still flags reddit story compilations on YouTube', () => {
    const r = score({ kind: 'video', domain: 'www.youtube.com', title: '3 Hours of AITAH Reddit Stories to Fall Asleep To' });
    expect(r.signals.some((s) => s.code === 'ai-voiceover')).toBe(true);
  });
});
