import { describe, it, expect, vi } from 'vitest';
import {
  ContextOverflowError, DEFAULT_GEMINI_MODEL, freeRequestsReturn, geminiChat, ollamaChat, ProviderUnavailableError, RefusedError, resolveGeminiModel, withRetry, type MinimalResponse,
} from '../llm-requests';

type Sent = { url: string; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any

/** Fake transport that replays replies in order and records requests. */
function transport(...replies: Array<[number, unknown]>) {
  const sent: Sent[] = [];
  const post = async (url: string, body: unknown): Promise<MinimalResponse> => {
    sent.push({ url, body });
    const [status, data] = replies[sent.length - 1];
    return { ok: status < 400, status, json: async () => data, text: async () => JSON.stringify(data) };
  };
  return { sent, post };
}

const schema = { type: 'object', properties: {} };
const req = { model: 'm', system: 'sys', messages: [{ role: 'user', content: 'hi' }], maxTokens: 100, json: schema };

describe('ollamaChat', () => {
  it('requests the context size and refuses silent truncation', async () => {
    const { sent, post } = transport([200, { message: { content: '{}' }, done_reason: 'length' }]);
    const reply = await ollamaChat(req, 'http://h:11434/v1', 16384, post);
    expect(sent[0].url).toBe('http://h:11434/api/chat');
    expect(sent[0].body).toMatchObject({ truncate: false, format: schema, options: { num_ctx: 16384, num_predict: 100 } });
    expect(reply).toEqual({ text: '{}', truncated: true });
  });

  it('falls back to the OpenAI-style endpoint on other servers, but not for a missing model', async () => {
    const other = transport([404, 'page not found'], [200, { choices: [{ message: { content: 'ok' } }] }]);
    expect((await ollamaChat(req, 'http://h/v1', 4096, other.post)).text).toBe('ok');
    expect(other.sent[1].url).toBe('http://h/v1/chat/completions');

    const missing = transport([404, { error: "model 'm' not found" }]);
    await expect(ollamaChat(req, 'http://h/v1', 4096, missing.post)).rejects.toThrow('not found');
  });

  it('reports overflow distinctly', async () => {
    const { post } = transport([400, { error: 'the input length exceeds the context length' }]);
    await expect(ollamaChat(req, 'http://h/v1', 4096, post)).rejects.toBeInstanceOf(ContextOverflowError);
  });
});

describe('geminiChat', () => {
  const ok: [number, unknown] = [200, { candidates: [{ content: { parts: [{ text: 'a' }, { text: 'b' }] }, finishReason: 'MAX_TOKENS' }] }];

  it('omits rejected parameters, sends the schema and joins parts', async () => {
    const { sent, post } = transport(ok);
    expect(await geminiChat({ ...req, temperature: 0 }, 'k', post)).toEqual({ text: 'ab', truncated: true });
    expect(sent[0].body.generationConfig).toEqual({ maxOutputTokens: 100, responseMimeType: 'application/json', responseJsonSchema: schema });
    expect(sent[0].body.contents.at(-1).role).toBe('user');
  });

  it('retries without the schema when it is rejected', async () => {
    const { sent, post } = transport([400, {}], ok);
    await geminiChat(req, 'k', post);
    expect(sent[1].body.generationConfig).not.toHaveProperty('responseJsonSchema');
  });
});

describe('resolveGeminiModel', () => {
  it.each(['gemini-2.0-flash', 'gemini-1.5-pro', 'gemini-2.5-flash', 'qwen2.5:14b', '', undefined])('replaces %s', (m) => {
    expect(resolveGeminiModel(m)).toBe(DEFAULT_GEMINI_MODEL);
  });
  it.each(['gemini-3.8-flash', 'gemini-2.5-flash-lite'])('keeps %s', (m) => {
    expect(resolveGeminiModel(m)).toBe(m);
  });
});

describe('withRetry', () => {
  const run = async (...replies: Array<[number, unknown]>) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sent, post } = transport(...replies);
    const waits: number[] = [];
    const result = await withRetry(post, async (ms) => { waits.push(ms); })('u', {}).catch((e: unknown) => e);
    return { sent, waits, result };
  };
  const times = (n: number, reply: [number, unknown]) => Array.from({ length: n }, () => reply);

  it('resends while the provider is busy', async () => {
    const { sent, waits, result } = await run([503, {}], [429, {}], [200, { ok: 1 }]);
    expect(sent).toHaveLength(3);
    expect(waits[1]).toBeGreaterThan(waits[0]);
    expect(result).toMatchObject({ status: 200 });
  });

  it('waits as long as the provider asks', async () => {
    const { waits } = await run([429, { error: { details: [{ retryDelay: '41s' }] } }], [200, {}]);
    expect(waits[0]).toBeGreaterThanOrEqual(41_000);
  });

  it('stops at once when the daily quota is gone', async () => {
    const { sent, result } = await run([429, { quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }]);
    expect(sent).toHaveLength(1);
    expect(result).toBeInstanceOf(ProviderUnavailableError);
  });

  it('gives up eventually, and sooner on a 500', async () => {
    const busy = await run(...times(7, [503, {}]));
    expect(busy.sent).toHaveLength(7);
    expect(busy.result).toBeInstanceOf(ProviderUnavailableError);
    expect((await run(...times(3, [500, {}]))).sent).toHaveLength(3);
  });

  it('resends after a dropped connection, a limited number of times', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let calls = 0;
    const failing = (failures: number) => {
      calls = 0;
      const ok: MinimalResponse = { ok: true, status: 200, json: async () => ({}), text: async () => '' };
      return withRetry(async () => { if (++calls <= failures) throw new TypeError('fetch failed'); return ok; }, async () => {})('u', {});
    };
    expect(await failing(1)).toMatchObject({ status: 200 });
    await expect(failing(99)).rejects.toBeInstanceOf(ProviderUnavailableError);
    expect(calls).toBe(3);
  });

  it('leaves other errors to the caller', async () => {
    const { sent, result } = await run([400, {}]);
    expect(sent).toHaveLength(1);
    expect(result).toMatchObject({ status: 400 });
  });
});

describe('freeRequestsReturn', () => {
  it('gives midnight Pacific, in summer and winter', () => {
    const local = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    expect(freeRequestsReturn(new Date('2026-12-30T20:15:00Z'))).toBe(local('2026-12-31T08:00:00Z'));
    expect(freeRequestsReturn(new Date('2026-07-01T06:59:00Z'))).toBe(local('2026-07-01T07:00:00Z'));
  });
});

it('tells a text that Gemini’s filter refuses from an empty answer', async () => {
  const ask = (reply: unknown) => geminiChat(req, 'key', transport([200, reply]).post);
  await expect(ask({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } })).rejects.toBeInstanceOf(RefusedError);
  await expect(ask({ candidates: [{ finishReason: 'SAFETY' }] })).rejects.toBeInstanceOf(RefusedError);
  await expect(ask({ candidates: [{ finishReason: 'STOP' }] })).rejects.toThrow('No text in Gemini response (STOP)');
  await expect(ask({ candidates: [{ finishReason: 'STOP' }] })).rejects.not.toBeInstanceOf(RefusedError);
});
