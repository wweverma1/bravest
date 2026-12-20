import { describe, expect, it } from 'vitest';
import { reddit } from '../../src/adapters/reddit';
import { pickAdapter } from '../../src/adapters/index';
import { byId, loadFixture } from './load';

const loc = { hostname: 'www.reddit.com', href: 'https://www.reddit.com/r/productivity/' };

describe('reddit adapter (shreddit)', () => {
  it('is picked for reddit hosts', () => {
    expect(pickAdapter({ hostname: 'www.reddit.com', pathname: '/' }).id).toBe('reddit');
    expect(pickAdapter({ hostname: 'old.reddit.com', pathname: '/' }).id).toBe('reddit');
  });

  it('extracts a text post from attributes', () => {
    loadFixture('reddit.html');
    const p = reddit.extract(byId('post-1'), loc)!;
    expect(p.kind).toBe('post');
    expect(p.title).toBe('Unlocking the Power of Productivity: 10 Game-Changing Tips');
    expect(p.text).toContain('fast-paced world');
    expect(p.authorId).toBe('u/growth_hacker_99');
    expect(p.author).toBe('u/growth_hacker_99 in r/productivity');
    expect(p.url).toBe('https://www.reddit.com/r/productivity/comments/abc123/unlocking_the_power/');
    expect(p.linkDomain).toBeUndefined();
    expect(p.rawText).toContain('\n');
    expect(p.rawText).toContain('🚀');
    expect(p.timestamp).toBe(Date.parse('2026-12-01T10:00:00.000Z'));
  });

  it('extracts link posts with the external domain and filters icons', () => {
    loadFixture('reddit.html');
    const p = reddit.extract(byId('post-2'), loc)!;
    expect(p.linkDomain).toBe('aislopfarm.example');
    expect(p.mediaUrls).toEqual(['https://external-preview.redd.it/thumb.jpg']);
  });

  it('skips ads and empty comments', () => {
    loadFixture('reddit.html');
    expect(reddit.extract(byId('ad-1'), loc)).toBeNull();
    expect(reddit.extract(byId('c3'), loc)).toBeNull();
  });

  it('extracts only a comment\'s own body, with parent context', () => {
    loadFixture('reddit.html');
    const top = reddit.extract(byId('c1'), loc)!;
    expect(top.kind).toBe('comment');
    expect(top.text).toContain('cat sat on the keyboard');
    expect(top.text).not.toContain('balance is key');
    expect(top.parentText).toContain('Unlocking the Power of Productivity');
    expect(top.timestamp).toBe(Date.parse('2026-12-01T12:00:00.000Z'));
    const reply = reddit.extract(byId('c2'), loc)!;
    expect(reply.authorId).toBe('u/botty');
    expect(reply.parentText).toContain('cat sat on the keyboard');
  });

  it('targets the comment body so replies stay visible', () => {
    loadFixture('reddit.html');
    expect(reddit.target!(byId('c1')).id).toBe('c1-body');
    expect(reddit.target!(byId('post-1')).id).toBe('post-1');
  });
});

describe('reddit adapter (old.reddit)', () => {
  const oldLoc = { hostname: 'old.reddit.com', href: 'https://old.reddit.com/r/Futurology/' };

  it('extracts a link post', () => {
    loadFixture('old-reddit.html');
    const p = reddit.extract(byId('thing_t3_xyz'), oldLoc)!;
    expect(p.title).toContain('Comprehensive Guide');
    expect(p.linkDomain).toBe('contentmill.example');
    expect(p.authorId).toBe('u/seo_master');
    expect(p.url).toBe('https://old.reddit.com/r/Futurology/comments/xyz/future/');
    expect(p.timestamp).toBe(1764583200000);
  });

  it('skips promoted things', () => {
    loadFixture('old-reddit.html');
    const promoted = document.querySelector('[data-fullname="t3_ad"]')!;
    expect(reddit.extract(promoted, oldLoc)).toBeNull();
  });

  it('extracts comments without their children', () => {
    loadFixture('old-reddit.html');
    const c = reddit.extract(byId('thing_t1_c1'), oldLoc)!;
    expect(c.kind).toBe('comment');
    expect(c.text).toBe('This reads like it was written by a chatbot, ngl.');
    expect(c.parentText).toContain('Comprehensive Guide');
    const child = reddit.extract(byId('thing_t1_c2'), oldLoc)!;
    expect(child.parentText).toContain('chatbot');
    expect(reddit.target!(byId('thing_t1_c1')).classList.contains('entry')).toBe(true);
  });
});
