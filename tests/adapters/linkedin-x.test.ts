import { describe, expect, it } from 'vitest';
import { linkedin, linkedinSlug } from '../../src/adapters/linkedin';
import { x } from '../../src/adapters/x';
import { pickAdapter } from '../../src/adapters/index';
import { byId, loadFixture } from './load';

describe('linkedin adapter', () => {
  const loc = { hostname: 'www.linkedin.com', href: 'https://www.linkedin.com/feed/' };

  it('is picked and parses slugs', () => {
    expect(pickAdapter({ hostname: 'www.linkedin.com', pathname: '/feed/' }).id).toBe('linkedin');
    expect(linkedinSlug('https://www.linkedin.com/in/Jane-Doe?x=1')).toBe('in/jane-doe');
    expect(linkedinSlug('/company/acme/')).toBe('company/acme');
    expect(linkedinSlug(undefined)).toBeUndefined();
  });

  it('collects posts and comments, not the composer', () => {
    loadFixture('linkedin.html');
    const ids = linkedin.collect!(document).map((e) => e.id);
    expect(ids).toEqual(['li-1', 'li-ad', 'li-3', 'li-comment']);
  });

  it('extracts a broetry post with AI info label', () => {
    loadFixture('linkedin.html');
    const p = linkedin.extract(byId('li-1'), loc)!;
    expect(p.kind).toBe('post');
    expect(p.author).toBe('Jane Thoughtleader');
    expect(p.authorId).toBe('in/jane-thoughtleader');
    expect(p.text).toContain('rejected from 47 jobs');
    expect(p.rawText).toMatch(/47 jobs\.\n\nThen I learned/);
    expect(p.rawText).toContain('🚀');
    expect(p.labels).toContain('AI info');
    expect(p.url).toBe('https://www.linkedin.com/feed/update/urn:li:activity:7100000000000000001/');
    expect(p.mediaUrls).toEqual(['https://media.licdn.com/dms/image/v2/feedshare-shrink_800/abc.jpg']);
  });

  it('skips promoted posts', () => {
    loadFixture('linkedin.html');
    expect(linkedin.extract(byId('li-ad'), loc)).toBeNull();
  });

  it('resolves article link domains through the redirect', () => {
    loadFixture('linkedin.html');
    const p = linkedin.extract(byId('li-3'), loc)!;
    expect(p.linkDomain).toBe('journals.example.org');
    expect(p.authorId).toBe('company/acme-research');
    expect(p.text).not.toContain('sequencing depth');
  });

  it('extracts comments with the post as parent context', () => {
    loadFixture('linkedin.html');
    const c = linkedin.extract(byId('li-comment'), loc)!;
    expect(c.kind).toBe('comment');
    expect(c.text).toContain('sequencing depth');
    expect(c.authorId).toBe('in/bob-reader');
    expect(c.parentText).toContain('soil microbiomes');
    expect(c.timestamp).toBe(Date.parse('2026-12-02T09:30:00.000Z'));
  });
});

describe('x adapter', () => {
  const loc = { hostname: 'x.com', href: 'https://x.com/home' };

  it('is picked for x and twitter', () => {
    expect(pickAdapter({ hostname: 'x.com', pathname: '/home' }).id).toBe('x');
    expect(pickAdapter({ hostname: 'twitter.com', pathname: '/home' }).id).toBe('x');
  });

  it('extracts a tweet with handle, media, card domain and timestamp', () => {
    loadFixture('x.html');
    const t = x.extract(byId('t1'), loc)!;
    expect(t.authorId).toBe('@growthguru');
    expect(t.author).toBe('Growth Guru 🚀');
    expect(t.text).toContain("AI won't replace you");
    expect(t.rawText).toMatch(/replace you\.\nA person/);
    expect(t.url).toBe('https://x.com/GrowthGuru/status/1800000000000000001');
    expect(t.linkDomain).toBe('aislopfarm.example');
    expect(t.mediaUrls?.[0]).toContain('pbs.twimg.com/media/');
    expect(t.timestamp).toBe(Date.parse('2026-12-01T10:00:00.000Z'));
    expect(t.parentText).toBeUndefined();
  });

  it('skips promoted tweets', () => {
    loadFixture('x.html');
    expect(x.extract(byId('t-ad'), loc)).toBeNull();
  });

  it('separates own text from the quoted tweet and links replies to their parent', () => {
    loadFixture('x.html');
    const t = x.extract(byId('t2'), loc)!;
    expect(t.authorId).toBe('@real_dev');
    expect(t.text.startsWith('finally fixed the flaky test')).toBe(true);
    expect(t.text).toContain('root cause of most flaky tests');
    expect(t.rawText).not.toContain('root cause');
    expect(t.parentText).toContain("AI won't replace you");
  });
});
