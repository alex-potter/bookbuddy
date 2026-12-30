import { expect, it } from 'vitest';
import type { Snapshot } from '@/types';
import { isBetter, madeWith, modelName, modelStrength } from '../made-with';

const book = (...models: Array<[string, number]>) => models.flatMap(([model, n]) => Array.from({ length: n }, () => model))
  .map((model, index) => ({ index, model, analyzedAt: `2026-12-${10 + index}`, appVersion: '0.1.1' }) as Snapshot);

it('says which model made a book, and when', () => {
  expect(madeWith(book(['gemini-3.5-flash-lite', 11], ['gemini-3.1-flash-lite', 1]))).toEqual({
    chapters: 12, model: 'gemini-3.5-flash-lite', models: { 'gemini-3.5-flash-lite': 11, 'gemini-3.1-flash-lite': 1 }, from: '2026-12-10', to: '2026-12-21', appVersion: '0.1.1',
  });
  // Half by a weaker model is a weaker book.
  expect(madeWith(book(['claude-opus-5-6', 5], ['gemini-3.1-flash-lite', 5])).model).toBe('gemini-3.1-flash-lite');
  expect(madeWith([{ index: 0 } as Snapshot])).toEqual({ chapters: 1 });
});

it('ranks models, including ones that don’t exist yet', () => {
  const order = ['qwen3.5:4b', 'gemma4:12b', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-4.0-flash-lite', 'gemini-3.8-flash', 'claude-sonnet-4-5-20251022', 'claude-opus-4-5-20251101', 'claude-opus-5-6'];
  const strengths = order.map((m) => modelStrength(m)!);
  expect(strengths).toEqual([...strengths].sort((a, b) => a - b));
  expect(new Set(strengths).size).toBe(order.length);
  expect(modelStrength('my-own-model')).toBeNull();
});

it('asks only for a book by a better model, with no chapters missing', () => {
  const library = madeWith(book(['gemini-3.5-flash-lite', 10]));
  expect(isBetter(madeWith(book(['claude-opus-5-6', 10])), library)).toBe(true);
  expect(isBetter(madeWith(book(['claude-opus-5-6', 9])), library)).toBe(false);
  expect(isBetter(madeWith(book(['gemini-3.5-flash-lite', 10])), library)).toBe(false);
  expect(isBetter(madeWith(book(['mystery', 10])), library)).toBe(false);
  expect(isBetter(madeWith(book(['claude-opus-5-6', 10])), undefined)).toBe(false);
});

it('writes model names for people', () => {
  expect(['gemini-3.5-flash-lite', 'claude-haiku-4-5-20251001', 'claude-opus-5-6', 'qwen3.5:9b'].map(modelName)).toEqual(['Gemini 3.5 Flash-Lite', 'Claude Haiku 4.5', 'Claude Opus 5.6', 'qwen3.5:9b']);
});
