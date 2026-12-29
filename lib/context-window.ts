// lib/context-window.ts

import { Agent, fetch as undiciFetch } from 'undici';
import type { ProviderType } from './rate-limiter';
import { chooseOllamaContext, OLLAMA_PREFERRED_CTX, type OllamaShowResponse } from './text-budget';
import { ollamaRoot } from './llm-requests';

// Budgeting helpers live in a dependency-free module shared with the browser path.
export * from './text-budget';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ContextConfig {
  provider: ProviderType;
  model: string;
  baseUrl?: string;
  apiKey?: string;
  contextLengthOverride?: number; // user-set context length (Ollama only)
}

// ─── Ollama context detection ────────────────────────────────────────────────

const ollamaAgent = new Agent({ headersTimeout: 30_000, bodyTimeout: 30_000 });
const OLLAMA_CACHE_MS = 5 * 60_000;
const ollamaContextCache = new Map<string, { value: number; expires: number }>();

/** Context size to request for an Ollama model when the user hasn't set one. */
async function getOllamaContextWindow(model: string, baseUrl = 'http://localhost:11434/v1'): Promise<number> {
  const key = `${baseUrl}|${model}`;
  const cached = ollamaContextCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;

  let show: OllamaShowResponse | null = null;
  try {
    const res = await undiciFetch(`${ollamaRoot(baseUrl)}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
      dispatcher: ollamaAgent,
    } as Parameters<typeof undiciFetch>[1]);
    if (res.ok) show = await res.json() as OllamaShowResponse;
    else console.warn(`[context-window] Ollama /api/show returned ${res.status}`);
  } catch (err) {
    console.warn(`[context-window] Ollama /api/show failed for ${model}:`, err instanceof Error ? err.message : err);
  }

  const value = chooseOllamaContext(show);
  if (show) ollamaContextCache.set(key, { value, expires: Date.now() + OLLAMA_CACHE_MS });
  return value;
}

// ─── Cloud provider lookup tables ────────────────────────────────────────────

const ANTHROPIC_CONTEXT: Record<string, number> = {
  'claude-haiku-4-5-20251001': 200_000,
  'claude-sonnet-4-5-20241022': 200_000,
  'claude-sonnet-4-6-20260320': 200_000,
  'claude-opus-4-6': 200_000,
};
const ANTHROPIC_DEFAULT_CTX = 100_000;

const GEMINI_CTX = 1_048_576; // every current text model

const OPENAI_COMPAT_DEFAULT_CTX = 8192;

async function getOpenAICompatibleContextWindow(model: string, baseUrl?: string, apiKey?: string): Promise<number> {
  if (!baseUrl || !model) return OPENAI_COMPAT_DEFAULT_CTX;
  const url = `${baseUrl.replace(/\/$/, '')}/models/${encodeURIComponent(model)}`;
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(5000) });
    if (!res.ok) return OPENAI_COMPAT_DEFAULT_CTX;
    const data = await res.json() as Record<string, unknown>;
    const ctx = (data.context_length ?? data.context_window ?? data.max_model_len) as number | undefined;
    if (ctx && typeof ctx === 'number' && ctx > 0) {
      console.log(`[context-window] OpenAI-compatible model ${model}: context=${ctx}`);
      return ctx;
    }
  } catch {
    // ignore — use default
  }
  console.warn(`[context-window] OpenAI-compatible model ${model}: using default ${OPENAI_COMPAT_DEFAULT_CTX}`);
  return OPENAI_COMPAT_DEFAULT_CTX;
}

// ─── Unified context window detection ────────────────────────────────────────

/** Detect the context window size (in tokens) for the given provider and model. */
export async function getContextWindow(config: ContextConfig): Promise<{ contextWindow: number; source: 'user-override' | 'auto-detected' }> {
  switch (config.provider) {
    case 'ollama': {
      if (config.contextLengthOverride && config.contextLengthOverride > 0) {
        console.log(`[context-window] Ollama model ${config.model}: context=${config.contextLengthOverride} (user override)`);
        return { contextWindow: config.contextLengthOverride, source: 'user-override' };
      }
      const detected = await getOllamaContextWindow(config.model, config.baseUrl);
      console.log(`[context-window] Ollama model ${config.model}: context=${detected} (auto-detected)`);
      return { contextWindow: detected, source: 'auto-detected' };
    }

    case 'anthropic': {
      if (ANTHROPIC_CONTEXT[config.model]) return { contextWindow: ANTHROPIC_CONTEXT[config.model], source: 'auto-detected' };
      for (const [prefix, ctx] of Object.entries(ANTHROPIC_CONTEXT)) {
        if (config.model.startsWith(prefix.split('-').slice(0, -1).join('-'))) return { contextWindow: ctx, source: 'auto-detected' };
      }
      return { contextWindow: ANTHROPIC_DEFAULT_CTX, source: 'auto-detected' };
    }

    case 'gemini':
      return { contextWindow: GEMINI_CTX, source: 'auto-detected' };

    case 'openai-compatible': {
      const ctx = await getOpenAICompatibleContextWindow(config.model, config.baseUrl, config.apiKey);
      return { contextWindow: ctx, source: 'auto-detected' };
    }

    default:
      return { contextWindow: OLLAMA_PREFERRED_CTX, source: 'auto-detected' };
  }
}
