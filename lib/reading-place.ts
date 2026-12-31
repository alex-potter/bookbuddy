import type { AnalysisResult, StoredBookState } from '@/types';
import { partialChapter } from './partway';

/** The bookmark of someone who hasn't read anything yet. 0 would be the first chapter, already read. */
export const NOT_STARTED = -1;

/** The last chapter whose story may be shown: the bookmark, or the last analyzed chapter without one. -1 = nothing yet. */
export const spoilerCeiling = (s: Pick<StoredBookState, 'readingBookmark' | 'lastAnalyzedIndex'>): number =>
  Math.max(NOT_STARTED, Math.min(s.readingBookmark ?? s.lastAnalyzedIndex, s.lastAnalyzedIndex));

/**
 * What to show for a chapter, never past the bookmark: shared books hold the whole story. `viewing` is the
 * chapter whose analysis it is, or null for the latest, which the next analysis builds on.
 */
export function placeAt(s: StoredBookState, wanted: number): { index: number; result: AnalysisResult; viewing: number | null } {
  const partial = wanted > spoilerCeiling(s) ? partialChapter(s) : null;
  if (partial) return { index: partial.index, result: partial.result, viewing: partial.index };
  const index = Math.min(wanted, spoilerCeiling(s));
  if (index >= s.lastAnalyzedIndex && index >= 0) return { index, result: s.result, viewing: null };
  const before = s.snapshots.filter((x) => x.index <= index).sort((a, b) => b.index - a.index)[0];
  return { index, result: before?.result ?? { characters: [], summary: '' }, viewing: before?.index ?? index };
}

/** Where the reader is: in the middle of a chapter, or at the bookmark. */
export const currentPlace = (s: StoredBookState): number => partialChapter(s)?.index ?? s.readingBookmark ?? s.lastAnalyzedIndex;

/** The book without the analysis of a chapter and those after it, which build on it. All else the reader did stays. */
export function withoutAnalysisFrom(s: StoredBookState, index: number): StoredBookState {
  const snapshots = s.snapshots.filter((x) => x.index < index);
  const last = [...snapshots].sort((a, b) => b.index - a.index)[0];
  const { partway, ...rest } = s;
  return { ...rest, ...(partway && partway.index < index && { partway }), snapshots, lastAnalyzedIndex: last?.index ?? -2, result: last?.result ?? { characters: [], summary: '' } };
}
