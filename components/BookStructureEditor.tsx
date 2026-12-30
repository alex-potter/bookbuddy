'use client';

import { shortTitle } from '@/lib/normalize-title';
import { useBackToClose } from '@/lib/use-back-to-close';
import { useState } from 'react';
import type { BookContainer, BookDefinition } from '@/types';
import { mergeToSingleBook } from '@/lib/series';

interface Props {
  container: BookContainer;
  chapters: Array<{
    order: number;
    title: string;
    bookIndex?: number;
    preview?: string;
    contentType?: 'story' | 'front-matter' | 'back-matter' | 'structural';
  }>;
  onSave: (container: BookContainer) => void;
  onClose: () => void;
  mode: 'setup' | 'manage';
  onReextract?: (chapterOrders: number[]) => Promise<Map<number, { title: string; preview?: string }>>;
  lockedBookIndices?: Set<number>;
  /** Signs that the chapters may be wrong (`lib/chapter-check.ts`). */
  doubts?: string[];
  onReport?: () => void;
}

/** One reason is enough to make a reader look. */
const DOUBTS: Record<string, string> = {
  few: 'Hardly any were found.',
  'one-huge': 'One is far longer than the others, so it may hold several.',
  'cut-by-size': 'They are all the same length, so the file seems to be cut up without regard to chapters.',
  'numbers-missing': 'Some chapter numbers are missing.',
  'mid-sentence': 'Some begin in the middle of a sentence.',
  'headings-inside': 'Some seem to have other chapters inside them.',
  tiny: 'Many are very short.',
};

export default function BookStructureEditor({ container, chapters, onSave, onClose, mode, onReextract, lockedBookIndices, doubts, onReport }: Props) {
  useBackToClose(onClose);
  const [books, setBooks] = useState<BookDefinition[]>(() => [...container.books].sort((a, b) => a.index - b.index));
  const [editingTitle, setEditingTitle] = useState<number | null>(null);
  const [expandedBook, setExpandedBook] = useState<number | null>(null);
  const [splitMode, setSplitMode] = useState<number | null>(null); // bookIndex being split
  const [localChapters, setLocalChapters] = useState(chapters);

  const assignedOrders = new Set<number>();
  for (const b of books) {
    for (let o = b.chapterStart; o <= b.chapterEnd; o++) assignedOrders.add(o);
  }
  const unassigned = localChapters.filter((ch) => !assignedOrders.has(ch.order));

  function getChapterTitle(order: number): string {
    return localChapters.find((ch) => ch.order === order)?.title ?? `Chapter ${order + 1}`;
  }

  function getContentTypeLabel(order: number): string | null {
    const ch = localChapters.find((c) => c.order === order);
    if (!ch?.contentType || ch.contentType === 'story') return null;
    return ch.contentType.replace('-', ' ');
  }

  function getChapterPreview(order: number): string | null {
    return localChapters.find((c) => c.order === order)?.preview ?? null;
  }

  function handleMergeAll() {
    const merged = mergeToSingleBook(
      { books, unassignedChapters: unassigned.map((ch) => ch.order) },
      books[0]?.title,
    );
    setBooks(merged.books);
  }

  function handleConfirmAll() {
    const confirmed = books.map((b) => {
      const nonStoryOrders: number[] = [];
      for (let o = b.chapterStart; o <= b.chapterEnd; o++) {
        const ch = localChapters.find((c) => c.order === o);
        if (ch?.contentType && ch.contentType !== 'story' && !b.excludedChapters.includes(o)) {
          nonStoryOrders.push(o);
        }
      }
      return {
        ...b,
        confirmed: true,
        excludedChapters: [...b.excludedChapters, ...nonStoryOrders],
      };
    });
    setBooks(confirmed);
    onSave({ ...container, books: confirmed, unassignedChapters: unassigned.map((ch) => ch.order) });
  }

  function handleUpdateBook(index: number, updates: Partial<BookDefinition>) {
    setBooks((prev) => prev.map((b) => b.index === index ? { ...b, ...updates } : b));
  }

  function handleToggleExcluded(bookIndex: number, chapterOrder: number) {
    setBooks((prev) => prev.map((b) => {
      if (b.index !== bookIndex) return b;
      const excluded = new Set(b.excludedChapters);
      if (excluded.has(chapterOrder)) excluded.delete(chapterOrder); else excluded.add(chapterOrder);
      return { ...b, excludedChapters: [...excluded] };
    }));
  }

  function handleSplitBook(bookIndex: number, splitAtOrder: number) {
    const book = books.find((b) => b.index === bookIndex);
    if (!book || splitAtOrder <= book.chapterStart || splitAtOrder > book.chapterEnd) return;
    const originalRange = { start: book.chapterStart, end: book.chapterEnd };

    setBooks((prev) => {
      const prevBook = prev.find((b) => b.index === bookIndex);
      if (!prevBook) return prev;

      const maxIdx = Math.max(...prev.map((b) => b.index));
      const book1: BookDefinition = {
        ...prevBook,
        chapterEnd: splitAtOrder - 1,
        excludedChapters: prevBook.excludedChapters.filter((o) => o < splitAtOrder),
        parentArcs: undefined,
        arcGroupingHash: undefined,
      };
      const book2: BookDefinition = {
        index: maxIdx + 1,
        title: `Book ${maxIdx + 2}`,
        chapterStart: splitAtOrder,
        chapterEnd: prevBook.chapterEnd,
        excludedChapters: prevBook.excludedChapters.filter((o) => o >= splitAtOrder),
        confirmed: false,
      };
      return [...prev.filter((b) => b.index !== bookIndex), book1, book2].sort((a, b) => a.chapterStart - b.chapterStart);
    });
    triggerReextract([originalRange]);
  }

  function handleMergeWithNext(bookIndex: number) {
    setBooks((prev) => {
      const sorted = [...prev].sort((a, b) => a.chapterStart - b.chapterStart);
      const idx = sorted.findIndex((b) => b.index === bookIndex);
      if (idx < 0 || idx >= sorted.length - 1) return prev;

      const current = sorted[idx];
      const next = sorted[idx + 1];
      const merged: BookDefinition = {
        ...current,
        chapterEnd: next.chapterEnd,
        excludedChapters: [...current.excludedChapters, ...next.excludedChapters],
        parentArcs: undefined,
        arcGroupingHash: undefined,
      };
      return prev.filter((b) => b.index !== next.index).map((b) => b.index === bookIndex ? merged : b);
    });
  }

  function handleCreateBookFromUnassigned() {
    if (unassigned.length === 0) return;
    const orders = unassigned.map((ch) => ch.order).sort((a, b) => a - b);
    const maxIdx = books.length > 0 ? Math.max(...books.map((b) => b.index)) + 1 : 0;
    const newBook: BookDefinition = {
      index: maxIdx,
      title: `Book ${maxIdx + 1}`,
      chapterStart: orders[0],
      chapterEnd: orders[orders.length - 1],
      excludedChapters: [],
      confirmed: false,
    };
    setBooks((prev) => [...prev, newBook].sort((a, b) => a.chapterStart - b.chapterStart));
  }

  function handleExpandEnd(bookIndex: number) {
    const sorted = [...books].sort((a, b) => a.chapterStart - b.chapterStart);
    const idx = sorted.findIndex((b) => b.index === bookIndex);
    if (idx < 0) return;
    const book = sorted[idx];
    const newEnd = book.chapterEnd + 1;
    const chapterExists = localChapters.some((ch) => ch.order === newEnd);
    if (!chapterExists) return;

    const nextBook = sorted[idx + 1];
    if (nextBook && newEnd >= nextBook.chapterStart && nextBook.chapterStart >= nextBook.chapterEnd) return;

    setBooks((prev) => prev.map((b) => {
      if (b.index === bookIndex) return { ...b, chapterEnd: newEnd, parentArcs: undefined, arcGroupingHash: undefined };
      if (nextBook && b.index === nextBook.index && newEnd >= nextBook.chapterStart) {
        return { ...b, chapterStart: newEnd + 1, excludedChapters: b.excludedChapters.filter((o) => o > newEnd), parentArcs: undefined, arcGroupingHash: undefined };
      }
      return b;
    }));
    triggerReextract([{ start: book.chapterStart, end: newEnd }]);
  }

  function handleShrinkEnd(bookIndex: number) {
    const book = books.find((b) => b.index === bookIndex);
    if (!book || book.chapterStart >= book.chapterEnd) return;

    setBooks((prev) => prev.map((b) => b.index === bookIndex ? {
      ...b,
      chapterEnd: book.chapterEnd - 1,
      excludedChapters: b.excludedChapters.filter((o) => o < book.chapterEnd),
      parentArcs: undefined,
      arcGroupingHash: undefined,
    } : b));
    triggerReextract([{ start: book.chapterStart, end: book.chapterEnd - 1 }]);
  }

  function handleExpandStart(bookIndex: number) {
    const sorted = [...books].sort((a, b) => a.chapterStart - b.chapterStart);
    const idx = sorted.findIndex((b) => b.index === bookIndex);
    if (idx < 0) return;
    const book = sorted[idx];
    const newStart = book.chapterStart - 1;
    const chapterExists = localChapters.some((ch) => ch.order === newStart);
    if (!chapterExists || newStart < 0) return;

    const prevBook = sorted[idx - 1];
    if (prevBook && newStart <= prevBook.chapterEnd && prevBook.chapterStart >= prevBook.chapterEnd) return;

    setBooks((prev) => prev.map((b) => {
      if (b.index === bookIndex) return { ...b, chapterStart: newStart, parentArcs: undefined, arcGroupingHash: undefined };
      if (prevBook && b.index === prevBook.index && newStart <= prevBook.chapterEnd) {
        return { ...b, chapterEnd: newStart - 1, excludedChapters: b.excludedChapters.filter((o) => o < newStart), parentArcs: undefined, arcGroupingHash: undefined };
      }
      return b;
    }));
    triggerReextract([{ start: newStart, end: book.chapterEnd }]);
  }

  function handleShrinkStart(bookIndex: number) {
    const book = books.find((b) => b.index === bookIndex);
    if (!book || book.chapterStart >= book.chapterEnd) return;

    setBooks((prev) => prev.map((b) => b.index === bookIndex ? {
      ...b,
      chapterStart: book.chapterStart + 1,
      excludedChapters: b.excludedChapters.filter((o) => o > book.chapterStart),
      parentArcs: undefined,
      arcGroupingHash: undefined,
    } : b));
    triggerReextract([{ start: book.chapterStart + 1, end: book.chapterEnd }]);
  }

  async function triggerReextract(ranges: Array<{ start: number; end: number }>) {
    if (!onReextract) return;
    const partNOrders: number[] = [];
    for (const range of ranges) {
      for (let o = range.start; o <= range.end; o++) {
        const title = localChapters.find((ch) => ch.order === o)?.title ?? '';
        if (/^Part \d+$/.test(title)) partNOrders.push(o);
      }
    }
    if (partNOrders.length === 0) return;

    const newTitles = await onReextract(partNOrders);
    if (newTitles.size === 0) return;
    setLocalChapters((prev) => prev.map((ch) => {
      const update = newTitles.get(ch.order);
      if (!update) return ch;
      return { ...ch, title: update.title, preview: update.preview ?? ch.preview };
    }));
  }

  function handleSave() {
    const reindexed = [...books].sort((a, b) => a.chapterStart - b.chapterStart).map((b, i) => ({ ...b, index: i }));
    const assignedSet = new Set<number>();
    for (const b of reindexed) {
      for (let o = b.chapterStart; o <= b.chapterEnd; o++) assignedSet.add(o);
    }
    const newUnassigned = localChapters.filter((ch) => !assignedSet.has(ch.order)).map((ch) => ch.order);
    onSave({ ...container, books: reindexed, unassignedChapters: newUnassigned });
  }

  /** The first or last chapter that will be read, not the cover or the glossary. */
  const storyTitle = (book: BookDefinition, end: 'first' | 'last') => {
    const step = end === 'first' ? 1 : -1;
    let order = end === 'first' ? book.chapterStart : book.chapterEnd;
    while (book.excludedChapters.includes(order) && order + step >= book.chapterStart && order + step <= book.chapterEnd) order += step;
    return shortTitle(getChapterTitle(order));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70" onClick={onClose}>
      <div
        className="bg-paper-raised border border-border rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 pb-3 border-b border-border">
          <div>
            <h2 className="font-bold text-ink text-base">
              {mode === 'setup'
                ? (books.length > 1 ? `${books.length} books in this file` : 'Check the chapters')
                : (books.length > 1 ? 'Books in this series' : 'Chapters in this book')}
            </h2>
            <p className="text-xs text-ink-soft mt-0.5">
              {books.length > 1 ? 'Untick any you don’t want, and tap one to see its chapters.' : 'Covers, notes and glossaries are left out.'}
            </p>
          </div>
          <button
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center text-ink-soft hover:text-ink transition-colors text-lg "
          >
            ✕
          </button>
        </div>

        {/* Book List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {mode === 'setup' && !!doubts?.length && (
            <div role="note" className="rounded-xl border border-amber/40 bg-amber/10 p-3 text-[13px] leading-relaxed text-ink">
              {doubts.every((d) => d === 'untitled') ? (
                <p>This file doesn’t name its chapters, so Cast Atlas numbered them. The numbers may not match your book.</p>
              ) : (
                <>
                  <p className="font-semibold">These chapters may not be right.</p>
                  <p>{doubts.map((d) => DOUBTS[d]).find(Boolean)} Compare the list with the contents page of your book. If it’s wrong, another copy of the book often works better.</p>
                </>
              )}
            </div>
          )}
          {books.length > 1 && (
            <button
              onClick={handleMergeAll}
              className="w-full py-2.5 rounded-xl border border-rust/50 text-rust text-sm font-medium hover:bg-rust/10 transition-colors"
            >
              Treat as single book
            </button>
          )}
          {[...books].sort((a, b) => a.chapterStart - b.chapterStart).map((book) => {
            const chapterCount = book.chapterEnd - book.chapterStart + 1 - book.excludedChapters.length;
            const isExpanded = expandedBook === book.index;
            const isLocked = lockedBookIndices?.has(book.index) ?? false;

            return (
              <div key={book.index} className="border border-border rounded-xl overflow-hidden">
                {/* Book Header */}
                <div
                  className={`flex items-center gap-3 px-4 py-3 transition-colors ${isLocked ? 'opacity-60' : 'cursor-pointer hover:bg-paper-raised '}`}
                  onClick={() => { if (!isLocked) setExpandedBook(isExpanded ? null : book.index); }}
                >
                  {!isLocked && (
                    <input
                      type="checkbox"
                      checked={!book.excluded}
                      onChange={(e) => { e.stopPropagation(); handleUpdateBook(book.index, { excluded: !book.excluded }); }}
                      onClick={(e) => e.stopPropagation()}
                      className="rounded border-border text-rust focus:ring-rust/30 flex-shrink-0"
                      title={book.excluded ? 'Include this book' : 'Exclude this book'}
                    />
                  )}
                  <svg
                    className={`w-3 h-3 text-ink-soft transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                    viewBox="0 0 6 10" fill="currentColor"
                  >
                    <path d="M0 0l6 5-6 5V0z" />
                  </svg>
                  <div className="flex-1 min-w-0">
                    {editingTitle === book.index ? (
                      <input
                        autoFocus
                        className="w-full bg-transparent text-sm font-medium text-ink outline-none border-b border-rust"
                        defaultValue={book.title}
                        onBlur={(e) => { handleUpdateBook(book.index, { title: e.target.value }); setEditingTitle(null); }}
                        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                        onClick={(e) => e.stopPropagation()}
                      />
                    ) : (
                      <div className="flex items-center gap-1.5 min-w-0">
                        <p
                          className={`line-clamp-2 text-sm font-medium leading-snug ${book.excluded ? 'text-ink-soft line-through' : 'text-ink '}`}
                        >
                          {book.title}
                        </p>
                        {!isLocked && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setEditingTitle(book.index); }}
                            className="flex h-11 w-11 items-center justify-center flex-shrink-0 text-ink-soft hover:text-rust transition-colors"
                            title="Rename book"
                            aria-label="Rename book"
                          >
                            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                            </svg>
                          </button>
                        )}
                      </div>
                    )}
                    <p className={`text-xs mt-0.5 ${book.excluded ? 'text-ink-soft ' : 'text-ink-soft '}`}>
                      {chapterCount} chapter{chapterCount === 1 ? '' : 's'}, “{storyTitle(book, 'first')}” to “{storyTitle(book, 'last')}”
                    </p>
                  </div>
                  {isLocked ? (
                    <span className="text-xs text-ok font-medium flex-shrink-0">Confirmed</span>
                  ) : null}
                </div>

                {/* Expanded: Chapter List + Actions */}
                {isExpanded && !isLocked && (
                  <div className="border-t border-border px-4 py-3 space-y-2">
                    {splitMode === book.index && (
                      <p className="text-xs text-rust font-medium pb-1">
                        Tap where the next book starts
                      </p>
                    )}
                    {splitMode !== book.index && (
                      <div className="flex items-center gap-1 pb-1">
                        <button
                          onClick={() => handleExpandStart(book.index)}
                          className="min-h-11 text-xs text-ink-soft px-2"
                          title="Absorb previous chapter"
                        >
                          &#x25B2; Expand start
                        </button>
                        <button
                          onClick={() => handleShrinkStart(book.index)}
                          className="min-h-11 text-xs text-ink-soft px-2"
                          title="Release first chapter"
                        >
                          &#x25BC; Shrink start
                        </button>
                      </div>
                    )}
                    <div className="max-h-64 overflow-y-auto">
                      {Array.from({ length: book.chapterEnd - book.chapterStart + 1 }, (_, j) => {
                        const order = book.chapterStart + j;
                        const isExcluded = book.excludedChapters.includes(order);
                        const typeLabel = getContentTypeLabel(order);
                        const preview = getChapterPreview(order);
                        const isSplittable = splitMode === book.index && order > book.chapterStart;
                        return (
                          <label
                            key={order}
                            className={`flex min-h-11 items-start gap-3 py-2.5 text-[13px] cursor-pointer ${isSplittable ? 'hover:bg-rust/10 rounded px-1 -mx-1 py-0.5' : ''}`}
                            onClick={(e) => {
                              if (isSplittable) {
                                e.preventDefault();
                                handleSplitBook(book.index, order);
                                setSplitMode(null);
                              }
                            }}
                          >
                            {splitMode !== book.index && (
                              <input
                                type="checkbox"
                                checked={!isExcluded}
                                onChange={() => handleToggleExcluded(book.index, order)}
                                className="rounded border-border text-rust focus:ring-rust/30 mt-0.5"
                              />
                            )}
                            {isSplittable && (
                              <span className="text-rust mt-0.5 flex-shrink-0">&#x2192;</span>
                            )}
                            {splitMode === book.index && order === book.chapterStart && (
                              <span className="text-ink-soft mt-0.5 flex-shrink-0">&middot;</span>
                            )}
                            <div className="flex-1 min-w-0">
                              <span className={`truncate block ${isExcluded ? 'text-ink-soft line-through' : typeLabel ? 'text-ink-soft italic' : 'text-ink-soft '}`}>
                                {getChapterTitle(order)}
                                {typeLabel && (
                                  <span className="ml-1.5 text-[11px] text-ink-soft font-medium">
                                    {typeLabel}
                                  </span>
                                )}
                              </span>
                              {preview && /^Part \d+$/.test(getChapterTitle(order)) && (
                                <span className="text-[11px] text-ink-soft truncate block">
                                  {preview}
                                </span>
                              )}
                            </div>
                          </label>
                        );
                      })}
                    </div>

                    {splitMode !== book.index && (
                      <div className="flex items-center gap-1 pt-1">
                        <button
                          onClick={() => handleShrinkEnd(book.index)}
                          className="min-h-11 text-xs text-ink-soft px-2"
                          title="Release last chapter"
                        >
                          &#x25B2; Shrink end
                        </button>
                        <button
                          onClick={() => handleExpandEnd(book.index)}
                          className="min-h-11 text-xs text-ink-soft px-2"
                          title="Absorb next chapter"
                        >
                          &#x25BC; Expand end
                        </button>
                      </div>
                    )}

                    <div className="flex gap-2 pt-2 border-t border-border">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (splitMode === book.index) {
                            setSplitMode(null);
                          } else {
                            setSplitMode(book.index);
                            setExpandedBook(book.index);
                          }
                        }}
                        className={`text-xs transition-colors ${splitMode === book.index ? 'text-rust font-medium' : 'text-ink-soft hover:text-ink '}`}
                      >
                        {splitMode === book.index ? 'Cancel split' : 'Split'}
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); handleMergeWithNext(book.index); }}
                        className="text-xs text-ink-soft hover:text-ink transition-colors"
                      >
                        Merge with next
                      </button>
                      <button
                        onClick={(e) => { e.stopPropagation(); handleUpdateBook(book.index, { confirmed: !book.confirmed }); }}
                        className={`text-xs transition-colors ${book.confirmed ? 'text-ok hover:text-ok' : 'text-rust hover:text-rust'}`}
                      >
                        {book.confirmed ? 'Confirmed' : 'Confirm'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* Unassigned chapters */}
          {unassigned.length > 0 && (
            <div className="border border-dashed border-border rounded-xl p-4">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-medium text-ink-soft">Unassigned Chapters</p>
                <button
                  onClick={handleCreateBookFromUnassigned}
                  className="text-xs text-rust hover:text-rust font-medium transition-colors"
                >
                  Create book
                </button>
              </div>
              <div className="space-y-1 max-h-24 overflow-y-auto">
                {unassigned.map((ch) => (
                  <p key={ch.order} className="text-xs text-ink-soft truncate">
                    {ch.title}
                  </p>
                ))}
              </div>
            </div>
          )}
          {mode === 'setup' && onReport && <button onClick={onReport} className="min-h-11 w-full text-[13px] text-ink-soft underline">The chapters look wrong? Tell us</button>}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between p-5 pt-3 border-t border-border">
          {mode === 'setup' ? (
            <button
              onClick={handleConfirmAll}
              className="px-5 py-2 rounded-xl bg-rust text-white text-sm font-medium hover:bg-rust transition-colors"
            >
              Looks right
            </button>
          ) : (
            <button
              onClick={handleSave}
              className="px-5 py-2 rounded-xl bg-rust text-white text-sm font-medium hover:bg-rust transition-colors"
            >
              Save Changes
            </button>
          )}
          <button
            onClick={onClose}
            className="text-sm text-ink-soft hover:text-ink transition-colors"
          >
            {mode === 'setup' ? 'Skip' : 'Cancel'}
          </button>
        </div>
      </div>
    </div>
  );
}
