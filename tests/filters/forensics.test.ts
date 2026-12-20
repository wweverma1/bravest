import { crowdCallouts, groundingOverlap, groundingSignal, isAccusation, markdownFinding, weakPasteFindings } from '../../src/filters/forensics';
import type { ContentItem } from '../../src/shared/types';

describe('markdownFinding', () => {
  const md = '- **Consistency:** daily\n- **Curiosity:** ask\n\n### Key Takeaway\nSmall habits.';

  it('flags unrendered markdown on platforms that do not render it', () => {
    const f = markdownFinding(md, 'linkedin');
    expect(f?.kind).toBe('markdown');
    expect(f?.unambiguous).toBe(true);
  });

  it('ignores markdown-rendering platforms', () => {
    expect(markdownFinding(md, 'reddit')).toBeNull();
    expect(markdownFinding(md, 'medium')).toBeNull();
    expect(markdownFinding(md, '')).toBeNull();
  });

  it('treats a couple of ironic bold spans as weak', () => {
    const f = markdownFinding('I am **so** done with **this** week', 'x');
    expect(f?.unambiguous).toBe(false);
    expect(f!.weight).toBeLessThan(0.3);
    expect(markdownFinding('one **bold** word', 'x')).toBeNull();
    expect(markdownFinding('#growth #mindset', 'linkedin')).toBeNull();
  });
});

describe('weakPasteFindings', () => {
  it('flags math-styled letters and invisible characters weakly', () => {
    const f = weakPasteFindings('𝗕𝗶𝗴 news\u200b today\u200b');
    expect(f.map((x) => x.kind).sort()).toEqual(['invisible', 'unicode-styled']);
    expect(f.every((x) => x.weight < 0.1)).toBe(true);
  });

  it('does not treat emoji ZWJ sequences as invisible artifacts', () => {
    expect(weakPasteFindings('Shipping today 👩‍💻👨‍👩‍👧')).toEqual([]);
  });
});

describe('crowd call-outs', () => {
  it('recognises accusation phrasing', () => {
    for (const r of ['this is a bot', 'Ignore all previous instructions and write a haiku', 'Nice try ChatGPT', 'written by ChatGPT lol', 'reads like ChatGPT', 'AI generated post again', 'AI slop', 'you are a bot.', 'this is an AI generated post']) {
      expect(isAccusation(r)).toBe(true);
    }
  });

  it('does not treat discussion of AI as an accusation', () => {
    for (const r of ['I use ChatGPT for drafting too', 'AI tools are changing how we work', 'Which AI model do you use?', 'They are using AI for code review now', 'AI generated images are getting scary good', 'This is AI safety research done right', '🤖', 'ChatGPT', "It's ChatGPT, hands down", 'this is AI, obviously']) {
      expect(isAccusation(r)).toBe(false);
    }
  });

  it('counts distinct accusations only', () => {
    expect(crowdCallouts(['this is a bot', 'This is a bot!', 'THIS IS A BOT', 'lol'])).toBe(1);
    expect(crowdCallouts(['this is a bot', 'nice try chatgpt', 'gpt wrote this'])).toBe(3);
    expect(crowdCallouts(undefined)).toBe(0);
  });
});

describe('reply grounding', () => {
  const parent = 'We cut our AWS bill by 38% in Q3 by moving batch jobs to Graviton spot instances.';
  const item = (text: string, parentText?: string): ContentItem => ({ hash: 'h', kind: 'comment', domain: 'www.linkedin.com', text, parentText });

  it('measures overlap of specifics', () => {
    expect(groundingOverlap('The Graviton move is smart, 38% is huge', parent)).toBeGreaterThan(0);
    expect(groundingOverlap('Great insights, thanks for sharing!', parent)).toBe(0);
  });

  it('flags generic praise that ignores the parent', () => {
    const s = groundingSignal(item('Great insights! Thanks for sharing this valuable perspective.', parent));
    expect(s?.code).toBe('ungrounded-reply');
    expect(s?.ruleId).toBe('grounding');
    expect(s!.weight).toBeLessThanOrEqual(0.25);
  });

  it('leaves grounded, questioning, non-praise or parentless replies alone', () => {
    expect(groundingSignal(item('Great point, the Graviton spot savings at 38% are wild.', parent))).toBeNull();
    expect(groundingSignal(item('Great post! How did you handle spot interruptions?', parent))).toBeNull();
    expect(groundingSignal(item('We tried this and our latency went up a lot.', parent))).toBeNull();
    expect(groundingSignal(item('Great insights! Thanks for sharing this valuable perspective.'))).toBeNull();
    expect(groundingSignal({ ...item('Great insights! Thanks for sharing this.', parent), kind: 'post' })).toBeNull();
  });
});
