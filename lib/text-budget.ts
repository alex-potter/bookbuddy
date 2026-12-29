/**
 * Token/char budgeting and chapter splitting.
 * Pure TypeScript with no Node dependencies, so the browser path can use it too.
 */

export interface ChapterChunk {
  text: string;
  index: number;   // 0-based sub-chunk index
  total: number;   // total sub-chunks for this chapter
}

const CHARS_PER_TOKEN = 3.5;
const OVERLAP_CHARS = 500;
/** Smallest chunk worth sending; below this the prompt overhead is the real problem. */
const MIN_TEXT_CHARS = 2000;
/**
 * Upper bound on requested output. The Anthropic SDK refuses non-streaming
 * requests above ~21k, and every caller handles truncation, so asking for more
 * only causes hard failures.
 */
const MAX_OUTPUT_TOKENS = 20_000;

/** Estimate the number of tokens in a string. Conservative (3.5 chars/token). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

/** Convert a token count to approximate character count. */
export function tokensToChars(tokens: number): number {
  return Math.floor(tokens * CHARS_PER_TOKEN);
}

// ─── Ollama context size ─────────────────────────────────────────────────────

/**
 * Context size requested when the user hasn't picked one. A model's advertised
 * maximum (often 256k) needs far more memory than most machines have, while
 * Ollama's own default is only 4k below 24 GB of VRAM.
 */
export const OLLAMA_PREFERRED_CTX = 16_384;

export interface OllamaShowResponse {
  model_info?: Record<string, unknown>;
  parameters?: string;
}

/**
 * Pick the context size to request from Ollama, given its /api/show response:
 * an explicit num_ctx in the Modelfile wins, otherwise the preferred size
 * capped at what the model supports.
 */
export function chooseOllamaContext(show: OllamaShowResponse | null): number {
  const numCtx = show?.parameters?.match(/num_ctx\s+(\d+)/);
  if (numCtx) return parseInt(numCtx[1], 10);
  for (const [key, value] of Object.entries(show?.model_info ?? {})) {
    if (key.endsWith('.context_length') && typeof value === 'number' && value > 0) {
      return Math.min(value, OLLAMA_PREFERRED_CTX);
    }
  }
  return OLLAMA_PREFERRED_CTX;
}

// ─── Output token budget ─────────────────────────────────────────────────────

/**
 * Compute the effective max_tokens (output budget) for an LLM call.
 *
 * - `floor` is the preferred minimum output budget for the call.
 * - `contextWindow` lets the budget grow to `ceilingFraction` of the window, and
 *   also limits it to half the window so there is always room for the prompt.
 * - `inputChars` raises the budget for prompts with lots to summarize.
 * - The result never exceeds MAX_OUTPUT_TOKENS.
 */
export function resolveMaxOutputTokens(opts: {
  contextWindow?: number;
  floor: number;
  inputChars?: number;
  ceilingFraction?: number;
}): number {
  const { contextWindow, floor, inputChars = 0, ceilingFraction = 0.4 } = opts;
  const inputScaled = Math.max(floor, Math.ceil(inputChars / 20));
  if (!contextWindow) return Math.min(inputScaled, MAX_OUTPUT_TOKENS);
  return Math.min(
    Math.max(inputScaled, Math.floor(contextWindow * ceilingFraction)),
    MAX_OUTPUT_TOKENS,
    Math.floor(contextWindow / 2),
  );
}

// ─── Text budget calculation ─────────────────────────────────────────────────

/**
 * Compute the available character budget for chapter text in an LLM call.
 *
 * @param contextWindow  Total context window in tokens
 * @param outputReserve  Tokens reserved for the model's response
 * @param promptOverhead The non-text portion of the prompt (system + schema + entity lists + instructions) as a string
 */
export function computeTextBudget(
  contextWindow: number,
  outputReserve: number,
  promptOverhead: string,
): number {
  const overheadTokens = estimateTokens(promptOverhead);
  const availableTokens = contextWindow - outputReserve - overheadTokens;
  return Math.max(tokensToChars(Math.max(availableTokens, 0)), MIN_TEXT_CHARS);
}

// ─── Chapter text splitting ──────────────────────────────────────────────────

/**
 * Split chapter text into sub-chunks that each fit within `availableChars`.
 * Splits at paragraph boundaries (\n\n), then line boundaries (\n), then
 * sentence boundaries (". "). Chunks overlap by up to 500 chars, and never by
 * more than a tenth of the budget so small budgets still make progress.
 *
 * Returns a single-element array if the text already fits.
 */
export function splitChapterText(text: string, availableChars: number): ChapterChunk[] {
  if (text.length <= availableChars) {
    return [{ text, index: 0, total: 1 }];
  }

  const overlap = Math.min(OVERLAP_CHARS, Math.floor(availableChars * 0.1));
  const chunks: string[] = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (remaining.length <= availableChars) {
      chunks.push(remaining);
      break;
    }

    const searchRegion = remaining.slice(0, availableChars);

    // Priority 1: paragraph boundary
    let splitAt = searchRegion.lastIndexOf('\n\n');

    // Priority 2: line boundary
    if (splitAt < availableChars * 0.3) {
      const lineSplit = searchRegion.lastIndexOf('\n');
      if (lineSplit > splitAt) splitAt = lineSplit;
    }

    // Priority 3: sentence boundary
    if (splitAt < availableChars * 0.3) {
      const sentenceSplit = searchRegion.lastIndexOf('. ');
      if (sentenceSplit > splitAt) splitAt = sentenceSplit + 1; // include the period
    }

    // Fallback: hard split at the limit
    if (splitAt < availableChars * 0.3) {
      splitAt = availableChars;
    }

    chunks.push(remaining.slice(0, splitAt));
    remaining = remaining.slice(Math.max(1, splitAt - overlap));
  }

  // Filter out whitespace-only chunks
  const filtered = chunks.filter((c) => c.trim().length > 0);
  return filtered.map((c, i) => ({ text: c, index: i, total: filtered.length }));
}
