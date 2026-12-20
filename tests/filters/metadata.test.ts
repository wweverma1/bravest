import { CONTENT_CREDENTIALS, detectAiLabels, isAiLabel, videoVoiceoverMarkers } from '../../src/filters/metadata';

function html(markup: string): Element {
  const root = document.createElement('div');
  root.innerHTML = markup;
  return root;
}

describe('isAiLabel', () => {
  it.each(['Made with AI', 'AI info', 'AI-generated', 'Altered or synthetic content', 'AI generated content', 'Creator labeled as AI-generated', ' made with ai · '])(
    'matches badge %s',
    (s) => {
      expect(isAiLabel(s)).toBe(true);
    },
  );

  it.each([
    'This photo was not made with AI, I shot it on film',
    'Why AI-generated content is ruining search results and what to do about it',
    'AI',
    '',
    'Content Credentials',
    'Made with love',
  ])('does not match body text or unrelated strings: %s', (s) => {
    expect(isAiLabel(s)).toBe(false);
  });
});

describe('detectAiLabels', () => {
  it('finds Meta-style badge text', () => {
    const el = html('<article><p>Sunset at the lake</p><span><button>AI info</button></span></article>');
    expect(detectAiLabels(el)).toEqual(['AI info']);
  });

  it('finds aria-label badges', () => {
    const el = html('<div><a aria-label="Made with AI" href="#"><svg></svg></a><p>Look at this</p></div>');
    expect(detectAiLabels(el)).toContain('Made with AI');
  });

  it('finds YouTube altered-content disclosure', () => {
    const el = html('<div><div><span>How this content was made</span><span>Altered or synthetic content</span></div></div>');
    expect(detectAiLabels(el)).toContain('Altered or synthetic content');
  });

  it('ignores posts that merely discuss AI-generated content', () => {
    const el = html('<article><p>AI-generated content is everywhere now and I am tired of it. Made with AI, sold as art.</p></article>');
    expect(detectAiLabels(el)).toEqual([]);
  });

  it('reports C2PA as Content Credentials, not as an AI label', () => {
    const el = html('<figure><img src="/p.jpg" alt="Photo" data-c2pa-manifest="urn:c2pa:123"></figure>');
    const labels = detectAiLabels(el);
    expect(labels).toEqual([CONTENT_CREDENTIALS]);
    expect(labels.some(isAiLabel)).toBe(false);
  });

  it('marks C2PA with an AI digital source type as AI-generated', () => {
    const el = html('<img src="/p.jpg" data-c2pa="digitalSourceType: trainedAlgorithmicMedia">');
    expect(detectAiLabels(el)).toContain('AI-generated (Content Credentials)');
  });
});

describe('videoVoiceoverMarkers', () => {
  it('detects narration and compilation markers', () => {
    expect(videoVoiceoverMarkers('r/AITA for refusing to pay | Reddit Stories')).toContain('Reddit story narration');
    expect(videoVoiceoverMarkers('3 hours of scary stories for sleep')).toContain('Sleep-story compilation');
  });

  it('returns nothing for ordinary titles', () => {
    expect(videoVoiceoverMarkers('Postgres indexes explained with real query plans')).toEqual([]);
  });
});
