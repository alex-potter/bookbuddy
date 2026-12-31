'use client';

import { useBackToClose } from '@/lib/use-back-to-close';
import { Fragment } from 'react';
import { normalizeTitle } from '@/lib/normalize-title';
import { NOT_STARTED } from '@/lib/reading-place';
import type { EbookChapter } from '@/types';

interface Props {
  chapters: EbookChapter[];
  onSelect: (chapterIndex: number) => void;
  onClose: () => void;
  /** For exploring a finished book. */
  onShowAll: () => void;
  visibleChapterOrders?: Set<number> | null;
}

/** Asked once, when a shared book is opened: it holds the whole story, so the app has to know where to stop. */
export default function BookmarkModal({ chapters, onSelect, onClose, onShowAll, visibleChapterOrders }: Props) {
  useBackToClose(onClose);
  const hasBooks = new Set(chapters.map((c) => c.bookIndex)).size > 1;
  const row = 'min-h-12 w-full truncate rounded-xl px-3 text-left text-[15px] text-ink';
  const shown = chapters.flatMap((ch, i) => (!visibleChapterOrders || visibleChapterOrders.has(i) ? [{ ch, i }] : []));
  return (
    <div className="safe-screen fixed inset-0 z-50 flex flex-col bg-paper">
      <header className="flex flex-shrink-0 items-start gap-3 border-b border-border bg-paper-raised py-3 pl-5 pr-2">
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold leading-snug text-ink">Where are you in this book?</h1>
          <p className="text-[13px] text-ink-soft">Tap the last chapter you finished. Nothing after it is shown.</p>
        </div>
        <button onClick={onClose} aria-label="Close" className="h-11 w-11 flex-shrink-0 text-ink-soft">✕</button>
      </header>
      <div className="flex-1 overflow-y-auto p-3">
        <button onClick={() => onSelect(NOT_STARTED)} className={row}>I haven’t started yet</button>
        <button onClick={onShowAll} className={`${row} mb-2`}>I’ve finished it. Show me everything</button>
        <div className="border-t border-border pt-2">
          {shown.map(({ ch, i }, n) => (
            <Fragment key={ch.id}>
              {hasBooks && ch.bookTitle && ch.bookIndex !== shown[n - 1]?.ch.bookIndex && <p className="px-3 pb-1 pt-4 text-[13px] font-semibold text-ink-soft">{ch.bookTitle}</p>}
              <button onClick={() => onSelect(i)} className={row}>{normalizeTitle(ch.title)}</button>
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}
