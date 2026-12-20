import { describe, expect, it } from 'vitest';
import { reddit } from '../../src/adapters/reddit';
import { x } from '../../src/adapters/x';
import { linkedin } from '../../src/adapters/linkedin';
import { youtube } from '../../src/adapters/youtube';
import { MAX_REPLIES, MAX_REPLY_CHARS } from '../../src/adapters/util';
import { byId, loadFixture } from './load';

describe('replyTexts and communityId', () => {
  it('reddit: the post on its own thread page carries top-level comments and its subreddit', () => {
    loadFixture('reddit.html');
    const loc = { hostname: 'www.reddit.com', href: 'https://www.reddit.com/r/productivity/comments/abc123/unlocking_the_power/' };
    const post = reddit.extract(byId('post-1'), loc)!;
    expect(post.communityId).toBe('r/productivity');
    expect(post.replyTexts).toEqual(['lol I tried tip 3 and my cat sat on the keyboard. 10/10 would procrastinate again']);
    const comment = reddit.extract(byId('c2'), loc)!;
    expect(comment.communityId).toBe('r/productivity');
    expect(comment.replyTexts).toBeUndefined();
  });

  it('reddit: feed posts get a community but no replies', () => {
    loadFixture('reddit.html');
    const feed = { hostname: 'www.reddit.com', href: 'https://www.reddit.com/r/technology/' };
    const p = reddit.extract(byId('post-2'), feed)!;
    expect(p.communityId).toBe('r/technology');
    expect(p.replyTexts).toBeUndefined();
  });

  it('old reddit: the link thing on its comments page gets top-level comments only', () => {
    loadFixture('old-reddit.html');
    const loc = { hostname: 'old.reddit.com', href: 'https://old.reddit.com/r/Futurology/comments/xyz/future/' };
    const post = reddit.extract(byId('thing_t3_xyz'), loc)!;
    expect(post.communityId).toBe('r/Futurology');
    expect(post.replyTexts).toEqual(['This reads like it was written by a chatbot, ngl.']);
    expect(reddit.extract(byId('thing_t1_c2'), loc)!.communityId).toBe('r/Futurology');
  });

  it('x: the focal tweet collects up to six non-promoted replies, each capped at 300 characters', () => {
    loadFixture('x-thread.html');
    const loc = { hostname: 'x.com', href: 'https://x.com/ThreadBoi/status/1900000000000000000' };
    const focal = x.extract(byId('focal'), loc)!;
    expect(focal.communityId).toBe('x/communities/1500000000000000042');
    const replies = focal.replyTexts!;
    expect(replies).toHaveLength(MAX_REPLIES);
    expect(replies[0]).toBe('this is clearly written by chatgpt lol');
    expect(replies[1].length).toBe(MAX_REPLY_CHARS);
    expect(replies.some((r) => r.includes('Buy our thing'))).toBe(false);
    expect(replies.some((r) => r.includes('seventh'))).toBe(false);
    expect(x.extract(byId('r1'), loc)!.replyTexts).toBeUndefined();
  });

  it('x: the original fixture focal tweet sees its reply and the timeline gets none', () => {
    loadFixture('x.html');
    const status = { hostname: 'x.com', href: 'https://x.com/GrowthGuru/status/1800000000000000001' };
    expect(x.extract(byId('t1'), status)!.replyTexts).toEqual(['finally fixed the flaky test. it was a timezone. it is always a timezone.']);
    const home = { hostname: 'x.com', href: 'https://x.com/home' };
    expect(x.extract(byId('t1'), home)!.replyTexts).toBeUndefined();
  });

  it('linkedin: posts carry visible comments, and comment text stays out of the post text', () => {
    loadFixture('linkedin.html');
    const loc = { hostname: 'www.linkedin.com', href: 'https://www.linkedin.com/feed/' };
    const post = linkedin.extract(byId('li-3'), loc)!;
    expect(post.replyTexts).toEqual(['Fascinating — what sequencing depth did you use?']);
    expect(post.text).not.toContain('sequencing depth');
    expect(linkedin.extract(byId('li-1'), loc)!.replyTexts).toBeUndefined();
  });

  it('youtube: the watch page is a page item with its top-level comments as replies', () => {
    loadFixture('youtube.html');
    const loc = { hostname: 'www.youtube.com', href: 'https://www.youtube.com/watch?v=DDDDDDDDDDD' };
    const res = youtube.page!(document, loc)!;
    expect(res.root.tagName.toLowerCase()).toBe('ytd-watch-metadata');
    expect(res.item.kind).toBe('video');
    expect(res.item.title).toBe('How I fixed my 1972 bike carburetor');
    expect(res.item.text).toContain('Mikuni carb');
    expect(res.item.url).toBe('https://www.youtube.com/watch?v=DDDDDDDDDDD');
    expect(res.item.replyTexts).toEqual(['Great video! This really delves into the intricate tapestry of carburetor repair. Thanks for sharing!']);
    expect(youtube.page!(document, { hostname: 'www.youtube.com', href: 'https://www.youtube.com/' })).toBeNull();
  });
});
