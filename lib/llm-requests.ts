/**
 * Request/response handling for each LLM provider. Callers supply the fetch
 * function, so this file has no Node or browser dependencies.
 */

/** true = any JSON object; an object = JSON Schema the reply must follow. */
export type JsonFormat = boolean | Record<string, unknown>;

export interface ChatTurn {
  role: string;
  content: string | Array<{ type: string; [key: string]: unknown }>;
}

export interface LLMRequest {
  model: string;
  system?: string;
  messages: ChatTurn[];
  maxTokens: number;
  temperature?: number;
  json?: JsonFormat;
}

/** The prompt doesn't fit the model's context window. */
export class ContextOverflowError extends Error {}

export interface LLMReply { text: string; truncated: boolean; tokens?: { input: number; output: number } }

export interface MinimalResponse {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<unknown>;
}
export type PostJson = (url: string, body: unknown) => Promise<MinimalResponse>;

// ─── Retrying busy cloud providers ───────────────────────────────────────────

/** The provider stayed overloaded, or its quota ran out. Already retried, so callers shouldn't retry again. */
export class ProviderUnavailableError extends Error {}
/** Today's free requests for this model are used up. */
export class DailyLimitError extends ProviderUnavailableError {}
/** The reader's prepaid credit is used up, which stops their key until they add more. */
export class OutOfCreditError extends ProviderUnavailableError {}
/** The provider's own filter won't read this text, and asking again gives the same answer. */
export class RefusedError extends Error {}

/** Told how long a retry is waiting, and 0 when it goes ahead, so the screen doesn't look frozen. */
let onWait: ((ms: number) => void) | undefined;
export function listenForWaits(listener: (ms: number) => void): () => void {
  onWait = listener;
  return () => { if (onWait === listener) onWait = undefined; };
}

/** Gemini's daily limits reset at midnight Pacific time. This gives that moment on the reader's clock. */
export function freeRequestsReturn(now = new Date()): string {
  const [h, m] = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
    .formatToParts(now).filter((p) => p.type !== 'literal').map((p) => Number(p.value));
  const reset = new Date(now.getTime() + (24 * 60 - h * 60 - m) * 60_000);
  return reset.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

const RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 16_000, 30_000, 30_000]; // outlasts a per-minute limit
const MAX_WAIT_MS = 120_000;
const MAX_LOST_REQUESTS = 2; // resends after a hang or dropped connection

/** Overloaded hosted models can hang without answering. Self-hosted servers may just be slow, so they get longer. */
export const cloudTimeoutMs = (url: string) => (url.includes('generativelanguage.googleapis.com') ? 120_000 : 300_000);

/** The wait a provider asked for, from the Retry-After header or the error body. */
function requestedWaitMs(res: MinimalResponse, body: string): number {
  const seconds = parseFloat(res.headers?.get('retry-after') ?? '')
    || parseFloat(/"retryDelay":\s*"([\d.]+)s"/.exec(body)?.[1] ?? '')
    || parseFloat(/retry in ([\d.]+)s/i.exec(body)?.[1] ?? '');
  return seconds > 0 ? Math.ceil(seconds * 1000) : 0;
}

/**
 * Resend a request the provider was too busy to answer. Free tiers do this often,
 * and one unanswered request would otherwise lose the whole chapter.
 */
export function withRetry(post: PostJson, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): PostJson {
  return async (url, body) => {
    let lost = 0;
    for (let attempt = 0; ; attempt++) {
      let res: MinimalResponse;
      try {
        res = await post(url, body);
      } catch (err) {
        if (lost++ >= MAX_LOST_REQUESTS) {
          throw new ProviderUnavailableError(`The AI provider isn't responding. Check your connection, or try again in a few minutes. (${err instanceof Error ? err.message : err})`);
        }
        console.warn('[llm] No response from provider, resending:', err);
        await wait(RETRY_DELAYS_MS[lost - 1]);
        continue;
      }
      if (![429, 500, 502, 503, 504].includes(res.status)) return res;

      const detail = await res.text();
      const asked = requestedWaitMs(res, detail);
      console.warn(`[llm] Provider returned ${res.status}: ${detail.slice(0, 1000)}`);
      if (res.status === 429 && (/PerDay|per day|daily|quota_exceeded/i.test(detail) || asked > MAX_WAIT_MS)) {
        if (/free_?tier/i.test(detail)) {
          throw new DailyLimitError(`You’ve used today’s free Gemini requests. You get new ones at ${freeRequestsReturn()}. Everything read so far is saved.`);
        }
        throw new ProviderUnavailableError(`The AI provider's quota is used up for now. Try again later, or switch model or provider in Settings. (error ${res.status})`);
      }
      // A 500 can be a permanent fault, so give up on it sooner.
      if (attempt >= (res.status === 500 ? 2 : RETRY_DELAYS_MS.length)) {
        throw new ProviderUnavailableError(`The AI provider is too busy right now. Try again in a few minutes. (error ${res.status})`);
      }
      const ms = Math.max(asked, RETRY_DELAYS_MS[attempt]) + Math.random() * 1000;
      console.warn(`[llm] Retrying in ${Math.round(ms / 1000)}s`);
      onWait?.(ms);
      await wait(ms);
      onWait?.(0);
    }
  };
}

function contentText(content: ChatTurn['content']): string {
  if (typeof content === 'string') return content;
  return content.map((p) => (typeof p.text === 'string' ? p.text : '')).filter(Boolean).join('\n');
}


/** Strip thinking tags some models leave in their visible reply. */
export function stripThinkTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>\s*/g, '').trim();
}

// ─── Gemini ──────────────────────────────────────────────────────────────────

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const GEMINI_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (recommended, highest free quota)' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite (used by itself when 3.5 runs out for the day)' },
  { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash (20 free requests a day, often busy)' },
];

/** Replace shut-down models, and names left over from another provider, which saved settings may still hold. */
export function resolveGeminiModel(model?: string): string {
  if (!model || !/^(gemini|gemma)-/.test(model) || /^gemini-(1\.|2\.0-|2\.5-(pro|flash)$)/.test(model)) return DEFAULT_GEMINI_MODEL;
  return model;
}

/**
 * Current Gemini models deprecate `temperature` and reject requests that end in
 * a model turn, so neither is sent. A cut-off reply is reported as truncated.
 */
export async function geminiChat(req: LLMRequest, apiKey: string, post: PostJson): Promise<LLMReply> {
  const model = resolveGeminiModel(req.model);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const contents = req.messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: contentText(m.content) }],
  }));

  const send = (json: JsonFormat | undefined) => {
    const generationConfig: Record<string, unknown> = { maxOutputTokens: req.maxTokens };
    if (json) generationConfig.responseMimeType = 'application/json';
    if (json && json !== true) generationConfig.responseJsonSchema = json;
    return post(url, {
      contents,
      generationConfig,
      ...(req.system ? { systemInstruction: { parts: [{ text: req.system }] } } : {}),
    });
  };

  let res = await send(req.json);
  if (res.status === 400 && req.json && req.json !== true) {
    console.warn('[llm] Gemini rejected the JSON schema request, retrying with plain JSON mode');
    res = await send(true);
  }
  if (res.status === 402) throw new OutOfCreditError('Your Gemini credit is used up. Everything read so far is saved.');
  if (!res.ok) throw new Error(`Gemini error (${res.status}): ${await res.text()}`);

  const data = await res.json() as {
    promptFeedback?: { blockReason?: string };
    candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string }>;
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  };
  const candidate = data.candidates?.[0];
  const text = (candidate?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? '').join('');
  const refused = data.promptFeedback?.blockReason ?? (/^(SAFETY|PROHIBITED_CONTENT|BLOCKLIST|RECITATION|SPII)$/.test(candidate?.finishReason ?? '') ? candidate!.finishReason : undefined);
  if (!text && refused) throw new RefusedError(`Google’s safety filter won’t read this text (${refused}).`);
  if (!text) throw new Error(`No text in Gemini response${candidate?.finishReason ? ` (${candidate.finishReason})` : ''}.`);
  const used = data.usageMetadata;
  const tokens = used && { input: used.promptTokenCount ?? 0, output: (used.candidatesTokenCount ?? 0) + (used.thoughtsTokenCount ?? 0) };
  return { text, truncated: candidate?.finishReason === 'MAX_TOKENS', ...(tokens && { tokens }) };
}

// ─── OpenAI-compatible ───────────────────────────────────────────────────────

export async function openAICompatibleChat(req: LLMRequest, baseUrl: string, post: PostJson, name = 'OpenAI-compatible'): Promise<LLMReply> {
  const messages: ChatTurn[] = [...req.messages];
  if (req.system) messages.unshift({ role: 'system', content: req.system });

  const send = (json: JsonFormat | undefined) => post(`${baseUrl.replace(/\/$/, '')}/chat/completions`, {
    model: req.model,
    temperature: req.temperature ?? 0,
    max_tokens: req.maxTokens,
    messages,
    ...(json === true ? { response_format: { type: 'json_object' } } : {}),
    ...(json && json !== true ? { response_format: { type: 'json_schema', json_schema: { name: 'result', schema: json } } } : {}),
  });

  // Not every provider or model supports schemas (or JSON mode), so step down on 400.
  let res = await send(req.json);
  if (res.status === 400 && req.json && req.json !== true) res = await send(true);
  if (res.status === 400 && req.json) res = await send(undefined);
  if (!res.ok) throw new Error(`${name} error (${res.status}): ${await res.text()}`);

  const data = await res.json() as { choices?: { message?: { content?: string }; finish_reason?: string }[] };
  return {
    text: stripThinkTags(data.choices?.[0]?.message?.content ?? ''),
    truncated: data.choices?.[0]?.finish_reason === 'length',
  };
}

// ─── Ollama ──────────────────────────────────────────────────────────────────

/** Strip the /v1 suffix used by the OpenAI-compatible endpoint. */
export function ollamaRoot(baseUrl: string): string {
  return baseUrl.replace(/\/$/, '').replace(/\/v1$/, '');
}

/**
 * Uses Ollama's native API because the OpenAI-compatible one can't set the
 * context size: prompts longer than the server default get cut without warning.
 * `truncate: false` turns any remaining overflow into an error.
 */
export async function ollamaChat(req: LLMRequest, baseUrl: string, numCtx: number, post: PostJson): Promise<LLMReply> {
  const messages: Array<{ role: string; content: string }> = req.messages.map((m) => ({
    role: m.role,
    content: contentText(m.content),
  }));
  if (req.system) messages.unshift({ role: 'system', content: req.system });

  const res = await post(`${ollamaRoot(baseUrl)}/api/chat`, {
    model: req.model,
    messages,
    stream: false,
    think: false,
    truncate: false,
    shift: false,
    ...(req.json ? { format: req.json === true ? 'json' : req.json } : {}),
    options: { num_ctx: numCtx, num_predict: req.maxTokens, temperature: req.temperature ?? 0 },
  });

  if (!res.ok) {
    const err = await res.text();
    // Not Ollama (e.g. LM Studio or llama-server at the same URL): use the OpenAI-style endpoint.
    // Ollama's own 404 means the model isn't installed and mentions the model.
    if ((res.status === 404 || res.status === 405) && !/model/i.test(err)) {
      return openAICompatibleChat(req, baseUrl, post, 'Ollama');
    }
    if (/context (length|window|size)/i.test(err)) {
      throw new ContextOverflowError(`The prompt is too long for Ollama's ${numCtx}-token context. Raise Context Length in Settings. (${err})`);
    }
    throw new Error(`Ollama error (${res.status}): ${err}`);
  }

  const data = await res.json() as { message?: { content?: string }; done_reason?: string };
  return { text: stripThinkTags(data.message?.content ?? ''), truncated: data.done_reason === 'length' };
}
