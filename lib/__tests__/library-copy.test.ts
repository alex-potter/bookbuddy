import { describe, expect, it } from 'vitest';
import type { Snapshot, StoredBookState } from '@/types';
import { checkShare, hasUpdate, ownCopy, readBookFile, replaceAnalysis } from '@/lib/library-copy';
import { isSameTitle, type SharedBook } from '@/lib/shared-library';
import { NOT_STARTED, placeAt } from '@/lib/reading-place';

const titles = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'];
const book = (chapters: number, analyzed: number, more: Partial<StoredBookState> = {}, model = 'gemini-3.5-flash-lite', id = 'lib'): StoredBookState => {
  const snapshots = Array.from({ length: analyzed }, (_, index) => ({ index, model, result: { characters: [], summary: `${id} ${index}` } }) as unknown as Snapshot);
  return {
    lastAnalyzedIndex: analyzed ? analyzed - 1 : -2, snapshots, result: snapshots[analyzed - 1]?.result ?? { characters: [], summary: '' },
    bookMeta: { chapters: titles.slice(0, chapters).map((title, order) => ({ id: `${id}-${order}`, title, order })), books: [] } as never,
    container: { books: [{ index: 0, title: 'Dune', chapterStart: 0, chapterEnd: chapters - 1, excludedChapters: [], confirmed: true }], unassignedChapters: [] },
    ...more,
  };
};
const entry = (more: Partial<SharedBook> = {}): SharedBook => ({ path: 'books/a', sha: 'new', title: 'Dune', author: 'Frank Herbert', downloadUrl: '', madeWith: { chapters: 4, model: 'gemini-3.5-flash-lite' }, ...more });

describe('a book the reader has already', () => {
  it('keeps the bookmark and the text, and takes the new analysis', () => {
    const mine = book(4, 3, { readingBookmark: 1, followed: ['Paul'], answered: ['x'] }, undefined, 'own');
    const now = replaceAnalysis(mine, book(4, 4)) as StoredBookState;
    expect(now).toMatchObject({ readingBookmark: 1, followed: ['Paul'], lastAnalyzedIndex: 3 });
    expect(now.bookMeta!.chapters.map((c) => c.id)).toEqual(['own-0', 'own-1', 'own-2', 'own-3']);
    expect(now.answered).toBeUndefined();
    expect(placeAt(now, 99).result.summary).toBe('lib 1');
  });
  it('never shows the end to someone without a bookmark', () => {
    expect(replaceAnalysis(book(4, 2), book(4, 4))).toMatchObject({ readingBookmark: 1 });
    expect(replaceAnalysis(book(4, 0), book(4, 4))).toMatchObject({ readingBookmark: NOT_STARTED });
  });
  it('takes a series that got another book', () => {
    const now = replaceAnalysis(book(3, 3, { readingBookmark: 2, chapterRange: { start: 0, end: 2 } }), book(6, 6)) as StoredBookState;
    expect(now.bookMeta!.chapters).toHaveLength(6);
    expect(now).toMatchObject({ readingBookmark: 2 });
    expect(now.chapterRange).toBeUndefined();
  });
  it('leaves it alone when something would be lost', () => {
    expect(replaceAnalysis(book(4, 4), book(4, 3))).toBe('shorter');
    const other = book(4, 4);
    other.bookMeta!.chapters.forEach((c) => { c.title = `Part ${c.title}`; });
    expect(replaceAnalysis(book(4, 2), other)).toBe('edition');
  });
});

describe('a book file', () => {
  it('shows nothing until the reader says where they are', () => {
    const { state } = readBookFile(JSON.stringify({ version: 3, title: 'Dune', author: 'F', ...book(4, 4) }));
    expect(state).toMatchObject({ readingBookmark: NOT_STARTED, lastAnalyzedIndex: 3 });
  });
  it('says so when it is something else', () => {
    expect(() => readBookFile('<html>')).toThrow(/damaged/);
    expect(() => readBookFile('null')).toThrow(/isn’t a Cast Atlas/);
  });
});

describe('updates from the library', () => {
  it('offers a newer file of the same book, not the same one', () => {
    expect(hasUpdate(entry(), book(4, 4, { library: { path: 'books/a', sha: 'new' } }))).toBe(false);
    expect(hasUpdate(entry(), book(4, 4, { library: { path: 'books/a', sha: 'old' } }))).toBe(true);
  });
  it('offers the reader’s own book only what it lacks', () => {
    expect(hasUpdate(entry(), book(4, 2))).toBe(true);
    expect(hasUpdate(entry(), book(4, 4))).toBe(false);
    expect(hasUpdate(entry(), book(4, 4, {}, 'gemini-3.1-flash-lite'))).toBe(true);
    expect(hasUpdate(entry(), book(6, 6))).toBe(false);
    expect(hasUpdate(entry(), book(4, 2, {}, 'claude-opus-5'))).toBe(false);
  });
  it('finds the reader’s copy', () => {
    const saved = [{ title: 'Dune', author: 'Herbert, Frank', lastAnalyzedIndex: 1 }];
    expect(ownCopy(entry(), saved)).toBe(saved[0]);
    expect(isSameTitle({ title: 'The Stranger', author: 'Albert Camus' }, { title: 'The Stranger', author: 'Harlan Coben' })).toBe(false);
  });
});

describe('sharing', () => {
  const kind = (s: StoredBookState, library: SharedBook[], title = 'Dune') => checkShare(title, 'Frank Herbert', s, library).kind;
  it('takes finished books that the library lacks or has worse', () => {
    expect(kind(book(4, 4), [])).toBe('new');
    expect(kind(book(4, 3), [])).toBe('unfinished');
    expect(kind(book(4, 4, {}, 'gemini-4-flash-lite'), [entry()])).toBe('better');
    expect(kind(book(4, 4), [entry()])).toBe('same');
    expect(kind(book(3, 3), [entry()])).toBe('shorter');
    expect(kind(book(4, 2), [entry()])).toBe('shorter');
    expect(kind(book(4, 0), [entry()])).toBe('unfinished');
  });
  it('knows a book of a series', () => {
    expect(checkShare('Dune Messiah', 'Frank Herbert', book(4, 4), [entry({ title: 'Dune Chronicles', books: ['Dune', 'Dune Messiah'] })])).toEqual({ kind: 'part', series: 'Dune Chronicles' });
  });
});
