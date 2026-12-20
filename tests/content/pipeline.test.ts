import { beforeEach, describe, expect, it } from 'vitest';
import { linkedin } from '../../src/adapters/linkedin';
import { hashItem } from '../../src/filters/hash';
import { scoreItem, toVerdict } from '../../src/filters/layer1';
import { loadBundledRules } from '../../src/filters/rules';
import { SENSITIVITY_THRESHOLD } from '../../src/shared/types';
import { stubParts } from '../../src/content/treatment';
import { loadFixture } from '../adapters/load';
import { FakeIO, defaultHandler, installChrome, lastIO, makeRuntime, sent, settings, settle } from './harness';

beforeEach(() => {
  FakeIO.instances = [];
});

describe('end to end with the real filters', () => {
  it('runs a LinkedIn fixture through real hash, Layer 1 and treatment', async () => {
    loadFixture('linkedin.html');
    const spy = installChrome(defaultHandler());
    const rules = loadBundledRules();
    const rt = makeRuntime(settings(), {
      adapter: linkedin,
      hashItem,
      scoreItem,
      toVerdict,
      rules,
      hostname: 'www.linkedin.com',
      engineOverrides: {
        IO: FakeIO as unknown as typeof IntersectionObserver,
        raf: (cb) => setTimeout(cb, 0),
        location: { hostname: 'www.linkedin.com', href: 'https://www.linkedin.com/feed/', pathname: '/feed/' },
        debounceMs: 0,
        logFlushMs: 0,
      },
    });
    rt.start();
    lastIO().fire();
    await settle(10);
    const gets = sent(spy, 'cache-get') as { hashes: string[] }[];
    expect(gets).toHaveLength(1);
    expect(gets[0].hashes.every((h) => /^[0-9a-f]{16}$/.test(h))).toBe(true);
    const post = document.getElementById('li-1')!;
    const item = linkedin.extract(post, { hostname: 'www.linkedin.com', href: 'https://www.linkedin.com/feed/' })!;
    const heur = scoreItem({ ...item, hash: 'x' }, { rules, blockedDomains: [], blockedAuthors: [] });
    expect(heur.decisive).toBe(true);
    const rec = rt.treatments.list().find((r) => r.el === post)!;
    expect(rec).toBeDefined();
    expect(rec.verdict.isSlop).toBe(true);
    expect(rec.verdict.reasonCode).toBe('ai-label');
    const { text } = stubParts(post.previousElementSibling!);
    expect(text).toContain('labelled as made with AI');
    expect(stubParts(post.previousElementSibling!).buttons.map((b) => b.textContent)).toEqual(['Show']);
    expect(SENSITIVITY_THRESHOLD.balanced.slop).toBeGreaterThan(0);
    const research = document.getElementById('li-3')!;
    expect(rt.treatments.forElement(research)).toBeUndefined();
  });
});
