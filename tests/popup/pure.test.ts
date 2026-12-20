import { describe, expect, it } from 'vitest';
import type { HiddenEntry } from '../../src/shared/types';
import { coverageFor, isRestrictedUrl, matchPattern, siteKey } from '../../src/popup/coverage';
import { buildBugUrl, buildFeedbackBatch, buildUrl, detectBrowser, MAX_ISSUE_URL } from '../../src/popup/issue';
import { detectOS, setupFor } from '../../src/popup/os';
import { originPattern } from '../../src/popup/coverage';

const ctx = { version: '0.1.0', mode: 'collapse', sensitivity: 'balanced', engine: 'auto', rules: 'r1' };

function entry(i: number, extra: Partial<HiddenEntry> = {}): HiddenEntry {
  return {
    hash: `h${i}`, kind: 'comment', domain: 'youtube.com', url: `https://www.youtube.com/watch?v=${i}`,
    title: `Secret title ${i}`, snippet: `private text ${i} from jane@example.com`, authorId: `UC${i}`,
    verdict: { isSlop: true, confidence: 0.876, reasonCode: 'template-opener', shortLabel: 'Generic AI template', layer: 1 },
    signals: ['template-opener', 'low-density'], ruleIds: ['pattern:delve'], ts: 1, ...extra,
  };
}

const payload = (url: string) => {
  const body = new URL(url).searchParams.get('report')!;
  return JSON.parse(/```json\n([\s\S]*?)\n```/.exec(body)![1]);
};

describe('issue URLs', () => {
  it('encodes with %20 and escapes reserved characters', () => {
    const u = buildUrl('https://x/new', [['title', 'a b&c=d#e'], ['empty', ''], ['none', undefined]]);
    expect(u).toBe('https://x/new?title=a%20b%26c%3Dd%23e');
  });

  it('builds a prefilled bug report', () => {
    const u = new URL(buildBugUrl('Popup stays blank\nafter update', '1. Open popup', { ...ctx, engine: 'ollama' }, { browser: 'Brave', os: 'mac' }));
    expect(u.origin + u.pathname).toBe('https://github.com/wweverma1/bravest/issues/new');
    expect(u.searchParams.get('template')).toBe('bug.yml');
    expect(u.searchParams.get('labels')).toBe('bug');
    expect(u.searchParams.get('title')).toBe('[Bug] Popup stays blank');
    expect(u.searchParams.get('details')).toBe('Popup stays blank\nafter update');
    expect(u.searchParams.get('steps')).toBe('1. Open popup');
    expect(u.searchParams.get('browser')).toBe('Brave');
    expect(u.searchParams.get('os')).toBe('macOS');
    expect(u.searchParams.get('engine')).toBe('Ollama');
    expect(u.searchParams.get('context')).toContain('Bravest v0.1.0');
  });

  it('leaves the engine empty when it is on auto', () => {
    const u = new URL(buildBugUrl('Broken', '', ctx));
    expect(u.searchParams.has('engine')).toBe(false);
    expect(u.searchParams.has('steps')).toBe(false);
  });

  it('trims long bug reports so the URL stays under the limit', () => {
    const url = buildBugUrl('€ & = #'.repeat(600), '€ & = #'.repeat(400), ctx);
    expect(url.length).toBeLessThanOrEqual(MAX_ISSUE_URL);
    expect(new URL(url).searchParams.get('details')!.length).toBeGreaterThan(100);
  });

  it('names the browser', () => {
    expect(detectBrowser({ brave: {}, userAgent: 'Chrome/120' })).toBe('Brave');
    expect(detectBrowser({ userAgent: 'Mozilla/5.0 Chrome/120 Safari/537 Edg/120' })).toBe('Edge');
    expect(detectBrowser({ userAgent: 'Mozilla/5.0 Gecko/20100101 Firefox/130' })).toBe('Firefox');
    expect(detectBrowser({ userAgent: 'Mozilla/5.0 Chrome/120 Safari/537' })).toBe('Chrome');
  });
});

describe('community feedback batch', () => {
  it('shares no text, titles or URLs by default', () => {
    const r = buildFeedbackBatch([entry(1, { decision: 'slop' }), entry(2)], { includeText: false, ctx });
    const u = new URL(r.url);
    expect(u.searchParams.get('template')).toBe('feedback-batch.yml');
    expect(u.searchParams.get('labels')).toBe('community-feedback');
    const decoded = decodeURIComponent(r.url);
    expect(decoded).not.toContain('jane');
    expect(decoded).not.toContain('Secret');
    expect(decoded).not.toContain('watch?v=');
    expect(payload(r.url)[0]).toEqual({
      domain: 'youtube.com', authorId: 'UC1', kind: 'comment', reasonCode: 'template-opener', confidence: 0.88,
      layer: 1, signals: ['template-opener', 'low-density'], ruleIds: ['pattern:delve'], decision: 'slop', hash: 'h1',
    });
    expect(r.json).not.toContain('jane');
  });

  it('includes snippets only when opted in', () => {
    const r = buildFeedbackBatch([entry(1)], { includeText: true, ctx });
    expect(payload(r.url)[0].snippet).toContain('private text 1');
    expect(payload(r.url)[0].title).toBe('Secret title 1');
  });

  it('truncates to fit the URL limit and keeps everything in the JSON copy', () => {
    const many = Array.from({ length: 120 }, (_, i) => entry(i));
    const r = buildFeedbackBatch(many, { includeText: false, ctx });
    expect(r.url.length).toBeLessThanOrEqual(MAX_ISSUE_URL);
    expect(r.dropped).toBeGreaterThan(0);
    expect(r.included + r.dropped).toBe(120);
    expect(payload(r.url)).toHaveLength(r.included);
    expect(JSON.parse(r.json)).toHaveLength(120);
    expect(new URL(r.url).searchParams.get('report')).toContain(`${r.dropped} more item(s) omitted`);
  });
});

describe('OS detection', () => {
  it('maps platforms to setup scripts', () => {
    expect(detectOS({ userAgentData: { platform: 'Windows' } })).toBe('windows');
    expect(detectOS({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5)' })).toBe('mac');
    expect(detectOS({ userAgentData: { platform: 'macOS' } })).toBe('mac');
    expect(detectOS({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toBe('linux');
    expect(detectOS({ userAgent: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)' })).toBe('linux');
    expect(detectOS({})).toBe('linux');
  });

  it('gives the right command and download per OS', () => {
    const w = setupFor('windows');
    expect(w.script).toBe('Bravest-LocalAI-Setup.bat');
    expect(w.downloadUrl).toBe('https://github.com/wweverma1/bravest/blob/main/scripts/Bravest-LocalAI-Setup.bat');
    expect(w.command).toBe('powershell -ExecutionPolicy Bypass -c "irm https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-windows.ps1 | iex"');
    expect(setupFor('mac').command).toBe('curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-mac.sh | bash');
    expect(setupFor('mac').script).toBe('setup-mac.sh');
    expect(setupFor('linux').command).toBe('curl -fsSL https://raw.githubusercontent.com/wweverma1/bravest/main/scripts/setup-linux.sh | bash');
  });
});

describe('coverage', () => {
  const matches = ['https://www.google.com/search*', 'https://medium.com/*', 'https://www.youtube.com/*'];

  it('matches Chrome match patterns', () => {
    expect(matchPattern('https://www.google.com/search*', 'https://www.google.com/search?q=x')).toBe(true);
    expect(matchPattern('https://www.google.com/search*', 'https://www.google.com/maps')).toBe(false);
    expect(matchPattern('https://medium.com/*', 'https://blog.medium.com/x')).toBe(false);
    expect(matchPattern('https://*.medium.com/*', 'https://blog.medium.com/x')).toBe(true);
    expect(matchPattern('<all_urls>', 'https://a.b/')).toBe(true);
  });

  it('classifies pages', () => {
    expect(coverageFor('chrome://settings', matches, true)).toBe('restricted');
    expect(coverageFor('https://chromewebstore.google.com/detail/x', matches, true)).toBe('restricted');
    expect(coverageFor('about:blank', matches, false)).toBe('restricted');
    expect(coverageFor('https://www.youtube.com/watch?v=1', matches, false)).toBe('static');
    expect(coverageFor('https://example.com/', matches, false)).toBe('none');
    expect(coverageFor('https://example.com/', matches, true)).toBe('all');
    expect(isRestrictedUrl(undefined)).toBe(true);
  });

  it('derives paused-site keys without www', () => {
    expect(siteKey('https://WWW.Reddit.com/r/x')).toBe('reddit.com');
    expect(siteKey(undefined)).toBeNull();
  });

  it('builds origin permission patterns', () => {
    expect(originPattern('https://api.groq.com/openai/v1')).toBe('https://api.groq.com/*');
    expect(originPattern('http://localhost:1234/v1')).toBe('http://localhost:1234/*');
    expect(originPattern('ftp://x')).toBeNull();
    expect(originPattern('nope')).toBeNull();
  });
});

describe('popup page activity', () => {
  it('says when the page is not being checked yet', async () => {
    const { pageCopy } = await import('../../src/popup/app');
    expect(pageCopy(null, false)).toBe('');
    expect(pageCopy(null, true)).toBe('Reload this page to start checking.');
    expect(pageCopy({ checked: 0, asked: 0, hidden: 0, last: null }, true)).toBe('Watching. Scroll to load posts.');
    expect(pageCopy({ checked: 1, asked: 0, hidden: 0, last: null }, true)).toBe('Checked 1 post here');
    expect(pageCopy({ checked: 48, asked: 0, hidden: 0, last: null }, true)).toBe('Checked 48 posts here');
  });

  it('shows the last AI check and how long it took', async () => {
    const { aiCopy, fmtSeconds } = await import('../../src/popup/app');
    expect(fmtSeconds(40)).toBe('0.1s');
    expect(fmtSeconds(3000)).toBe('3s');
    expect(fmtSeconds(1440)).toBe('1.4s');
    expect(fmtSeconds(12600)).toBe('13s');
    expect(aiCopy('ollama', null, { checked: 9, asked: 2, hidden: 0, last: null }).text).toBe('AI is reading a post…');
    expect(aiCopy('ollama', null, { checked: 9, asked: 2, hidden: 0, last: { text: 'The whole school saw it happen', ms: 3000, slop: false } }))
      .toMatchObject({ text: 'Last checked', time: '3s', sub: '“The whole school saw it happen”' });
    const long = aiCopy('ollama', null, { checked: 9, asked: 2, hidden: 0, last: { text: 'word '.repeat(60), ms: 1400, slop: false } });
    expect(long.time).toBe('1.4s');
    expect(long.sub!.length).toBeLessThanOrEqual(114);
    expect(long.sub!.endsWith('…”')).toBe(true);
    expect(aiCopy('layer1', null, { checked: 9, asked: 0, hidden: 0, last: null }).text).toBe('Basic shield');
  });
});
