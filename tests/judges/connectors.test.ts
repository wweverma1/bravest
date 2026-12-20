import { describe, expect, it } from 'vitest';
import { createLmStudioJudge, LMSTUDIO_CORS_FIX, pickLmStudioModel, probeLmStudio } from '../../src/judges/lmstudio';
import { detectOs, detectProviders, ollamaOriginsCommand } from '../../src/judges/detect';
import { json, makeInput, mockFetch } from '../helpers/judge-fixtures';

const LM = 'http://localhost:1234';
const O = 'http://localhost:11434';
const L = 'http://localhost:8080';
const GOOD = { isSlop: true, confidence: 0.9, reasonCode: 'template-opener', shortLabel: 'Generic AI template' };
const mac = { userAgentData: { platform: 'macOS' } };

describe('LM Studio connector', () => {
  it('prefers loaded models in the Ollama family order, skipping embeddings', () => {
    expect(pickLmStudioModel([{ id: 'qwen/qwen3-4b', loaded: false }, { id: 'google/gemma-3-4b', loaded: true }])).toBe('google/gemma-3-4b');
    expect(pickLmStudioModel([{ id: 'mistral-7b', loaded: false }, { id: 'qwen3-1.7b', loaded: false }])).toBe('qwen3-1.7b');
    expect(pickLmStudioModel([{ id: 'llama-3.2-3b', loaded: true }, { id: 'qwen3-4b', loaded: false }])).toBe('llama-3.2-3b');
    expect(pickLmStudioModel([])).toBeNull();
  });

  it('reads /api/v0/models and judges via the OpenAI-compatible endpoint without a key', async () => {
    let req: any;
    const f = mockFetch({
      [`${LM}/api/v0/models`]: () => json({ data: [{ id: 'text-embedding-nomic', type: 'embeddings', state: 'loaded' }, { id: 'qwen/qwen3-4b', type: 'llm', state: 'loaded' }] }),
      [`POST ${LM}/v1/chat/completions`]: (r) => {
        req = r;
        return json({ choices: [{ message: { content: JSON.stringify(GOOD) } }] });
      },
    });
    const j = createLmStudioJudge({}, f);
    expect(await j.status()).toEqual({ state: 'ready', model: 'qwen/qwen3-4b' });
    const v = await j.judge(makeInput());
    expect(v).toMatchObject({ isSlop: true, engine: 'lmstudio' });
    expect(req.json.model).toBe('qwen/qwen3-4b');
    expect((req.headers ?? {}).Authorization).toBeUndefined();
  });

  it('falls back to /v1/models on older builds', async () => {
    const f = mockFetch({
      [`${LM}/api/v0/models`]: () => json({ error: 'nope' }, 404),
      [`${LM}/v1/models`]: () => json({ data: [{ id: 'gemma-3-4b-it' }] }),
    });
    expect(await probeLmStudio(f)).toMatchObject({ kind: 'ready', model: 'gemma-3-4b-it' });
  });

  it('reports cors-blocked with the fix when the port answers opaquely', async () => {
    const f = async (_url: string, init: RequestInit = {}) => {
      if (init.mode === 'no-cors') return new Response(null, { status: 200 });
      throw new TypeError('Failed to fetch');
    };
    expect(await createLmStudioJudge({}, f).status()).toEqual({ state: 'error', detail: `cors-blocked: ${LMSTUDIO_CORS_FIX}` });
    expect((await createLmStudioJudge({}, mockFetch({})).status()).state).toBe('unavailable');
  });
});

describe('provider auto-detect', () => {
  it('detects the host OS', () => {
    expect(detectOs(mac)).toBe('mac');
    expect(detectOs({ platform: 'Win32' })).toBe('windows');
    expect(detectOs({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toBe('linux');
    expect(detectOs({})).toBe('other');
    expect(ollamaOriginsCommand('mac')).toMatch(/^launchctl setenv OLLAMA_ORIGINS/);
    expect(ollamaOriginsCommand('windows')).toMatch(/^setx OLLAMA_ORIGINS/);
  });

  it('orders Chrome AI first, then ready local servers, then fixable ones, then cloud', async () => {
    const f = mockFetch({
      [`${O}/api/tags`]: () => json({ error: 'forbidden' }, 403),
      [`${L}/health`]: () => json({ status: 'ok' }),
      [`${L}/props`]: () => json({ total_slots: 1, build_info: 'b1', model_path: '/m/qwen3-4b.gguf' }),
      [`${L}/v1/models`]: () => json({ object: 'list', data: [{ id: 'qwen3-4b.gguf', owned_by: 'llamacpp' }] }),
      [`${LM}/api/v0/models`]: () => json({ data: [{ id: 'qwen3-4b', state: 'loaded' }] }),
    });
    const r = await detectProviders({
      fetchImpl: f,
      nav: mac,
      now: () => 7,
      nanoStatus: async () => ({ state: 'unavailable', detail: 'downloadable: Gemini Nano can be downloaded' }),
    });
    expect(r.os).toBe('mac');
    expect(r.options.map((o) => `${o.provider}:${o.state}`)).toEqual(['nano:fixable', 'llamacpp:ready', 'lmstudio:ready', 'ollama:fixable', 'openrouter:install']);
    expect(r.options[0].action).toBe('nano-download');
    expect(r.options[3].command).toMatch(/launchctl setenv OLLAMA_ORIGINS/);
    expect(r.checkedAt).toBe(7);
  });

  it('suggests installs for the OS when nothing local is ready, and times out slow probes', async () => {
    const hang = () => new Promise<Response>(() => undefined);
    const f = async (url: string) => {
      if (url.startsWith(O)) return hang();
      throw new TypeError('Failed to fetch');
    };
    const started = Date.now();
    const r = await detectProviders({ fetchImpl: f as any, nav: mac, timeoutMs: 50, nanoStatus: () => new Promise(() => undefined) });
    expect(Date.now() - started).toBeLessThan(1500);
    expect(r.options.map((o) => `${o.provider}:${o.state}`)).toEqual(['ollama:install', 'lmstudio:install', 'openrouter:install']);
    expect(r.options[0].url).toBe('https://ollama.com/download/mac');
  });

  it('reports a ready Ollama with its auto-picked model and an empty Ollama as fixable', async () => {
    const ready = await detectProviders({
      fetchImpl: mockFetch({ [`${O}/api/tags`]: () => json({ models: [{ name: 'llama3.2:3b' }, { name: 'qwen3:4b' }] }) }),
      nav: { platform: 'Win32' },
    });
    expect(ready.options[0]).toMatchObject({ provider: 'ollama', state: 'ready', model: 'qwen3:4b' });
    expect(ready.options.some((o) => o.state === 'install' && o.provider !== 'openrouter')).toBe(false);
    const empty = await detectProviders({ fetchImpl: mockFetch({ [`${O}/api/tags`]: () => json({ models: [] }) }), nav: { platform: 'Win32' } });
    expect(empty.options[0]).toMatchObject({ provider: 'ollama', state: 'fixable', command: 'ollama pull qwen3:1.7b' });
  });
});
