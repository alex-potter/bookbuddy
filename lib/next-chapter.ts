/**
 * What the reader can add next: the chapter after their bookmark, or everything
 * up to the bookmark if they moved it past the last analyzed chapter.
 */
export interface NextStep {
  /** Bookmark goes here. */
  target: number;
  /** Chapters to analyze first. 0 = already analyzed, so only the bookmark moves. */
  toAnalyze: number;
  /** The book was imported without its text, so the EPUB has to be added first. */
  needsText?: boolean;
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
  return { target, toAnalyze: missing.length, ...(missing.every(readable) ? {} : { needsText: true }) };
}

/** Whether the reader has reached the end and nearly every chapter was analyzed, so the book is worth sharing. */
export function isFinished({ lastAnalyzed, bookmark, chapters, analyzed }: { lastAnalyzed: number; bookmark?: number; chapters: number[]; analyzed: number[] }): boolean {
  if (chapters.length < 2 || nextStep({ lastAnalyzed, bookmark, chapters, readable: () => true })) return false;
  const done = new Set(analyzed);
  return chapters.filter((i) => done.has(i)).length >= 0.9 * chapters.length;
}

/**
 * Whether an EPUB is the one a saved analysis came from. Chapters are matched by
 * position, so the wrong edition would put people in the wrong chapters.
 */
export function isSameBook(saved: Array<{ title: string }>, epub: Array<{ title: string }>): boolean {
  if (!saved.length || saved.length !== epub.length) return false;
  // Untitled sections used to be called "Part 7" and are now "Section 7".
  const plain = (title: string) => title.toLowerCase().replace(/^part (\d+)$/, 'section $1').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const same = saved.filter((ch, i) => plain(ch.title) === plain(epub[i].title)).length;
  return same >= 0.8 * saved.length;
}
