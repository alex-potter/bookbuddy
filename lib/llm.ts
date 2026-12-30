// lib/llm.ts

import Anthropic from '@anthropic-ai/sdk';
import { Agent, fetch as undiciFetch } from 'undici';
import * as rateLimiter from './rate-limiter';
import type { ProviderType } from './rate-limiter';
import { getContextWindow } from './context-window';
import {
  geminiChat, ollamaChat, openAICompatibleChat, ProviderUnavailableError, resolveGeminiModel, withRetry,
  type ChatTurn, type LLMReply, type LLMRequest, type PostJson,
} from './llm-requests';

export type { ProviderType };

// ─── Types ───────────────────────────────────────────────────────────────────

export interface LLMCallConfig {
  provider: ProviderType;
  model: string;
  system: string;
  userPrompt: string;  // ignored when messages is provided (caller puts query in messages)
  maxTokens: number;
  jsonMode?: boolean;
  jsonSchema?: Record<string, unknown>; // implies jsonMode; enforced where the provider supports it
  temperature?: number;       // defaults to 0
  messages?: ChatTurn[];
  images?: Array<{ data: string; mimeType: string }>;
  apiKey?: string;
  baseUrl?: string;
  contextLengthOverride?: number; // user-set context length (Ollama only)
}

export interface LLMResult {
  text: string;
  truncated?: boolean;
  rateLimitWaitMs?: number;
}

export interface ResolveConfigOverrides {
  defaultAnthropicModel?: string;
  defaultOllamaModel?: string;
  defaultGeminiModel?: string;
  useVisionModel?: boolean;
}

// ─── Shared infrastructure ───────────────────────────────────────────────────

const ollamaAgent = new Agent({ headersTimeout: 0, bodyTimeout: 0 });
const TIMEOUT_MS = 300_000; // 5 minutes for cloud providers

// Anthropic client cache — keyed by API key to avoid creating new clients per call
const anthropicClients = new Map<string, Anthropic>();
function getAnthropicClient(apiKey?: string): Anthropic {
  const key = apiKey ?? 'default';
  let client = anthropicClients.get(key);
  if (!client) {
    client = apiKey ? new Anthropic({ apiKey }) : new Anthropic();
    anthropicClients.set(key, client);
  }
  return client;
}

// ─── Internal result type ────────────────────────────────────────────────────

type DispatchResult = LLMReply;

// ─── Provider callers ────────────────────────────────────────────────────────

async function callAnthropicProvider(config: LLMCallConfig): Promise<DispatchResult> {
  const client = getAnthropicClient(config.apiKey);
  const model = config.model || 'claude-haiku-4-5-20251001';
  let fullText = '';
  let truncated = false;

  // Continuation loop: if the response hits max_tokens, prefill the assistant
  // turn with what we have so far and let the model continue where it left off.
  for (let pass = 0; pass < 5; pass++) {
    const messages: Anthropic.MessageParam[] = [];

    if (config.messages?.length) {
      // Multi-turn chat mode
      for (const m of config.messages) {
        messages.push({ role: m.role as 'user' | 'assistant', content: m.content as string });
      }
    } else if (config.images?.length) {
      // Vision mode
      const content: Anthropic.ContentBlockParam[] = config.images.map((img) => ({
        type: 'image' as const,
        source: { type: 'base64' as const, media_type: img.mimeType as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp', data: img.data },
      }));
      content.push({ type: 'text' as const, text: config.userPrompt });
      messages.push({ role: 'user', content });
    } else {
      // Standard single-turn
      messages.push({ role: 'user', content: config.userPrompt });
    }

    if (fullText) {
      messages.push({ role: 'assistant', content: fullText });
    }

    const response = await client.messages.create({
      model,
      max_tokens: config.maxTokens,
      temperature: config.temperature ?? 0,
      system: config.system || undefined,
      messages,
    });

    const block = response.content.find((b) => b.type === 'text');
    if (!block || block.type !== 'text') break;
    fullText += block.text;

    if (response.stop_reason !== 'max_tokens') break;
    if (pass === 4) {
      truncated = true;
    } else {
      console.log(`[llm] Anthropic response hit max_tokens, continuing (pass ${pass + 1})…`);
    }
  }

  if (!fullText) throw new Error('No text response from Anthropic.');
  return { text: fullText, truncated };
}

function toRequest(config: LLMCallConfig, model: string): LLMRequest {
  return {
    model,
    system: config.system,
    messages: config.messages?.length ? config.messages : [{ role: 'user', content: config.userPrompt }],
    images: config.images,
    maxTokens: config.maxTokens,
    temperature: config.temperature,
    json: config.jsonSchema ?? config.jsonMode,
  };
}

const postCloud = (apiKey?: string): PostJson => withRetry((url, body) => fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(TIMEOUT_MS),
}));

// Local models can take many minutes, so these requests have no timeout.
const postOllama: PostJson = (url, body) => undiciFetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  dispatcher: ollamaAgent,
  body: JSON.stringify(body),
} as Parameters<typeof undiciFetch>[1]);

async function callOllamaProvider(config: LLMCallConfig): Promise<DispatchResult> {
  const model = config.model || 'qwen2.5:14b';
  const baseUrl = config.baseUrl ?? 'http://localhost:11434/v1';
  const { contextWindow } = await getContextWindow({ ...config, model, baseUrl });
  const reply = await ollamaChat(toRequest(config, model), baseUrl, contextWindow, postOllama);
  if (!reply.text) console.warn(`[llm] Ollama produced no usable content for model ${model}`);
  return reply;
}

async function callGeminiProvider(config: LLMCallConfig): Promise<DispatchResult> {
  if (!config.apiKey) throw new Error('Gemini API key not configured. Open Settings to add your key.');
  return geminiChat(toRequest(config, config.model), config.apiKey, postCloud());
}

async function callOpenAICompatibleProvider(config: LLMCallConfig): Promise<DispatchResult> {
  if (!config.baseUrl) throw new Error('OpenAI-compatible base URL not configured. Open Settings.');
  if (!config.model) throw new Error('No model specified for OpenAI-compatible provider. Open Settings to configure.');
  const reply = await openAICompatibleChat(toRequest(config, config.model), config.baseUrl, postCloud(config.apiKey));
  if (!reply.text) throw new Error('No content in OpenAI-compatible response.');
  return reply;
}

// ─── Dispatch + rate limiting ────────────────────────────────────────────────

function dispatch(config: LLMCallConfig): Promise<DispatchResult> {
  switch (config.provider) {
    case 'anthropic': return callAnthropicProvider(config);
    case 'ollama': return callOllamaProvider(config);
    case 'gemini': return callGeminiProvider(config);
    case 'openai-compatible': return callOpenAICompatibleProvider(config);
    default: throw new Error(`Unknown provider: ${config.provider}`);
  }
}

function isRateLimitError(err: unknown): err is Error & { status?: number; response?: { headers?: Headers } } {
  if (err instanceof Error && !(err instanceof ProviderUnavailableError)) {
    if ('status' in err && (err as { status?: number }).status === 429) return true;
    if (err.message.includes('429') || err.message.toLowerCase().includes('rate limit')) return true;
  }
  return false;
}

function extractHeaders(err: unknown): Headers | undefined {
  if (err && typeof err === 'object' && 'response' in err) {
    const resp = (err as { response?: { headers?: Headers } }).response;
    return resp?.headers;
  }
  return undefined;
}

export async function callLLM(config: LLMCallConfig): Promise<LLMResult> {
  const maxRetries = 3;
  let totalWaitMs = 0;

  for (let attempt = 0; attempt < maxRetries + 1; attempt++) {
    const paceWait = await rateLimiter.waitIfNeeded(config.provider);
    totalWaitMs += paceWait;

    try {
      const { text, truncated } = await dispatch(config);
      rateLimiter.recordSuccess(config.provider);
      return { text, truncated: truncated || undefined, rateLimitWaitMs: totalWaitMs || undefined };
    } catch (err) {
      if (!isRateLimitError(err) || attempt >= maxRetries) throw err;
      const retryAfterMs = rateLimiter.parseRetryAfter(extractHeaders(err));
      const waitMs = rateLimiter.recordRateLimit(config.provider, retryAfterMs);
      console.warn(`[llm] Rate limited by ${config.provider}, waiting ${waitMs}ms (attempt ${attempt + 1}/${maxRetries})…`);
      await new Promise((r) => setTimeout(r, waitMs));
      totalWaitMs += waitMs;
    }
  }
  throw new Error(`Rate limit exceeded after ${maxRetries} retries`);
}

// ─── Config resolution ───────────────────────────────────────────────────────

interface RequestBody {
  _provider?: string;
  _apiKey?: string;
  _ollamaUrl?: string;
  _model?: string;
  _geminiKey?: string;
  _openaiCompatibleUrl?: string;
  _openaiCompatibleKey?: string;
  _ollamaContextLength?: number;
}

export function resolveConfig(body: RequestBody, overrides?: ResolveConfigOverrides): Omit<LLMCallConfig, 'system' | 'userPrompt' | 'maxTokens'> {
  const provider = (body._provider ?? 'ollama') as ProviderType;

  switch (provider) {
    case 'anthropic': {
      const serverKey = process.env.ANTHROPIC_API_KEY;
      return {
        provider,
        model: body._model ?? overrides?.defaultAnthropicModel ?? 'claude-haiku-4-5-20251001',
        apiKey: serverKey ?? body._apiKey,
      };
    }
    case 'ollama': {
      const serverConfigured = process.env.USE_LOCAL_MODEL === 'true';
      const useVision = overrides?.useVisionModel;
      const defaultModel = useVision
        ? (process.env.LOCAL_VISION_MODEL_NAME ?? 'qwen2.5vl:7b')
        : (overrides?.defaultOllamaModel ?? 'qwen2.5:14b');
      return {
        provider,
        model: (serverConfigured ? (useVision ? process.env.LOCAL_VISION_MODEL_NAME : process.env.LOCAL_MODEL_NAME) : body._model) ?? defaultModel,
        baseUrl: (serverConfigured ? process.env.LOCAL_MODEL_URL : body._ollamaUrl) ?? 'http://localhost:11434/v1',
        contextLengthOverride: body._ollamaContextLength,
      };
    }
    case 'gemini': {
      const serverKey = process.env.GEMINI_API_KEY;
      return {
        provider,
        model: resolveGeminiModel(body._model ?? overrides?.defaultGeminiModel),
        apiKey: serverKey ?? body._geminiKey,
      };
    }
    case 'openai-compatible': {
      const serverUrl = process.env.OPENAI_COMPATIBLE_URL;
      const serverConfigured = !!serverUrl;
      return {
        provider,
        model: (serverConfigured ? process.env.OPENAI_COMPATIBLE_MODEL : body._model) ?? '',
        apiKey: (serverConfigured ? process.env.OPENAI_COMPATIBLE_KEY : body._openaiCompatibleKey) ?? '',
        baseUrl: serverUrl ?? body._openaiCompatibleUrl ?? '',
      };
    }
    default:
      throw new Error(`Unknown provider: ${provider}`);
  }
}
