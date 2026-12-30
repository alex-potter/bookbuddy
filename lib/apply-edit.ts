import type { AnalysisResult, StoredBookState } from '@/types';
import type { SnapshotTransform } from './propagate-edit';

/**
 * Save a reader's edit. `viewed` is the chapter on screen, or null for the latest.
 * An edit made while looking back must not replace the book's current state with
 * that old chapter, because the next analysis builds on it.
 */
export function applyEdit(state: StoredBookState, viewed: number | null, edited: AnalysisResult, propagate?: SnapshotTransform): StoredBookState {
  const latest = viewed === null || viewed >= state.lastAnalyzedIndex;
  const shown = latest ? state.lastAnalyzedIndex : viewed;
  const spread = (r: AnalysisResult) => (propagate ? propagate(r) : r);
  return {
    ...state,
    result: latest ? edited : spread(state.result),
    snapshots: state.snapshots.map((s) => ({ ...s, result: s.index === shown ? edited : spread(s.result) })),
  };
}
