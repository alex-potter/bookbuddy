import { expect, it } from 'vitest';
import type { AnalysisResult, StoredBookState } from '@/types';
import { NOT_STARTED, placeAt, spoilerCeiling, withoutAnalysisFrom } from '../reading-place';

const result = (summary: string): AnalysisResult => ({ characters: [], summary });
const book = (more: Partial<StoredBookState> = {}): StoredBookState => ({
  lastAnalyzedIndex: 5, result: result('5'), snapshots: [1, 2, 3, 5].map((index) => ({ index, result: result(String(index)) })), container: { books: [], unassignedChapters: [] }, ...more,
});

it('never shows anything past the bookmark, whatever is asked for', () => {
  const shared = book({ readingBookmark: 2 });
  expect(spoilerCeiling(shared)).toBe(2);
  for (const wanted of [2, 3, 5, 99]) expect(placeAt(shared, wanted)).toEqual({ index: 2, result: result('2'), viewing: 2 });
  expect(placeAt(shared, 1).result.summary).toBe('1');
  // The bookmark is on a chapter that wasn't analyzed.
  expect(placeAt(book({ readingBookmark: 4 }), 5)).toEqual({ index: 4, result: result('3'), viewing: 3 });
  expect(placeAt(book({ readingBookmark: 0 }), 5).result.summary).toBe('');
});

it('shows nothing at all to someone who has not started', () => {
  const s = book({ readingBookmark: NOT_STARTED, snapshots: [0, 1].map((index) => ({ index, result: result(String(index)) })), lastAnalyzedIndex: 1 });
  expect(spoilerCeiling(s)).toBe(-1);
  for (const wanted of [-1, 0, 1]) expect(placeAt(s, wanted).result).toEqual({ characters: [], summary: '' });
  expect(placeAt({ ...s, readingBookmark: 0 }, 0).result.summary).toBe('0');
});

it('shows the latest without a bookmark, or when it is ahead of the analysis', () => {
  expect(placeAt(book(), 9)).toEqual({ index: 5, result: result('5'), viewing: null });
  expect(placeAt(book({ readingBookmark: 8 }), 8)).toEqual({ index: 5, result: result('5'), viewing: null });
});

it('keeps the bookmark, group and answers when analysis is deleted', () => {
  const s = withoutAnalysisFrom(book({ readingBookmark: 5, followed: ['A'], answered: ['x'] }), 3);
  expect(s).toMatchObject({ lastAnalyzedIndex: 2, result: { summary: '2' }, readingBookmark: 5, followed: ['A'], answered: ['x'] });
  expect(withoutAnalysisFrom(s, 0)).toMatchObject({ lastAnalyzedIndex: -2, snapshots: [], readingBookmark: 5 });
});
