'use client';

import { useBackToClose } from '@/lib/use-back-to-close';
import { Fragment, useEffect, useRef } from 'react';
import { normalizeTitle } from '@/lib/normalize-title';
import BookBuddyIcon from '@/components/BookBuddyIcon';
import type { EbookChapter } from '@/types';

interface Props {
  chapters: EbookChapter[];
  currentBookmark: number | null;
  mode: 'import' | 'update';
  onSelect: (chapterIndex: number | null) => void;
  onClose: () => void;
  /** For exploring a finished book. */
  onShowAll?: () => void;
  visibleChapterOrders?: Set<number> | null;
}

export default function BookmarkModal({ chapters, currentBookmark, mode, onSelect, onClose, onShowAll, visibleChapterOrders }: Props) {
  useBackToClose(onClose);
  const here = useRef<HTMLButtonElement>(null);
  useEffect(() => { here.current?.scrollIntoView({ block: 'center' }); }, []);
  return (
    <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${mode === 'import' ? 'bg-paper' : 'bg-black/50'}`} onClick={mode === 'import' ? undefined : onClose}>
      <div
        className="bg-paper-raised border border-border rounded-2xl w-full max-w-md p-6 max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-bold text-ink text-base">
            {mode === 'import' ? 'Where are you in this book?' : 'Update your bookmark'}
          </h2>
          <button
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center text-ink-dim hover:text-ink transition-colors text-lg "
          >
            ✕
          </button>
        </div>

        <p className="text-xs text-ink-dim mb-3">
          {mode === 'import'
            ? 'Set your reading position to avoid spoilers.'
            : 'Tap the last chapter you finished.'}
        </p>

        {/* Chapter list */}
        <div className="overflow-y-auto flex-1 -mx-2">
          {/* "I haven't started yet" option */}
          <button
            onClick={() => onSelect(0)}
            className={`w-full text-left px-3 py-3 text-sm rounded-lg transition-colors flex items-center gap-2 ${
              currentBookmark === 0
                ? 'bg-rust/15 text-rust font-medium'
                : 'text-ink-soft hover:bg-paper-dark'
            }`}
          >
            <BookBuddyIcon className="w-5 h-5 flex-shrink-0 text-rust" />
            I haven&apos;t started yet
          </button>
          {mode === 'import' && onShowAll && (
            <button onClick={onShowAll} className="w-full rounded-lg px-3 py-3 text-left text-sm text-ink-soft">
              I&apos;ve finished it. Show me everything
            </button>
          )}

          {(() => {
            const isOmnibus =
              chapters.some((c) => c.bookIndex !== undefined) &&
              new Set(chapters.map((c) => c.bookIndex)).size > 1;
            let lastBookIdx: number | undefined;
            return chapters.map((ch, i) => {
              if (visibleChapterOrders && !visibleChapterOrders.has(i)) return null;
              const showHeader = isOmnibus && ch.bookIndex !== lastBookIdx;
              lastBookIdx = ch.bookIndex;
              return (
                <Fragment key={i}>
                  {showHeader && ch.bookTitle && (
                    <div className="px-3 pt-4 pb-1 text-[11px] font-semibold text-ink-dim">
                      {ch.bookTitle}
                    </div>
                  )}
                  <button
                    ref={i === currentBookmark ? here : undefined}
                    onClick={() => onSelect(i)}
                    className={`w-full text-left px-3 py-3 text-sm rounded-lg transition-colors truncate ${
                      i === currentBookmark
                        ? 'bg-rust/15 text-rust font-medium'
                        : 'text-ink-soft hover:bg-paper-dark'
                    }`}
                  >
                    {normalizeTitle(ch.title)}
                  </button>
                </Fragment>
              );
            });
          })()}

          {/* Clear bookmark — update mode only */}
          {mode === 'update' && currentBookmark != null && (
            <button
              onClick={() => onSelect(null)}
              className="w-full text-left px-3 py-3 text-sm rounded-lg transition-colors text-danger hover:bg-danger/10 mt-2 border-t border-border pt-3 "
            >
              Clear bookmark
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
