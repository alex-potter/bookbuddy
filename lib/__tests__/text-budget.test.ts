import { describe, it, expect } from 'vitest';
import {
  chooseOllamaContext, computeTextBudget, OLLAMA_PREFERRED_CTX, resolveMaxOutputTokens, splitChapterText,
} from '../text-budget';

describe('splitChapterText', () => {
  const chapter = Array.from({ length: 1500 }, (_, i) => `Sentence number ${i} here.`).join(' ');

  it.each([4096, 8192, 16384, 32768])('makes steady progress with a %i-token window', (ctx) => {
    const budget = computeTextBudget(ctx, resolveMaxOutputTokens({ contextWindow: ctx, floor: 8192 }), 'x'.repeat(6000));
    const chunks = splitChapterText(chapter, budget);
    expect(chunks.length).toBeLessThan((chapter.length / budget) * 2 + 2);
    expect(chunks.every((c) => c.text.length <= budget)).toBe(true);
  });

  it('keeps every sentence', () => {
    const joined = splitChapterText(chapter, 2000).map((c) => c.text).join('\n');
    for (let i = 0; i < 1500; i++) expect(joined).toContain(`number ${i} here`);
  });
});

describe('resolveMaxOutputTokens', () => {
  it('stays under the Anthropic SDK non-streaming limit on large windows', () => {
    expect(resolveMaxOutputTokens({ contextWindow: 1_048_576, floor: 16384, inputChars: 900_000 })).toBeLessThanOrEqual(21_333);
  });
  it('leaves at least half of a small window for the prompt', () => {
    expect(resolveMaxOutputTokens({ contextWindow: 4096, floor: 16384 })).toBe(2048);
  });
});

describe('chooseOllamaContext', () => {
  it("does not request a model's full advertised context", () => {
    expect(chooseOllamaContext({ model_info: { 'qwen35.context_length': 262144 } })).toBe(OLLAMA_PREFERRED_CTX);
  });
  it('respects smaller models and an explicit num_ctx', () => {
    expect(chooseOllamaContext({ model_info: { 'x.context_length': 8192 } })).toBe(8192);
    expect(chooseOllamaContext({ parameters: 'num_ctx 32768', model_info: { 'x.context_length': 131072 } })).toBe(32768);
  });
});
