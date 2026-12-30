/**
 * What the reader can add next: the chapter after their bookmark, or everything
 * up to the bookmark if they moved it past the last analyzed chapter.
 */
export interface NextStep {
  /** Bookmark goes here. */
  target: number;
  /** Chapters to analyze first. 0 = already analyzed, so only the bookmark moves. */
  toAnalyze: number;
}

export function nextStep({ lastAnalyzed, bookmark, chapters, readable }: {
  lastAnalyzed: number;
  bookmark?: number;
  /** Chapter numbers the reader wants included, in order. */
  chapters: number[];
  /** Whether the chapter's text is available to analyze. */
  readable: (index: number) => boolean;
}): NextStep | null {
  const seen = Math.min(bookmark ?? lastAnalyzed, lastAnalyzed);
  const next = chapters.find((i) => i > seen);
  if (next === undefined) return null;
  if (next <= lastAnalyzed) return { target: next, toAnalyze: 0 };
  const target = Math.max(next, bookmark ?? next);
  const missing = chapters.filter((i) => i > lastAnalyzed && i <= target);
  return missing.length && missing.every(readable) ? { target, toAnalyze: missing.length } : null;
}
