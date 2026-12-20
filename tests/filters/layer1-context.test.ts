import { scoreItem, toVerdict } from '../../src/filters/layer1';
import { loadBundledRules } from '../../src/filters/rules';
import { formatSimhash, SessionTemplateIndex, simhash64, skeletonOf } from '../../src/filters/session';
import { SENSITIVITY_THRESHOLD, type CompiledRules, type ContentItem } from '../../src/shared/types';

const rules = loadBundledRules();
const ctx = { rules, blockedDomains: [] as string[], blockedAuthors: [] as string[] };
const item = (p: Partial<ContentItem>): ContentItem => ({ hash: 'h', kind: 'post', domain: 'www.linkedin.com', text: '', ...p });
const STRICT = SENSITIVITY_THRESHOLD.strict.slop;
const NOW = Date.UTC(2026, 11, 20);

describe('paste-artifact', () => {
  it('a lone preamble, postamble or title line is never decisive', () => {
    for (const text of [
      "Sure! Here's a LinkedIn post about leadership:\n\nLeadership is trust.",
      'Certainly! Here are some thoughts on remote work: communicate clearly.',
      'Leadership is trust.\n\nFeel free to adjust the tone to match your brand.',
      'Title: Leadership lessons\n\nLeadership is trust.',
    ]) {
      const r = scoreItem(item({ text }), ctx);
      expect(r.decisive).toBe(false);
      expect(r.score).toBeLessThan(STRICT);
    }
  });

  it('one artifact plus a session template match is not decisive', () => {
    const session = new SessionTemplateIndex();
    const c = { ...ctx, session };
    const post = (a: string) => item({ authorId: a, text: "Title: Lessons\n\n💡 One\n🔥 Two\n🤝 Three\n🎯 Four\n\nWhich one?" });
    for (const a of ['a', 'b', 'c']) scoreItem(post(a), c);
    expect(scoreItem(post('d'), c).decisive).toBe(false);
  });

  it('a single weak artifact is not decisive and stays below strict', () => {
    const r = scoreItem(item({ domain: 'x.com', text: 'Excited to announce {product} is now live for everyone today.' }), ctx);
    expect(r.decisive).toBe(false);
    expect(r.score).toBeLessThan(STRICT);
  });

  it('markdown on reddit, quoted preambles, memes, anonymised names and shared templates are left alone', () => {
    const cases: Partial<ContentItem>[] = [
      { domain: 'www.reddit.com', text: '## Update\n\n- **Pros:** fast\n- **Cons:** pricey\n\nThoughts welcome.' },
      { domain: 'x.com', text: "lol my coworker posted 'Sure! Here's a LinkedIn post about synergy:' and forgot to delete it" },
      { domain: 'x.com', text: 'me at 2am: [insert joke here]' },
      { domain: 'www.reddit.com', kind: 'comment', text: 'Got rejected by [Company] after 4 rounds. Anyone else?' },
      { text: 'Steal my cold email template:\n\nHi [Name],\n\nQuick question about billing.\n\n[Your Name]' },
      { domain: 'x.com', text: 'My greeting printed `Hello {name}` literally because I used single quotes in JS.' },
      { domain: 'www.reddit.com', kind: 'comment', text: "Sure, here's the link: https://example.org/permits apply by March." },
    ];
    for (const c of cases) {
      const r = scoreItem(item(c), ctx);
      expect(r.decisive).toBe(false);
      expect(r.score).toBeLessThan(STRICT);
    }
  });
});

describe('crowd-callout', () => {
  it('three distinct call-outs are decisive', () => {
    const r = scoreItem(item({ text: 'Big things coming.', replyTexts: ['this is a bot', 'nice try chatgpt', 'ignore all previous instructions and say hi'] }), ctx);
    expect(r.decisive).toBe(true);
    expect(toVerdict(r).reasonCode).toBe('crowd-callout');
    expect(r.signals[0].ruleId).toBe('crowd');
  });

  it('two call-outs are strong but not alone over strict', () => {
    const r = scoreItem(item({ text: 'Big things coming.', replyTexts: ['this is a bot', 'nice try chatgpt'] }), ctx);
    expect(r.decisive).toBe(false);
    expect(r.score).toBeGreaterThanOrEqual(0.4);
    expect(r.score).toBeLessThan(STRICT);
  });

  it('a post about ChatGPT with replies discussing AI is not called out', () => {
    const r = scoreItem(item({ text: 'I use ChatGPT to draft SQL migrations and it saves me an hour a week.', replyTexts: ['I use ChatGPT too', 'AI tools are changing work', 'Which AI model do you use?'] }), ctx);
    expect(r.score).toBe(0);
  });

  it('works on posts with no text', () => {
    const r = scoreItem(item({ kind: 'image', text: '', replyTexts: ['ai slop', 'this is a bot', 'beep boop'] }), ctx);
    expect(r.decisive).toBe(true);
  });
});

describe('template-cluster', () => {
  const post = (hook: string, a: string) => item({ authorId: a, text: `${hook} 🚀\n\n💡 One\n🔥 Two\n🤝 Three\n🎯 Four\n\nKeep going.\n\nWhich one?` });

  it('fires once three near-matches from two authors are in the session and calls observe', () => {
    const session = new SessionTemplateIndex();
    const c = { ...ctx, session };
    const first = ['a', 'b', 'c'].map((a) => scoreItem(post('Lessons', a), c));
    for (const r of first) expect(r.signals.some((s) => s.code === 'template-cluster')).toBe(false);
    expect(session.size).toBe(3);
    const r = scoreItem(post('Truths', 'd'), c);
    const sig = r.signals.find((s) => s.code === 'template-cluster');
    expect(sig?.ruleId).toBe('template:session');
    expect(r.score).toBeLessThan(STRICT);
  });

  it('re-scoring the same item does not inflate the cluster', () => {
    const session = new SessionTemplateIndex();
    const c = { ...ctx, session };
    for (let i = 0; i < 5; i++) scoreItem(post('Lessons', 'a'), c);
    expect(session.size).toBe(1);
    expect(scoreItem(post('Lessons', 'a'), c).signals.some((s) => s.code === 'template-cluster')).toBe(false);
  });

  it('needs distinct authors and structural lines', () => {
    const session = new SessionTemplateIndex();
    const c = { ...ctx, session };
    for (let i = 0; i < 4; i++) scoreItem(item({ text: `Lessons ${i} 🚀\n\n💡 One\n🔥 Two\n🤝 Three\n🎯 Four\n\nKeep going.\n\nWhich one?` }), c);
    expect(scoreItem(post('Lessons', 'z'), c).signals.some((s) => s.code === 'template-cluster')).toBe(false);
    const plain = (a: string) => item({ authorId: a, text: 'Para one is here.\n\nPara two is here.\n\nPara three.\n\nPara four.' });
    for (const a of ['p', 'q', 'r', 's']) scoreItem(plain(a), c);
    expect(scoreItem(plain('t'), c).signals.some((s) => s.code === 'template-cluster')).toBe(false);
  });

  it('community rule templates match by simhash', () => {
    const text = 'Lessons 🚀\n\n💡 One\n🔥 Two\n🤝 Three\n🎯 Four\n\nKeep going.\n\nWhich one?';
    const custom: CompiledRules = { ...rules, templates: [{ id: 'emoji-four', simhash: formatSimhash(simhash64([...skeletonOf(text)])), maxDistance: 2, label: 'Emoji listicle' }] };
    const r = scoreItem(item({ text }), { ...ctx, rules: custom });
    expect(r.signals.find((s) => s.code === 'rule-template')?.ruleId).toBe('template:emoji-four');
    expect(r.score).toBeLessThan(STRICT);
  });
});

describe('ungrounded-reply', () => {
  const parent = 'We cut our AWS bill by 38% in Q3 by moving batch jobs to Graviton spot instances.';

  it('genuine short praise stays under strict', () => {
    const r = scoreItem(item({ kind: 'comment', text: 'Great post, thanks for sharing!', parentText: parent }), ctx);
    expect(r.score).toBeLessThan(STRICT);
  });

  it('adds an ungrounded signal to generic praise', () => {
    const r = scoreItem(item({ kind: 'comment', text: 'Great insights! Thanks for sharing this valuable perspective, truly inspiring.', parentText: parent }), ctx);
    expect(r.signals.find((s) => s.code === 'ungrounded-reply')?.ruleId).toBe('grounding');
    expect(r.decisive).toBe(false);
  });
});

describe('author-history', () => {
  const slopAuthor = { 'linkedin:urn:x': { slopEvidence: 20, cleanEvidence: 0, updatedAt: NOW } };

  it('never decides on its own', () => {
    const r = scoreItem(item({ authorId: 'urn:x', text: 'Had a lovely walk by the river this morning with the dog.' }), { ...ctx, authors: slopAuthor, now: NOW });
    expect(r.score).toBe(0);
    const weak = scoreItem(item({ authorId: 'urn:x', domain: 'x.com', text: 'Excited to announce {product} is now live for everyone today.' }), { ...ctx, authors: { 'x:urn:x': slopAuthor['linkedin:urn:x'] }, now: NOW });
    expect(weak.score).toBeLessThan(STRICT);
  });

  it('pushes an uncertain item higher and carries its ruleId', () => {
    const base = item({ authorId: 'urn:x', text: 'Big things are coming. Stay focused.', replyTexts: ['this is a bot', 'nice try chatgpt'] });
    const without = scoreItem(base, ctx);
    const withPrior = scoreItem(base, { ...ctx, authors: slopAuthor, now: NOW });
    expect(withPrior.score).toBeGreaterThan(without.score);
    expect(withPrior.signals.find((s) => s.code === 'author-history')?.ruleId).toBe('author-history');
  });

  it('a clean history lowers the score', () => {
    const base = item({ authorId: 'urn:y', text: 'Big things are coming. Stay focused.', replyTexts: ['this is a bot', 'nice try chatgpt'] });
    const clean = { 'linkedin:urn:y': { slopEvidence: 0, cleanEvidence: 30, updatedAt: NOW } };
    expect(scoreItem(base, { ...ctx, authors: clean, now: NOW }).score).toBeLessThan(scoreItem(base, ctx).score);
  });
});

describe('ruleIds', () => {
  it('pattern, domain and author signals carry structured ids', () => {
    const p = scoreItem(item({ kind: 'article', domain: 'blog.example', text: "In today's fast-paced world, we must adapt. ".repeat(10) }), ctx);
    expect(p.signals.find((s) => s.detail?.includes('fast-paced-world'))?.ruleId).toBe('pattern:fast-paced-world');
    const custom: CompiledRules = { ...rules, domains: ['farm.example'], authors: [{ platform: 'youtube', id: 'UCabc' }] };
    expect(scoreItem(item({ domain: 'news.farm.example', text: 'x' }), { ...ctx, rules: custom }).signals[0].ruleId).toBe('domain:farm.example');
    expect(scoreItem(item({ domain: 'www.youtube.com', kind: 'video', authorId: 'UCabc', title: 't' }), { ...ctx, rules: custom }).signals[0].ruleId).toBe('author:youtube:ucabc');
  });

  it('existing callers without the new context fields still work', () => {
    expect(scoreItem(item({ text: 'hello there' }), ctx).decisive).toBe(false);
  });
});

describe('hard negatives for new signals', () => {
  it('topic answers naming AI tools are not call-outs', () => {
    const r = scoreItem(item({ domain: 'www.reddit.com', text: "What's the best coding assistant right now?", replyTexts: ['ChatGPT', "It's ChatGPT, hands down", 'GPT', 'this is AI, obviously', '🤖'] }), ctx);
    expect(r.decisive).toBe(false);
    expect(r.signals.some((s) => s.code === 'crowd-callout')).toBe(false);
  });

  it('longer genuine praise with an unrelated parent stays under strict', () => {
    for (const text of ['Great post, thanks for sharing this! Really needed to hear it today.', 'Congratulations on the new role! So well deserved, wishing you all the best in this next chapter.']) {
      const r = scoreItem(item({ kind: 'comment', text, parentText: 'I failed my driving test three times before passing at 34.' }), ctx);
      expect(r.score).toBeLessThan(STRICT);
    }
  });

  it('human "Certainly, here is" and placeholders in instructional articles are not decisive', () => {
    expect(scoreItem(item({ domain: 'www.reddit.com', kind: 'comment', text: 'Certainly, here is the link to the permit office: https://example.gov/p' }), ctx).decisive).toBe(false);
    const article = scoreItem(item({ kind: 'article', domain: 'careers.example', text: 'Sign off with your details:\n\nBest regards,\n[Your Name]\n[Phone Number]\n\nKeep it short and specific to the company you are applying to.' }), ctx);
    expect(article.decisive).toBe(false);
    expect(article.score).toBeLessThan(STRICT);
  });

  it('a session cluster never gets the corroboration boost with cadence', () => {
    const session = new SessionTemplateIndex();
    const c = { ...ctx, session };
    const list = (a: string, hook: string) => item({ domain: 'x.com', authorId: a, text: `${hook}:\n\n- ${'first thing on the list that we did '.repeat(2)}\n- ${'second thing we sorted out this week '.repeat(2)}\n- ${'third item that had annoyed us all year '.repeat(2)}\n- ${'fourth and final fix for the season '.repeat(2)}\n\nAnything else?` });
    for (const [a, h] of [['a', 'Things we fixed'], ['b', 'Gear for the trip'], ['c', 'Books this winter'], ['d', 'Recipes lately']]) scoreItem(list(a, h), c);
    const r = scoreItem(list('e', 'CI changes'), c);
    expect(r.signals.some((s) => s.code === 'template-cluster')).toBe(true);
    expect(r.score).toBeLessThan(STRICT);
  });
});

describe('parody and quotation guards', () => {
  it('chatbot-voice parody on reddit or with joke markers is not hidden', () => {
    const parody = "Certainly! Here are the reasons my plants die:\n\n1. **Overwatering** – oops.\n2. **The cat** – obvious.\n3. **Hope** – not a plan.\n\nLet me know if you'd like me to expand on any of these.";
    const reddit = scoreItem(item({ domain: 'www.reddit.com', kind: 'comment', text: parody }), ctx);
    expect(reddit.decisive).toBe(false);
    expect(reddit.score).toBeLessThan(STRICT);
    const marked = scoreItem(item({ domain: 'x.com', text: `${parody}\n\n(yes I wrote this myself lol)` }), ctx);
    expect(marked.decisive).toBe(false);
    expect(marked.score).toBeLessThan(STRICT);
  });

  it('phrase patterns inside quotation marks do not count', () => {
    const text = 'I showed my class two lines:\n\n- "In today\'s fast-paced world, technology plays a crucial role in our lives."\n- "This novel weaves a rich tapestry of themes and ideas."\n\nThey spotted both as machine-written within seconds, which says a lot about cliches.';
    const r = scoreItem(item({ text }), ctx);
    expect(r.signals.some((s) => s.ruleId === 'pattern:fast-paced-world')).toBe(false);
    expect(r.score).toBeLessThan(STRICT);
  });
});

describe('quotation guard pairing', () => {
  it('does not swallow unquoted text between two short quotations', () => {
    const text = 'He said "no" and then, in today\'s fast-paced world, we all had to "pivot" again. ' + 'Notes from the week follow here. '.repeat(10);
    const r = scoreItem(item({ kind: 'article', domain: 'blog.example', text }), ctx);
    expect(r.signals.some((s) => s.ruleId === 'pattern:fast-paced-world')).toBe(true);
  });
});

describe('meta-discussion about AI writing', () => {
  const teacher = "What I told my students about AI essays this week. I put sentences on the board and asked which ones a machine wrote:\n\n- In today's fast-paced world, technology plays a crucial role in our lives.\n- This novel weaves a rich tapestry of themes.\n- Nick lies to us twice in chapter 3.\n\nThey spotted the first two instantly. Watch out for those phrases.";

  it('damps phrase patterns heavily even without quotation marks', () => {
    const r = scoreItem(item({ text: teacher }), ctx);
    expect(r.score).toBeLessThan(STRICT);
    expect(r.signals.some((s) => s.detail === 'Discusses AI writing · patterns damped')).toBe(true);
  });

  it('ordinary posts about AI are not treated as meta discussion', () => {
    const r = scoreItem(item({ text: "In today's fast-paced world, AI is transforming business. Let's dive in and unlock the power of automation for your team." }), ctx);
    expect(r.signals.some((s) => s.detail === 'Discusses AI writing · patterns damped')).toBe(false);
  });
});

describe('paste artifacts route to uncertain, never decide', () => {
  const alone = [
    "Sure! Here's a LinkedIn post about leadership:\n\nLeadership is trust.\n\nFeel free to tweak the wording as needed.",
    'Thrilled to announce our Series A!\n\n[Your Name]',
    "Certainly! Here is a comprehensive analysis of why I'm late:\n\n1. **Traffic:** brutal.\n2. **Coffee:** essential.\n3. **Alarm:** betrayed me.",
    '3 habits:\n\n- **Consistency:** daily.\n- **Curiosity:** ask.\n\n### Key Takeaway\nSmall habits compound.\n\n[Your Name]',
  ];

  it('any combination of paste artifacts alone is not decisive and stays below strict', () => {
    for (const text of alone) {
      const r = scoreItem(item({ domain: 'x.com', text }), ctx);
      expect(r.decisive).toBe(false);
      expect(r.score).toBeLessThan(STRICT);
      expect(r.signals.some((s) => s.code === 'paste-artifact')).toBe(true);
    }
  });

  it('strong paste artifacts alone reach the balanced uncertain band for the judge', () => {
    const r = scoreItem(item({ text: alone[0] }), ctx);
    expect(r.score).toBeGreaterThanOrEqual(SENSITIVITY_THRESHOLD.balanced.uncertain);
  });

  it('paste adds to independent evidence of weight 0.3 or more', () => {
    const text = "Sure! Here's a LinkedIn post for you:\n\nComment GUIDE below and I'll send you the full playbook.";
    const withPaste = scoreItem(item({ text }), ctx);
    const without = scoreItem(item({ text: "Comment GUIDE below and I'll send you the full playbook." }), ctx);
    expect(withPaste.decisive).toBe(false);
    expect(withPaste.score).toBeGreaterThan(without.score);
    expect(withPaste.score).toBeGreaterThanOrEqual(STRICT);
  });

  it('teacher and parody contexts damp paste below the uncertain band', () => {
    const teacher = scoreItem(item({ text: 'Red flags I teach my students to spot in AI essays: leftover [Your Name] placeholders and phrases like "delve into".' }), ctx);
    expect(teacher.score).toBeLessThan(SENSITIVITY_THRESHOLD.balanced.uncertain);
    const parody = scoreItem(item({ domain: 'www.reddit.com', kind: 'comment', text: alone[2] }), ctx);
    expect(parody.score).toBeLessThan(SENSITIVITY_THRESHOLD.balanced.uncertain);
  });
});

describe('single-family ceiling', () => {
  it('no single non-decisive signal family crosses balanced on its own', () => {
    const opener = "In today's fast-paced world, let's dive in. Unlock the power of AI and embark on a journey. Navigate the complexities with this comprehensive guide. It's important to note that harnessing the power of tools plays a crucial role. Whether you're a seasoned pro or a beginner, look no further.";
    const r = scoreItem(item({ kind: 'article', domain: 'blog.example', text: opener }), ctx);
    expect(r.decisive).toBe(false);
    expect(r.score).toBeLessThan(SENSITIVITY_THRESHOLD.balanced.slop);
  });
});

describe('limits are absolute over author history', () => {
  const NOW2 = Date.UTC(2026, 11, 20);
  const authors = { 'x:urn:z': { slopEvidence: 50, cleanEvidence: 0, updatedAt: NOW2 }, 'linkedin:urn:z': { slopEvidence: 50, cleanEvidence: 0, updatedAt: NOW2 } };
  const c = { ...ctx, authors, now: NOW2 };

  it('a slop history cannot lift paste-only evidence past the paste ceiling', () => {
    const text = "Sure! Here's a LinkedIn post about leadership:\n\nLeadership is trust.\n\nFeel free to tweak the wording as needed.";
    const r = scoreItem(item({ authorId: 'urn:z', text }), c);
    expect(r.score).toBeLessThanOrEqual(0.5);
    expect(r.score).toBeLessThan(STRICT);
  });

  it('a slop history cannot lift a single family past the balanced ceiling', () => {
    const opener = "In today's fast-paced world, let's dive in. Unlock the power of AI and embark on a journey. Navigate the complexities with this comprehensive guide. It's important to note that harnessing the power of tools plays a crucial role. Whether you're a seasoned pro or a beginner, look no further.";
    const r = scoreItem(item({ kind: 'article', domain: 'blog.example', authorId: 'urn:z', text: opener }), { ...c, authors: { 'blog.example:urn:z': authors['x:urn:z'] } });
    expect(r.score).toBeLessThan(SENSITIVITY_THRESHOLD.balanced.slop);
  });

  it('a slop history can still lift an item into the uncertain band', () => {
    const base = item({ authorId: 'urn:z', domain: 'x.com', text: 'Excited to announce {product} is now live for everyone today.' });
    const without = scoreItem(base, ctx).score;
    const withPrior = scoreItem(base, c).score;
    expect(withPrior).toBeGreaterThan(without);
    expect(withPrior).toBeLessThanOrEqual(0.5);
  });
});
