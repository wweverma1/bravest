import { describe, expect, it, vi } from 'vitest';
import { canSendToJudge, createRegistry } from '../../src/judges/registry';
import { DEFAULT_SETTINGS } from '../../src/shared/settings';
import type { OffscreenTransport } from '../../src/judges/offscreen-protocol';
import type { Settings, SlopJudge } from '../../src/shared/types';
import { json, mockFetch } from '../helpers/judge-fixtures';

const settings = (over: Partial<Settings> = {}): Settings => ({ ...structuredClone(DEFAULT_SETTINGS), ...over });

const ollamaUp = {
  'http://localhost:11434/api/tags': () => json({ models: [{ name: 'qwen3:1.7b' }] }),
  'POST http://localhost:11434/api/show': () => json({ capabilities: ['completion'] }),
};
const llamaUp = {
  'http://localhost:8080/health': () => json({ status: 'ok' }),
  'http://localhost:8080/props': () => json({ total_slots: 1, build_info: 'b1' }),
  'http://localhost:8080/v1/models': () => json({ object: 'list', data: [{ id: 'm', owned_by: 'llamacpp' }] }),
};

function offscreen(nano: 'available' | 'unavailable' | 'downloadable'): OffscreenTransport {
  return (async (req: { op: string }) => {
    if (req.op === 'nano-status')
      return { status: nano === 'available' ? { state: 'ready' } : { state: 'unavailable', detail: nano }, multimodal: false };
    if (req.op === 'tf-status') return { state: 'unavailable', detail: 'not bundled' };
    return null;
  }) as OffscreenTransport;
}

describe('registry auto resolution', () => {
  it('prefers nano, then llama.cpp, then ollama', async () => {
    const s = settings();
    const r1 = createRegistry({ getSettings: async () => s, offscreen: offscreen('available'), fetchImpl: mockFetch({ ...ollamaUp, ...llamaUp }) });
    expect((await r1.resolve())?.id).toBe('nano');
    const r2 = createRegistry({ getSettings: async () => s, offscreen: offscreen('unavailable'), fetchImpl: mockFetch({ ...ollamaUp, ...llamaUp }) });
    expect((await r2.resolve())?.id).toBe('llamacpp');
    const r3 = createRegistry({ getSettings: async () => s, offscreen: offscreen('downloadable'), fetchImpl: mockFetch(ollamaUp) });
    expect((await r3.resolve())?.id).toBe('ollama');
    const r4 = createRegistry({ getSettings: async () => s, offscreen: null, fetchImpl: mockFetch({}) });
    expect(await r4.resolve()).toBeNull();
    expect((await r4.overview()).active).toBe('layer1');
  });

  it('never picks BYOK automatically', async () => {
    const s = settings({ byok: { baseUrl: 'https://api.example.com/v1', apiKey: 'sk-xxxxxxxxxxxx', model: 'm', inputPricePerMTok: 0, outputPricePerMTok: 0, dailyBudgetUsd: 0 } });
    const f = mockFetch({ 'https://api.example.com/v1/models': () => json({ data: [] }) });
    const r = createRegistry({ getSettings: async () => s, offscreen: null, fetchImpl: f, hasOrigin: async () => true });
    expect(await r.resolve()).toBeNull();
    const o = await r.overview();
    expect(o.statuses.byok?.state).toBe('ready');
    expect(o.active).toBe('layer1');
  });

  it('uses BYOK only when explicitly selected', async () => {
    const s = settings({ engine: 'byok', byok: { baseUrl: 'https://api.example.com/v1', apiKey: 'sk-xxxxxxxxxxxx', model: 'm', inputPricePerMTok: 0, outputPricePerMTok: 0, dailyBudgetUsd: 0 } });
    const f = mockFetch({ 'https://api.example.com/v1/models': () => json({ data: [] }) });
    const r = createRegistry({ getSettings: async () => s, offscreen: null, fetchImpl: f, hasOrigin: async () => true });
    expect((await r.resolve())?.id).toBe('byok');
  });

  it('falls back to layer1 when the selected engine is down', async () => {
    const s = settings({ engine: 'ollama' });
    const r = createRegistry({ getSettings: async () => s, offscreen: null, fetchImpl: mockFetch({}) });
    expect(await r.resolve()).toBeNull();
  });

  it('caches statuses for the TTL and refreshes after invalidate', async () => {
    let t = 0;
    const f = mockFetch(ollamaUp);
    const s = settings({ engine: 'ollama' });
    const r = createRegistry({ getSettings: async () => s, offscreen: null, fetchImpl: f, now: () => t });
    await r.resolve();
    await r.resolve();
    const tagCalls = () => f.mock.calls.filter((c) => String(c[0]).endsWith('/api/tags')).length;
    expect(tagCalls()).toBe(1);
    t = 31_000;
    await r.resolve();
    expect(tagCalls()).toBe(2);
    r.invalidate();
    await r.resolve();
    expect(tagCalls()).toBe(3);
  });

  it('lists ollama models', async () => {
    const r = createRegistry({ getSettings: async () => settings(), offscreen: null, fetchImpl: mockFetch(ollamaUp) });
    expect(await r.ollamaModels()).toEqual(['qwen3:1.7b']);
  });

  it('engine-test on ollama performs a real POST', async () => {
    const f = mockFetch({ ...ollamaUp, 'POST http://localhost:11434/api/chat': () => json({}, 403) });
    const r = createRegistry({ getSettings: async () => settings(), offscreen: null, fetchImpl: f });
    expect((await r.test('ollama')).state).toBe('error');
  });
});

describe('sensitive gating', () => {
  const remote = { id: 'byok', remote: true } as SlopJudge;
  const local = { id: 'ollama', remote: false } as SlopJudge;
  const s = settings();

  it('blocks remote judges on sensitive domains and subdomains', () => {
    expect(canSendToJudge(remote, { domain: 'mail.google.com' }, s)).toBe(false);
    expect(canSendToJudge(remote, { domain: 'acme.slack.com' }, s)).toBe(false);
    expect(canSendToJudge(remote, { domain: 'reddit.com', linkDomain: 'docs.google.com' }, s)).toBe(false);
    expect(canSendToJudge(remote, { domain: 'www.reddit.com' }, s)).toBe(true);
  });

  it('always allows local judges', () => {
    expect(canSendToJudge(local, { domain: 'mail.google.com' }, s)).toBe(true);
  });

  it('does not instantiate judges for layer1', () => {
    const r = createRegistry({ getSettings: async () => s, offscreen: null, fetchImpl: vi.fn() });
    expect(r.judgeFor('layer1', s)).toBeNull();
  });
});
