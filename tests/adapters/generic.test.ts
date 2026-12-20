import { describe, expect, it } from 'vitest';
import { detectPage, eligible, generic, selectCandidates } from '../../src/adapters/generic';
import { pickAdapter } from '../../src/adapters/index';
import { cap, outermost, parseTime, rawTextOf, textOf } from '../../src/adapters/util';
import { byId, loadFixture } from './load';

const loc = { hostname: 'blog.example', href: 'https://blog.example/' };

describe('generic adapter', () => {
  it('is the fallback for unknown sites', () => {
    expect(pickAdapter({ hostname: 'news.example', pathname: '/' }).id).toBe('generic');
  });

  it('selects card-like blocks, articles and paragraph clusters, skipping chrome and editors', () => {
    loadFixture('generic-listing.html');
    const ids = selectCandidates(document).map((e) => e.id);
    expect(ids).toEqual(['card-1', 'card-2', 'art-3', 'cluster']);
  });

  it('dedups nested candidates by preferring the outer item', () => {
    loadFixture('generic-listing.html');
    const ids = selectCandidates(document).map((e) => e.id);
    expect(ids).toContain('card-2');
    expect(ids).not.toContain('card-2-inner');
    expect(ids).not.toContain('list');
  });

  it('rejects nav/header/footer/aside/form/contenteditable/code and body/main', () => {
    loadFixture('generic-listing.html');
    expect(eligible(document.body)).toBe(false);
    expect(eligible(document.querySelector('main')!)).toBe(false);
    expect(eligible(document.querySelector('aside article')!)).toBe(false);
    expect(eligible(document.querySelector('#comment-form article')!)).toBe(false);
    expect(eligible(document.querySelector('#editor article')!)).toBe(false);
    expect(eligible(document.querySelector('footer p')!)).toBe(false);
    expect(eligible(byId('card-1'))).toBe(true);
  });

  it('extracts block items with title, external link domain and timestamp', () => {
    loadFixture('generic-listing.html');
    const c1 = generic.extract(byId('card-1'), loc)!;
    expect(c1.kind).toBe('post');
    expect(c1.title).toContain('Unlocking Success');
    expect(c1.linkDomain).toBe('slopfarm.example');
    const a3 = generic.extract(byId('art-3'), loc)!;
    expect(a3.kind).toBe('article');
    expect(a3.timestamp).toBe(Date.parse('2026-12-05'));
    expect(generic.extract(byId('short'), loc)).toBeNull();
  });

  it('detects a whole-page article and keeps its comments as separate items', () => {
    loadFixture('generic-article.html');
    const page = detectPage(document, loc)!;
    expect(page.root.id).toBe('page-article');
    expect(page.item.kind).toBe('article');
    expect(page.item.author).toBe('Content Bot');
    expect(page.item.url).toBe('https://blog.example/posts/ai-guide');
    expect(page.item.mediaUrls).toEqual(['https://cdn.example/cover.jpg']);
    expect(page.item.timestamp).toBe(Date.parse('2026-12-01T09:00:00Z'));
    expect(page.item.text).not.toContain('release checklist');
    generic.page!(document, loc);
    expect(generic.collect!(document).map((e) => e.id)).toEqual(['cmt-1']);
    const c = generic.extract(byId('cmt-1'), loc)!;
    expect(c.kind).toBe('comment');
    expect(c.parentText).toContain('Ultimate Guide');
  });

  it('does not let a thread wrapper swallow short sibling comments', () => {
    const long = 'This is a long and thoughtful comment that easily passes the minimum length for a content candidate in the generic adapter, with a few extra words of padding here.';
    document.body.innerHTML = `<div class="comments" id="thread"><div class="comment" id="c-long"><p>${long}</p></div><div class="comment"><p>+1</p></div><div class="comment"><p>same here</p></div></div>`;
    expect(selectCandidates(document).map((e) => e.id)).toEqual(['c-long']);
  });

  it('prefers the tighter block when the wrapper adds nothing', () => {
    const long = 'A single long paragraph inside two wrappers that add no text of their own, long enough to count as a candidate for sure, plus a little more padding text.';
    document.body.innerHTML = `<section id="outer"><article id="inner"><p>${long}</p></article></section>`;
    expect(selectCandidates(document).map((e) => e.id)).toEqual(['inner']);
  });

  it('collects a 5k-node page quickly', () => {
    const cards = Array.from({ length: 500 }, (_, i) => `<li class="post-card"><h3><a href="/p/${i}">Title ${i}</a></h3><p>${'Body text for card number ' + i + ' that is long enough to be a candidate on its own merit. '.repeat(2)}</p><span>meta</span><span>more</span></li>`).join('');
    document.body.innerHTML = `<main><ul class="feed">${cards}</ul></main>`;
    expect(document.querySelectorAll('*').length).toBeGreaterThan(3000);
    const t0 = performance.now();
    const ids = selectCandidates(document);
    const ms = performance.now() - t0;
    expect(ids.length).toBe(500);
    expect(ms).toBeLessThan(400);
  });

  it('does not report listing pages as whole-page articles', () => {
    loadFixture('generic-listing.html');
    expect(detectPage(document, loc)).toBeNull();
  });
});

describe('adapter utils', () => {
  it('textOf skips scripts and bravest UI', () => {
    const d = document.createElement('div');
    d.innerHTML = '<p>Hello</p><script>evil()</script><bravest-stub>stub</bravest-stub><p>world</p>';
    expect(textOf(d)).toBe('Hello world');
  });

  it('rawTextOf keeps line breaks from blocks and <br>', () => {
    const d = document.createElement('div');
    d.innerHTML = '<p>One</p><p>Two<br>Three 🚀</p>';
    expect(rawTextOf(d)).toBe('One\n\nTwo\nThree 🚀');
  });

  it('outermost drops nested duplicates', () => {
    const d = document.createElement('div');
    d.innerHTML = '<section id="a"><article id="b"></article></section><article id="c"></article>';
    const els = [d.querySelector('#a')!, d.querySelector('#b')!, d.querySelector('#c')!];
    expect(outermost(els).map((e) => e.id)).toEqual(['a', 'c']);
  });

  it('parseTime handles iso, reddit offsets and epoch values', () => {
    expect(parseTime('2026-12-01T10:00:00.000000+0000')).toBe(Date.parse('2026-12-01T10:00:00.000Z'));
    expect(parseTime('1764583200')).toBe(1764583200000);
    expect(parseTime('nonsense')).toBeUndefined();
    expect(cap('abcdef', 3)).toBe('abc');
    expect(cap('   ', 3)).toBeUndefined();
  });
});
