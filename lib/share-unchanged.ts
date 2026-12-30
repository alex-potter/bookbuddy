import type { AnalysisResult, Snapshot } from '@/types';

/**
 * Every chapter stores the whole cast, though few people change in one. Where an
 * entry is the same as in the chapter before, this points both at one object.
 * IndexedDB keeps an object used many times only once, so a long book takes a
 * fraction of the space and saves faster.
 */
export function shareUnchanged(snapshots: Snapshot[]): Snapshot[] {
  let before: AnalysisResult | undefined;
  return [...snapshots].sort((a, b) => a.index - b.index).map((s) => {
    const result: AnalysisResult = {
      ...s.result,
      characters: reuse(before?.characters, s.result.characters),
      ...(s.result.locations && { locations: reuse(before?.locations, s.result.locations) }),
      ...(s.result.arcs && { arcs: reuse(before?.arcs, s.result.arcs) }),
    };
    before = result;
    return { ...s, result };
  });
}

function reuse<T extends { name: string }>(before: T[] | undefined, now: T[]): T[] {
  if (!before?.length) return now;
  const old = new Map(before.map((x) => [x.name, x]));
  return now.map((x) => {
    const same = old.get(x.name);
    return same && (same === x || JSON.stringify(same) === JSON.stringify(x)) ? same : x;
  });
}
