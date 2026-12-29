import { describe, it, expect } from 'vitest';
import {
  ContextOverflowError, DEFAULT_GEMINI_MODEL, geminiChat, ollamaChat, resolveGeminiModel, type MinimalResponse,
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
