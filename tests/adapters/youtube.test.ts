import { describe, expect, it, beforeEach } from 'vitest';
import { youtube } from '../../src/adapters/youtube';
import { pickAdapter } from '../../src/adapters/index';
import { byId, loadFixture } from './load';

const loc = { hostname: 'www.youtube.com', href: 'https://www.youtube.com/watch?v=DDDDDDDDDDD' };

describe('youtube adapter', () => {
  beforeEach(() => loadFixture('youtube.html'));

  it('is picked for youtube hosts', () => {
    expect(pickAdapter({ hostname: 'www.youtube.com', pathname: '/' }).id).toBe('youtube');
    expect(pickAdapter({ hostname: 'm.youtube.com', pathname: '/' }).id).toBe('youtube');
  });

  it('collects outermost renderers only', () => {
    const els = youtube.collect!(document);
    const ids = els.map((e) => e.id);
    expect(ids).toEqual(['home-1', 'home-ad', 'home-label', 'search-1', 'side-1', 'comment-1']);
    expect(els.some((e) => e.tagName.toLowerCase() === 'yt-lockup-view-model')).toBe(false);
  });

  it('extracts a lockup video with handle and thumbnail', () => {
    const it1 = youtube.extract(byId('home-1'), loc)!;
    expect(it1.kind).toBe('video');
    expect(it1.title).toBe('10 HOURS of Reddit Stories for Sleep | AI Narrated');
    expect(it1.authorId).toBe('@RelaxStories');
    expect(it1.url).toBe('https://www.youtube.com/watch?v=AAAAAAAAAAA');
    expect(it1.mediaUrls?.[0]).toBe('https://i.ytimg.com/vi/AAAAAAAAAAA/hqdefault.jpg');
    expect(it1.mediaUrls?.some((u) => u.includes('/ytc/'))).toBe(false);
    expect(it1.rawText).toContain('10 HOURS');
  });

  it('skips ads', () => {
    expect(youtube.extract(byId('home-ad'), loc)).toBeNull();
  });

  it('reads the altered-or-synthetic label and channel id', () => {
    const v = youtube.extract(byId('home-label'), loc)!;
    expect(v.labels).toContain('Altered or synthetic content');
    expect(v.authorId).toBe('UCabcdefghijklmnopqrstuv');
  });

  it('extracts a search result with description', () => {
    const v = youtube.extract(byId('search-1'), loc)!;
    expect(v.title).toBe('How I fixed my 1972 bike carburetor');
    expect(v.text).toContain('float bowl gasket');
    expect(v.author).toBe('Grease Monkey Joe');
    expect(v.authorId).toBe('@grease_monkey_joe');
  });

  it('extracts shorts in the sidebar', () => {
    const v = youtube.extract(byId('side-1'), loc)!;
    expect(v.url).toBe('https://www.youtube.com/shorts/EEEEEEEEEEE');
    expect(v.title).toBe('Wait for it');
  });

  it('extracts the top comment only, with the video as parent context', () => {
    const c = youtube.extract(byId('comment-1'), loc)!;
    expect(c.kind).toBe('comment');
    expect(c.text).toContain('intricate tapestry');
    expect(c.text).not.toContain('reply text');
    expect(c.authorId).toBe('@thoughtful_viewer');
    expect(c.url).toContain('lc=UgxAAA');
    expect(c.parentText).toContain('1972 bike carburetor');
    expect(c.parentText).toContain('Mikuni');
  });

  it('returns null for empty renderers instead of throwing', () => {
    const empty = document.createElement('ytd-rich-item-renderer');
    expect(youtube.extract(empty, loc)).toBeNull();
    const emptyComment = document.createElement('ytd-comment-thread-renderer');
    expect(youtube.extract(emptyComment, loc)).toBeNull();
  });
});
