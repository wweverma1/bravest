import bundled from '../../src/generated/rules.json';
import { isFastOnAdversarialInput, isSafeRegexSource, loadBundledRules, validateRules } from '../../src/filters/rules';
import type { CompiledRules } from '../../src/shared/types';

const base = (): CompiledRules => ({
  version: '2026.12.20-test',
  domains: ['contentfarm.example'],
  authors: [{ platform: 'youtube', id: '@someone' }],
  patterns: [{ id: 'p1', source: '\\bdelve into\\b', flags: 'i', weight: 0.1, code: 'template-opener', label: 'Generic AI template' }],
});

describe('bundled rules', () => {
  it('compiled YAML passes the remote validator unchanged', () => {
    const validated = validateRules(bundled);
    expect(validated).not.toBeNull();
    expect(validated!.patterns.length).toBe((bundled as CompiledRules).patterns.length);
    expect(validated!.domains.length).toBe((bundled as CompiledRules).domains.length);
  });

  it('loadBundledRules returns a usable rule set', () => {
    const rules = loadBundledRules();
    expect(rules.version).toMatch(/^\d{4}\.\d{1,2}\.\d{1,2}-[0-9a-f]{8}$/);
    expect(rules.patterns.length).toBeGreaterThan(50);
    for (const p of rules.patterns) expect(p.weight).toBeLessThanOrEqual(0.5);
  });
});

describe('validateRules', () => {
  it('accepts a well-formed payload', () => {
    expect(validateRules(base())).toEqual(base());
  });

  it.each([
    ['not an object', 42],
    ['missing arrays', { version: 'x' }],
    ['bare TLD domain', { ...base(), domains: ['com'] }],
    ['IP domain', { ...base(), domains: ['10.0.0.1'] }],
    ['wildcard domain', { ...base(), domains: ['*.example.com'] }],
    ['weight above cap', { ...base(), patterns: [{ ...base().patterns[0], weight: 0.9 }] }],
    ['global flag', { ...base(), patterns: [{ ...base().patterns[0], flags: 'gi' }] }],
    ['unknown code', { ...base(), patterns: [{ ...base().patterns[0], code: 'rule-domain' }] }],
    ['label too long', { ...base(), patterns: [{ ...base().patterns[0], label: 'x'.repeat(40) }] }],
    ['invalid regex', { ...base(), patterns: [{ ...base().patterns[0], source: '([a-z' }] }],
    ['regex too long', { ...base(), patterns: [{ ...base().patterns[0], source: 'a'.repeat(301) }] }],
    ['duplicate pattern ids', { ...base(), patterns: [base().patterns[0], base().patterns[0]] }],
    ['too many patterns', { ...base(), patterns: Array.from({ length: 501 }, (_, i) => ({ ...base().patterns[0], id: `p${i}` })) }],
  ])('rejects %s', (_name, payload) => {
    expect(validateRules(payload)).toBeNull();
  });

  it('drops unknown fields', () => {
    const v = validateRules({ ...base(), extra: 'x', patterns: [{ ...base().patterns[0], evil: true }] });
    expect(v).not.toBeNull();
    expect(Object.keys(v!)).toEqual(['version', 'domains', 'authors', 'patterns']);
    expect(Object.keys(v!.patterns[0])).not.toContain('evil');
  });
});

describe('isSafeRegexSource (ReDoS screen)', () => {
  it.each(['(a+)+$', '(a|a)*', '(.*)*', '(?:\\w+\\s?)+$', '(x+x+)+y', '([a-z]+)*\\d', '(a{1,})+', '(\\d+|\\w+)+', '(.*a){20}.*.*.*', '(a)\\1'])(
    'rejects %s',
    (src) => {
      expect(isSafeRegexSource(src)).toBe(false);
    },
  );

  it.each(['\\bdelve into\\b', "\\bin today'?s (?:fast[- ]paced|digital) world", '(?:\\w+ )?guide', '^\\s*agree\\s*\\?+$', '[(a+)+]'])(
    'accepts %s',
    (src) => {
      expect(isSafeRegexSource(src)).toBe(true);
    },
  );

  it('accepted patterns run fast on adversarial input', () => {
    const rules = loadBundledRules();
    const evil = 'a'.repeat(5000) + '!' + ' '.repeat(2000) + 'x';
    const t0 = performance.now();
    for (const p of rules.patterns) new RegExp(p.source, p.flags).test(evil);
    expect(performance.now() - t0).toBeLessThan(200);
  });
});

describe('ReDoS hardening', () => {
  it.each(['a*a*a*a*a*a*a*a*a*b', '\\s*\\s*x', '\\w+\\w+\\w+!', 'a+b+c+d+e+f+g+'])('static screen rejects %s', (src) => {
    expect(isSafeRegexSource(src)).toBe(false);
  });

  it('timed probe rejects a polynomial pattern the static screen misses', () => {
    const src = '\\s*(?:x)?\\s*(?:y)?\\s*$';
    expect(isSafeRegexSource(src)).toBe(true);
    expect(isFastOnAdversarialInput(new RegExp(src), src)).toBe(false);
    expect(validateRules({ ...base(), patterns: [{ ...base().patterns[0], source: src }] })).toBeNull();
  });

  it('timed probe accepts ordinary patterns', () => {
    expect(isFastOnAdversarialInput(/\bdelve into\b/i, '\\bdelve into\\b')).toBe(true);
  });

  it('no single remote pattern can reach the Strict slop threshold', () => {
    expect(validateRules({ ...base(), patterns: [{ ...base().patterns[0], weight: 0.55 }] })).toBeNull();
    expect(validateRules({ ...base(), patterns: [{ ...base().patterns[0], weight: 0.5 }] })).not.toBeNull();
  });
});
