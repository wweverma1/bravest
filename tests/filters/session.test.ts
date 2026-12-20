import { formatSimhash, hamming, parseSimhash, SessionTemplateIndex, simhash64, skeletonOf } from '../../src/filters/session';

describe('skeletonOf', () => {
  it('maps each line to a shape token and collapses blank runs', () => {
    const raw = 'Here is what I learned:\n\n\n💡 Listen more\n🔥 Own mistakes\n- a bullet\n1. numbered\n\nShort close\n' + 'x'.repeat(80) + '\n' + 'y'.repeat(200) + '\n\n';
    expect(skeletonOf(raw)).toBe('H_EEBB_sml');
  });

  it('treats questions as hooks and handles CRLF and empty input', () => {
    expect(skeletonOf('Agree?\r\nnope')).toBe('Hs');
    expect(skeletonOf('')).toBe('');
    expect(skeletonOf('\n\n\n')).toBe('');
  });
});

describe('simhash64 and hamming', () => {
  it('is deterministic, 64-bit and zero for identical skeletons', () => {
    const a = simhash64([...'s_EEEE_s_H']);
    expect(a).toBe(simhash64([...'s_EEEE_s_H']));
    expect(a >= 0n && a < 1n << 64n).toBe(true);
    expect(hamming(a, a)).toBe(0);
  });

  it('separates structurally different skeletons', () => {
    expect(hamming(simhash64([...'s_EEEE_s_H']), simhash64([...'H_BBBB_H']))).toBeGreaterThan(10);
    expect(hamming(simhash64([...'m_m_m_m']), simhash64([...'s_EEEE_s_H']))).toBeGreaterThan(10);
  });

  it('counts differing bits across both halves', () => {
    expect(hamming(0n, 0xffffffffffffffffn)).toBe(64);
    expect(hamming(1n, 1n << 63n)).toBe(2);
    expect(simhash64([])).toBe(0n);
  });

  it('round-trips through hex', () => {
    const h = simhash64([...'H_BBBB_H']);
    expect(parseSimhash(formatSimhash(h))).toBe(h);
    expect(formatSimhash(h)).toMatch(/^[0-9a-f]{16}$/);
    expect(parseSimhash('xyz')).toBeNull();
    expect(parseSimhash('0123456789abcde')).toBeNull();
  });
});

describe('SessionTemplateIndex', () => {
  const h = simhash64([...'s_EEEE_s_H']);

  it('counts near matches and distinct authors', () => {
    const idx = new SessionTemplateIndex();
    idx.observe(h, 'li:a');
    idx.observe(h, 'li:b');
    idx.observe(h ^ 1n, 'li:c');
    idx.observe(h ^ 0xffn, 'li:d');
    expect(idx.near(h)).toEqual({ count: 3, distinctAuthors: 3 });
    expect(idx.near(h, 0)).toEqual({ count: 2, distinctAuthors: 2 });
  });

  it('dedupes repeat observations of the same hash and author', () => {
    const idx = new SessionTemplateIndex();
    for (let i = 0; i < 5; i++) idx.observe(h, 'li:a');
    expect(idx.size).toBe(1);
    expect(idx.near(h)).toEqual({ count: 1, distinctAuthors: 1 });
    expect(idx.has(h, 'li:a')).toBe(true);
  });

  it('can exclude the querying item itself', () => {
    const idx = new SessionTemplateIndex();
    idx.observe(h, 'li:a');
    idx.observe(h, 'li:b');
    expect(idx.near(h, 3, 'li:a')).toEqual({ count: 1, distinctAuthors: 1 });
  });

  it('does not count unknown authors as distinct', () => {
    const idx = new SessionTemplateIndex();
    idx.observe(h, undefined);
    idx.observe(h ^ 2n, undefined);
    expect(idx.near(h)).toEqual({ count: 2, distinctAuthors: 0 });
  });

  it('evicts least recently used entries beyond capacity', () => {
    const idx = new SessionTemplateIndex(3);
    idx.observe(1n, 'a');
    idx.observe(2n, 'b');
    idx.observe(3n, 'c');
    idx.observe(1n, 'a');
    idx.observe(4n, 'd');
    expect(idx.size).toBe(3);
    expect(idx.has(1n, 'a')).toBe(true);
    expect(idx.has(2n, 'b')).toBe(false);
  });

  it('answers a near query over a full index quickly', () => {
    const idx = new SessionTemplateIndex();
    for (let i = 0; i < 2000; i++) idx.observe(BigInt(i) * 0x9e3779b97f4a7c15n & 0xffffffffffffffffn, `a${i}`);
    const t0 = performance.now();
    for (let i = 0; i < 100; i++) idx.near(h);
    expect((performance.now() - t0) / 100).toBeLessThan(2);
  });
});
