/** Books that come as a file, from the library or an export, and what happens when the reader has that book already. */

import type { BookContainer, BookExport, ParentArc, SavedBookEntry, StoredBookState } from '@/types';
import { fromFile } from './compact-book';
import { isBetter, madeWith, modelStrength } from './made-with';
import { isSameBook } from './next-chapter';
import { NOT_STARTED } from './reading-place';
import { isSameTitle, type SharedBook } from './shared-library';

export interface ArrivedBook { title: string; author: string; state: StoredBookState }

/** Reads a .castatlas file. The reader hasn't said how far they are, so nothing of it may be shown yet. */
export function readBookFile(text: string): ArrivedBook {
  let payload: { version?: number; title?: string; author?: string; state?: unknown };
  try { payload = fromFile(JSON.parse(text)); } catch { throw new Error('This file is damaged, or it isn’t a Cast Atlas book file.'); }
  const { title, author } = payload ?? {};
  if (!title || !author) throw new Error('This isn’t a Cast Atlas book file.');

  // Version 2 is from before series, and kept everything in `state`.
  let saved: Partial<StoredBookState> & { excludedChapters?: number[]; parentArcs?: ParentArc[] };
  if (payload.version === 3) saved = payload as unknown as BookExport;
  else if (payload.version === 2 && payload.state && typeof payload.state === 'object') saved = payload.state;
  else throw new Error('This isn’t a Cast Atlas book file.');

  const snapshots = saved.snapshots ?? [];
  const container: BookContainer = saved.container ?? {
    books: [{
      index: 0, title, chapterStart: 0, chapterEnd: Math.max(0, (saved.bookMeta?.chapters?.length ?? 0) - 1),
      excludedChapters: saved.excludedChapters ?? [], confirmed: false, ...(saved.parentArcs && { parentArcs: saved.parentArcs }),
    }],
    unassignedChapters: [],
  };
  return {
    title, author,
    state: {
      lastAnalyzedIndex: snapshots.length ? Math.max(...snapshots.map((s) => s.index)) : -2,
      result: saved.result ?? { characters: [], summary: '' },
      snapshots, bookMeta: saved.bookMeta, container,
      ...(snapshots.length && { readingBookmark: NOT_STARTED }),
    },
  };
}

/** Why a copy can't be replaced without losing something: it is of another edition, or goes further. */
export type Obstacle = 'edition' | 'shorter';

/**
 * The reader's copy with the analysis of the one that arrived. Their place, group and the book's text stay. Their
 * corrections go, and so do the answers that made them: undoing one would bring back names from the old analysis.
 */
export function replaceAnalysis(mine: StoredBookState, theirs: StoredBookState): StoredBookState | Obstacle {
  const [a, b] = [mine.bookMeta?.chapters ?? [], theirs.bookMeta?.chapters ?? []];
  if (theirs.lastAnalyzedIndex < mine.lastAnalyzedIndex || b.length < a.length) return 'shorter';
  // A series may have got another book since. The bookmark is a position, so what comes before must be the same.
  if (!isSameBook(a, b.slice(0, a.length))) return 'edition';
  // The text is stored by chapter ID, and another file of the same book may have other IDs.
  const chapters = b.map((c, i) => (a[i] ? { ...c, id: a[i].id, ...(a[i].preview && { preview: a[i].preview }) } : c));
  const distinct = new Set(chapters.map((c) => c.id)).size === chapters.length;
  const { readingPosition, followed, focusBooks, chapterRange } = mine;
  return {
    ...theirs,
    bookMeta: { ...theirs.bookMeta!, chapters: distinct ? chapters : b },
    // Without a bookmark the last analyzed chapter counts as read, which now would be the end of the book.
    readingBookmark: Math.max(NOT_STARTED, mine.readingBookmark ?? mine.lastAnalyzedIndex),
    ...(readingPosition && { readingPosition }),
    ...(followed && { followed }),
    ...(focusBooks && { focusBooks }),
    ...(chapterRange && a.length === b.length && { chapterRange }),
  };
}

/** The reader's own copy of a library book. */
export const ownCopy = (shared: SharedBook, saved: SavedBookEntry[]) =>
  saved.find((b) => b.library?.path === shared.path) ?? saved.find((b) => isSameTitle(b, shared));

/** Whether the library's version would give the reader something: a newer one than they took, more chapters or a better model. */
export function hasUpdate(shared: SharedBook, mine: StoredBookState): boolean {
  const own = madeWith(mine.snapshots), theirs = shared.madeWith;
  // Nobody's chapters by a stronger model are swapped for weaker ones, even if the library has more.
  if (!theirs || theirs.chapters < own.chapters || (modelStrength(own.model) ?? 0) > (modelStrength(theirs.model) ?? Infinity)) return false;
  if (mine.library?.path === shared.path) return mine.library.sha !== shared.sha;
  return theirs.chapters > own.chapters || isBetter(theirs, own);
}

/**
 * What to tell someone who wants to share a book. Everything but `unfinished` can be sent: for a book the library
 * has, even a few chapters may be an improvement, and whoever checks them decides.
 */
export type ShareCheck = { kind: 'new' | 'better' | 'same' | 'unfinished' | 'shorter' } | { kind: 'part'; series: string };

export function checkShare(title: string, author: string, state: StoredBookState, library: SharedBook[]): ShareCheck {
  const range = state.chapterRange;
  const story = (state.container?.books ?? []).filter((b) => !b.excluded)
    .flatMap((b) => Array.from({ length: b.chapterEnd - b.chapterStart + 1 }, (_, i) => b.chapterStart + i).filter((i) => !b.excludedChapters.includes(i)))
    .filter((i) => !range || (i >= range.start && i <= range.end));
  const done = new Set(state.snapshots.map((s) => s.index));
  // Like isFinished: a chapter or two may have failed, but the end has to be there.
  const finished = story.length > 0 && done.has(Math.max(...story)) && story.filter((i) => done.has(i)).length >= 0.9 * story.length;
  const theirs = library.find((b) => isSameTitle(b, { title, author }));
  if (!theirs) {
    const series = library.find((b) => b.books?.some((t) => isSameTitle({ title: t, author: b.author }, { title, author })));
    return series && done.size ? { kind: 'part', series: series.title } : { kind: finished ? 'new' : 'unfinished' };
  }
  const own = madeWith(state.snapshots);
  if (!own.chapters) return { kind: 'unfinished' };
  if (!finished || own.chapters < (theirs.madeWith?.chapters ?? 0)) return { kind: 'shorter' };
  return { kind: own.chapters > (theirs.madeWith?.chapters ?? Infinity) || isBetter(own, theirs.madeWith) ? 'better' : 'same' };
}
