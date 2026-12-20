import { hashItem, normalizeText } from '../../src/filters/hash';

describe('normalizeText', () => {
  it('lowercases, strips punctuation and emoji, collapses whitespace', () => {
    expect(normalizeText('  Hello,   WORLD!! 🚀🔥\n\nNew   line… ')).toBe('hello world new line');
  });

  it('removes volatile counters and relative timestamps', () => {
    const a = normalizeText('Great talk on caching 1.2K views 3 hours ago 45 likes');
    const b = normalizeText('Great talk on caching 1.3K views 4 hours ago 47 likes');
    expect(a).toBe(b);
    expect(a).toBe('great talk on caching');
  });

  it('keeps meaningful numbers', () => {
    expect(normalizeText('Node 18 vs Node 22')).toBe('node 18 vs node 22');
  });

  it('caps length at 2000 chars', () => {
    expect(normalizeText('word '.repeat(2000)).length).toBeLessThanOrEqual(2000);
  });

  it('handles empty input', () => {
    expect(normalizeText('')).toBe('');
  });
});

describe('hashItem', () => {
  it('is stable and 16 hex chars', () => {
    const h = hashItem('www.reddit.com', 'Same text');
    expect(h).toMatch(/^[0-9a-f]{16}$/);
    expect(hashItem('www.reddit.com', 'Same text')).toBe(h);
  });

  it('ignores cosmetic differences and www prefix', () => {
    expect(hashItem('www.reddit.com', 'Same   TEXT!! 🙂')).toBe(hashItem('reddit.com', 'same text'));
  });

  it('differs by domain and by content', () => {
    expect(hashItem('reddit.com', 'abc')).not.toBe(hashItem('x.com', 'abc'));
    expect(hashItem('reddit.com', 'abc')).not.toBe(hashItem('reddit.com', 'abd'));
  });

  it('has no collisions across 20k distinct short texts', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20000; i++) seen.add(hashItem('example.com', `post number ${i} about things`));
    expect(seen.size).toBe(20000);
  });
});
