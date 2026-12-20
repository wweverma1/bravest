import { describe, expect, it } from 'vitest';
import { createOllamaJudge, OLLAMA_ORIGINS_HINT } from '../../src/judges/ollama';
import { createLlamaCppJudge, identify } from '../../src/judges/llama-cpp';
import { createOpenAiCompatJudge, originPattern } from '../../src/judges/openai-compat';
import { redact } from '../../src/judges/http';
import { json, makeInput, mockFetch } from '../helpers/judge-fixtures';

const GOOD = { isSlop: true, confidence: 0.9, reasonCode: 'template-opener', shortLabel: 'Generic AI template' };
const O = 'http://localhost:11434';
const L = 'http://localhost:8080';

describe('ollama judge', () => {
  it('is unavailable when nothing listens', async () => {
    const j = createOllamaJudge({ baseUrl: O, model: 'qwen3:1.7b' }, mockFetch({}));
    expect((await j.status()).state).toBe('unavailable');
  });

  it('reports a 403 with the OLLAMA_ORIGINS hint', async () => {
    const j = createOllamaJudge({ baseUrl: O, model: 'm' }, mockFetch({ [`${O}/api/tags`]: () => json({ error: 'forbidden' }, 403) }));
    expect(await j.status()).toEqual({ state: 'error', detail: OLLAMA_ORIGINS_HINT });
  });

  it('detects installed models and auto-picks a preferred one when the configured model is missing', async () => {
    const f = mockFetch({
      [`${O}/api/tags`]: () => json({ models: [{ name: 'llama3.2:3b' }, { name: 'gemma3:4b' }] }),
      [`POST ${O}/api/show`]: () => json({ capabilities: ['completion', 'vision'] }),
    });
    const j = createOllamaJudge({ baseUrl: O + '/', model: 'qwen3:1.7b' }, f);
    const s = await j.status();
    expect(s).toMatchObject({ state: 'ready', model: 'gemma3:4b' });
    expect(s.detail).toMatch(/qwen3:1.7b not installed; auto-picked gemma3:4b/);
    expect(await j.models()).toEqual(['llama3.2:3b', 'gemma3:4b']);
    expect(j.multimodal).toBe(true);
  });

  it('matches model names ignoring :latest', async () => {
    const f = mockFetch({
      [`${O}/api/tags`]: () => json({ models: [{ name: 'a:1b' }, { name: 'phi4:latest' }] }),
      [`POST ${O}/api/show`]: () => json({ capabilities: ['completion'] }),
    });
    expect(await createOllamaJudge({ baseUrl: O, model: 'phi4' }, f).status()).toMatchObject({ state: 'ready', model: 'phi4:latest' });
  });

  it('is unavailable when no models are pulled', async () => {
    const j = createOllamaJudge({ baseUrl: O, model: 'm' }, mockFetch({ [`${O}/api/tags`]: () => json({ models: [] }) }));
    expect((await j.status()).state).toBe('unavailable');
  });

  it('rejects a non-Ollama server on the port', async () => {
    const j = createOllamaJudge({ baseUrl: O, model: 'm' }, mockFetch({ [`${O}/api/tags`]: () => json({ hello: 'world' }) }));
    expect((await j.status()).state).toBe('unavailable');
  });

  it('sends schema format, think:false, low temperature and parses the verdict', async () => {
    let body: any;
    const f = mockFetch({
      [`${O}/api/tags`]: () => json({ models: [{ name: 'qwen3:1.7b' }] }),
      [`POST ${O}/api/show`]: () => json({ capabilities: ['completion'] }),
      [`POST ${O}/api/chat`]: (r) => {
        body = r.json;
        return json({ message: { role: 'assistant', content: JSON.stringify(GOOD) }, done: true });
      },
    });
    const j = createOllamaJudge({ baseUrl: O, model: 'qwen3:1.7b' }, f);
    const v = await j.judge(makeInput({ images: ['data:image/jpeg;base64,QUFB'] }));
    expect(v).toMatchObject({ isSlop: true, engine: 'ollama', layer: 2 });
    expect(body.format.required).toContain('isSlop');
    expect(body.think).toBe(false);
    expect(body.stream).toBe(false);
    expect(body.options.temperature).toBe(0);
    expect(body.keep_alive).toBeTruthy();
    expect(body.messages[1].images).toBeUndefined();
  });

  it('retries without think on HTTP 400 and returns null on garbage output', async () => {
    const bodies: any[] = [];
    const f = mockFetch({
      [`${O}/api/tags`]: () => json({ models: [{ name: 'm:1' }] }),
      [`POST ${O}/api/show`]: () => json({}),
      [`POST ${O}/api/chat`]: (r) => {
        bodies.push(r.json);
        if ('think' in r.json) return json({ error: 'does not support thinking' }, 400);
        return json({ message: { content: 'lol no json' } });
      },
    });
    const v = await createOllamaJudge({ baseUrl: O, model: 'm:1' }, f).judge(makeInput());
    expect(v).toBeNull();
    expect(bodies).toHaveLength(2);
    expect('think' in bodies[1]).toBe(false);
  });

  it('deepTest surfaces a 403 on POST even when tags works', async () => {
    const f = mockFetch({
      [`${O}/api/tags`]: () => json({ models: [{ name: 'm:1' }] }),
      [`POST ${O}/api/show`]: () => json({}),
      [`POST ${O}/api/chat`]: () => json({}, 403),
    });
    expect(await createOllamaJudge({ baseUrl: O, model: 'm:1' }, f).deepTest()).toEqual({ state: 'error', detail: OLLAMA_ORIGINS_HINT });
  });

  it('aborts via AbortSignal', async () => {
    const f = mockFetch({
      [`${O}/api/tags`]: () => json({ models: [{ name: 'm:1' }] }),
      [`POST ${O}/api/show`]: () => json({}),
      [`POST ${O}/api/chat`]: (r) =>
        new Promise((_, reject) => r.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    });
    const ctrl = new AbortController();
    const p = createOllamaJudge({ baseUrl: O, model: 'm:1' }, f).judge(makeInput(), ctrl.signal);
    setTimeout(() => ctrl.abort(), 10);
    await expect(p).rejects.toThrow(/timed out|aborted/);
  });
});

describe('llama.cpp identity', () => {
  it('accepts /props shape', () => {
    expect(identify({ total_slots: 1, build_info: 'b1-abc', model_path: 'x.gguf', modalities: { vision: true } }, null)).toMatchObject({
      isLlamaServer: true,
      vision: true,
    });
  });
  it('accepts /v1/models shape with owned_by llamacpp', () => {
    expect(identify(null, { object: 'list', data: [{ id: 'm.gguf', owned_by: 'llamacpp' }] })).toMatchObject({ isLlamaServer: true, model: 'm.gguf' });
  });
  it('rejects other servers', () => {
    expect(identify({ status: 'ok' }, { object: 'list', data: [{ id: 'gpt', owned_by: 'openai' }] }).isLlamaServer).toBe(false);
    expect(identify('<html>', null).isLlamaServer).toBe(false);
  });
});

describe('llama.cpp judge', () => {
  it('does not claim ready for an unrelated app on 8080', async () => {
    const f = mockFetch({
      [`${L}/health`]: () => json({ status: 'ok' }),
      [`${L}/props`]: () => new Response('<html>hi</html>', { status: 200 }),
      [`${L}/v1/models`]: () => json({}, 404),
    });
    expect(await createLlamaCppJudge({ baseUrl: L }, f).status()).toMatchObject({ state: 'unavailable' });
  });

  it('reports loading on 503', async () => {
    const f = mockFetch({ [`${L}/health`]: () => json({ error: { code: 503, message: 'Loading model' } }, 503) });
    expect((await createLlamaCppJudge({ baseUrl: L }, f).status()).state).toBe('downloading');
  });

  it('is ready and judges with json_schema, falling back to json_object on 400', async () => {
    const formats: any[] = [];
    const f = mockFetch({
      [`${L}/health`]: () => json({ status: 'ok' }),
      [`${L}/props`]: () => json({ total_slots: 1, build_info: 'b1', model_path: 'qwen.gguf' }),
      [`${L}/v1/models`]: () => json({ object: 'list', data: [{ id: 'qwen.gguf', owned_by: 'llamacpp' }] }),
      [`POST ${L}/v1/chat/completions`]: (r) => {
        formats.push(r.json.response_format);
        if (r.json.response_format?.type === 'json_schema') return json({ error: 'unsupported' }, 400);
        return json({ choices: [{ message: { content: JSON.stringify(GOOD) } }] });
      },
    });
    const j = createLlamaCppJudge({ baseUrl: L }, f);
    expect(await j.status()).toMatchObject({ state: 'ready', model: 'qwen.gguf' });
    expect(await j.judge(makeInput())).toMatchObject({ isSlop: true, engine: 'llamacpp' });
    expect(formats.map((x) => x?.type)).toEqual(['json_schema', 'json_object']);
    await j.judge(makeInput());
    expect(formats.map((x) => x?.type)).toEqual(['json_schema', 'json_object', 'json_object']);
  });
});

describe('BYOK openai-compat judge', () => {
  const KEY = 'sk-or-v1-SUPERSECRETKEY1234567890';
  const B = 'https://openrouter.ai/api/v1';
  const cfg = { baseUrl: B, apiKey: KEY, model: 'meta/llama', inputPricePerMTok: 0, outputPricePerMTok: 0, dailyBudgetUsd: 0 };

  it('is remote and needs full config', async () => {
    const j = createOpenAiCompatJudge({ baseUrl: '', apiKey: '', model: '', inputPricePerMTok: 0, outputPricePerMTok: 0, dailyBudgetUsd: 0 }, { fetchImpl: mockFetch({}) });
    expect(j.remote).toBe(true);
    expect((await j.status()).state).toBe('unavailable');
  });

  it('requires https', () => {
    expect(originPattern('http://evil.example/v1')).toBeNull();
    expect(originPattern('http://localhost:1234/v1')).toBe('http://localhost/*');
    expect(originPattern(B)).toBe('https://openrouter.ai/*');
  });

  it('requires host permission', async () => {
    const j = createOpenAiCompatJudge(cfg, { fetchImpl: mockFetch({}), hasOrigin: async () => false });
    expect(await j.status()).toMatchObject({ state: 'unavailable' });
  });

  it('sends Bearer auth, no cookies, and maps 401 without echoing the key', async () => {
    let init: any;
    const f = mockFetch({ [`${B}/models`]: (r) => ((init = r), json({ error: `bad key ${KEY}` }, 401)) });
    const s = await createOpenAiCompatJudge(cfg, { fetchImpl: f, hasOrigin: async () => true }).status();
    expect(s.state).toBe('error');
    expect(JSON.stringify(s)).not.toContain(KEY);
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(init.credentials).toBe('omit');
    expect(init.referrerPolicy).toBe('no-referrer');
  });

  it('never leaks the key in thrown errors even when the server echoes it', async () => {
    const f = mockFetch({ [`POST ${B}/chat/completions`]: () => json({ error: { message: `Invalid key ${KEY} (Bearer ${KEY})` } }, 500) });
    const err = await createOpenAiCompatJudge(cfg, { fetchImpl: f }).judge(makeInput()).catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(String(err.message)).not.toContain(KEY);
    expect(String(err.stack ?? '')).not.toContain(KEY);
    expect(err.cause).toBeUndefined();
  });

  it('falls back json_schema -> json_object -> plain', async () => {
    const seen: (string | undefined)[] = [];
    const f = mockFetch({
      [`POST ${B}/chat/completions`]: (r) => {
        seen.push(r.json.response_format?.type);
        if (r.json.response_format) return json({ error: 'response_format unsupported' }, 400);
        return json({ choices: [{ message: { content: 'Here you go: ' + JSON.stringify(GOOD) } }] });
      },
    });
    expect(await createOpenAiCompatJudge(cfg, { fetchImpl: f }).judge(makeInput())).toMatchObject({ isSlop: true, engine: 'byok' });
    expect(seen).toEqual(['json_schema', 'json_object', undefined]);
  });

  it('redact removes common key shapes', () => {
    expect(redact('key sk-abcdefghijklmnop and AIzaSyA1234567890123456789012 Bearer xyz.abc')).not.toMatch(/sk-abc|AIza|xyz\.abc/);
  });
});
