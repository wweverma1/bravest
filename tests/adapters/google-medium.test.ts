import { describe, expect, it } from 'vitest';
import { google, resultHref } from '../../src/adapters/google';
import { medium } from '../../src/adapters/medium';
import { pickAdapter } from '../../src/adapters/index';
import { byId, loadFixture } from './load';

describe('google adapter', () => {
  const loc = { hostname: 'www.google.com', href: 'https://www.google.com/search?q=cast+iron' };

  it('only matches /search', () => {
    expect(pickAdapter({ hostname: 'www.google.com', pathname: '/search' }).id).toBe('google');
    expect(pickAdapter({ hostname: 'www.google.co.uk', pathname: '/search' }).id).toBe('google');
    expect(pickAdapter({ hostname: 'www.google.com', pathname: '/maps' }).id).toBe('generic');
  });

  it('collects AI Overview plus one block per organic result, skipping ads', () => {
    loadFixture('google.html');
    const els = google.collect!(document);
    expect(els[0].id).toBe('ai-ov');
    expect(els[0].getAttribute('data-bravest-kind')).toBe('ai-overview');
    expect(els.map((e) => e.id).slice(1)).toEqual(['r1-wrap', 'r2-wrap']);
    const extracted = els.map((e) => google.extract(e, loc));
    expect(extracted.filter(Boolean).length).toBe(3);
  });

  it('marks AI Overview as a labelled block item', () => {
    loadFixture('google.html');
    const [ai] = google.collect!(document);
    const item = google.extract(ai, loc)!;
    expect(item.kind).toBe('block');
    expect(item.labels).toEqual(['AI Overview']);
    expect(item.title).toBe('AI Overview');
    expect(item.text).toContain('season a cast iron pan');
    expect(item.text.startsWith('AI Overview')).toBe(false);
  });

  it('extracts the result domain and snippet', () => {
    loadFixture('google.html');
    const r1 = google.extract(byId('r1-wrap'), loc)!;
    expect(r1.kind).toBe('search-result');
    expect(r1.title).toBe('How to Season Cast Iron, the Right Way');
    expect(r1.linkDomain).toBe('seriouseats.example');
    expect(r1.text).toContain('six oils');
    expect(r1.text).not.toContain('›');
    const r2 = google.extract(byId('r2-wrap'), loc)!;
    expect(r2.url).toBe('https://www.aislopfarm.example/cast-iron-guide');
    expect(r2.linkDomain).toBe('aislopfarm.example');
  });

  it('returns null for ads and internal modules', () => {
    loadFixture('google.html');
    expect(google.extract(document.querySelector('[data-text-ad]')!, loc)).toBeNull();
    expect(google.extract(document.querySelector('.related-question-pair')!, loc)).toBeNull();
  });

  it('decodes /url redirects and rejects google-internal links', () => {
    const a = document.createElement('a');
    a.setAttribute('href', '/url?q=https://example.org/x&sa=U');
    expect(resultHref(a, 'https://www.google.com/search')).toBe('https://example.org/x');
    a.setAttribute('href', '/search?q=more');
    expect(resultHref(a, 'https://www.google.com/search')).toBe('');
    a.setAttribute('href', 'javascript:alert(1)');
    expect(resultHref(a, 'https://www.google.com/search')).toBe('');
  });
});

describe('medium adapter', () => {
  const loc = { hostname: 'medium.com', href: 'https://medium.com/' };

  it('extracts feed cards with handle and story url', () => {
    loadFixture('medium.html');
    const els = medium.collect!(document);
    expect(els.map((e) => e.id)).toEqual(['m1', 'm2']);
    const a = medium.extract(byId('m1'), loc)!;
    expect(a.kind).toBe('article');
    expect(a.title).toBe('10 ChatGPT Prompts That Will Make You Rich in 2026');
    expect(a.authorId).toBe('@ai.writer.pro');
    expect(a.url).toBe('https://medium.com/@ai.writer.pro/10-chatgpt-prompts-that-will-make-you-rich-8f3a2b1c4d5e?source=home');
    expect(a.text).toContain('passive income');
    expect(a.mediaUrls).toEqual(['https://miro.medium.com/v2/resize:fit:320/1*cover.jpeg']);
    const b = medium.extract(byId('m2'), loc)!;
    expect(b.authorId).toBe('@kgrant');
    expect(b.text).toContain('lock ordering bug');
  });

  it('treats a story page as a page item, not a collapsible block', () => {
    loadFixture('medium-story.html');
    const storyLoc = { hostname: 'medium.com', href: 'https://medium.com/@mindful.guru/unlocking-abc123def456?source=x' };
    expect(medium.collect!(document)).toEqual([]);
    const page = medium.page!(document, storyLoc)!;
    expect(page.root.id).toBe('story');
    expect(page.item.title).toContain('Unlocking the Power of Mindfulness');
    expect(page.item.authorId).toBe('@mindful.guru');
    expect(page.item.url).toBe('https://medium.com/@mindful.guru/unlocking-abc123def456');
    expect(page.item.timestamp).toBe(Date.parse('2026-11-20T08:00:00.000Z'));
    expect(page.item.rawText).toContain('\n\n');
  });
});
