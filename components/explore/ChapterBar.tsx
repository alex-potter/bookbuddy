'use client';

import { normalizeTitle } from '@/lib/normalize-title';
import type { Progress } from '@/components/workshop/ChapterList';

export interface NextChapter {
  title: string;
  /** Chapters the AI has to read first. */
  count: number;
  needsText?: boolean;
}

export interface ChapterMoment {
  title: string;
  /** Under the title: where in the chapter, or that the reader is looking back. */
  note: string;
  onBack?: () => void;
  backLabel?: string;
  /** Set while looking back. Without it the reader is at their bookmark, and `next` is offered. */
  onForward?: () => void;
  forwardLabel?: string;
}

interface Props extends ChapterMoment {
  onList: () => void;
  next: NextChapter | null;
  onNext: () => void;
  /** In the middle of the chapter, which goes on before the next one. */
  isPartway?: boolean;
  progress: Progress | null;
  onStop: () => void;
  /** The AI is busy, and will be asked again. */
  waiting?: boolean;
  stopping?: boolean;
  /** Set for a moment after the bookmark moved. */
  onUndo?: () => void;
}

const Arrow = ({ back }: { back?: boolean }) => <svg aria-hidden viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={back ? 'M10 3 5 8l5 5' : 'm6 3 5 5-5 5'} /></svg>;

/** The same on every tab, in the same place: which chapter this is, and the way to the next one. */
export default function ChapterBar({ title, note, onList, onBack, backLabel = 'Previous chapter', onForward, forwardLabel = 'Next chapter', next, onNext, isPartway, progress, onStop, waiting, stopping, onUndo }: Props) {
  const side = 'flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-xl text-ink-soft disabled:opacity-25';
  return (
    <div className="relative flex-shrink-0 border-t border-border bg-paper-raised lg:pl-16">
      {onUndo && (
        // Over what is above, so the map doesn't change size.
        <div role="status" className="absolute inset-x-3 bottom-full z-30 mb-2 flex items-center gap-3 rounded-xl border border-border bg-paper-raised pl-4 pr-1 shadow-lg lg:left-20">
          <p className="min-w-0 flex-1 truncate text-[13px] text-ink-soft">Your bookmark moved to this chapter</p>
          <button onClick={onUndo} className="min-h-11 px-4 text-sm font-semibold text-rust">Undo</button>
        </div>
      )}
      <div className="flex min-h-[60px] items-center gap-1 px-1.5 py-1.5">
        {progress ? (
          <>
            <div className="min-w-0 flex-1 px-2.5" aria-live="polite">
              <p className="truncate text-[13px] text-ink">{waiting ? 'The AI is busy. Trying again in a moment…' : <>{progress.chapterTitle ? `Reading ${normalizeTitle(progress.chapterTitle)}` : 'Getting ready…'}{progress.total > 1 ? ` · ${progress.current} of ${progress.total}` : ''}</>}</p>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper-dark"><div className="h-full bg-rust transition-all" style={{ width: `${(100 * Math.max(progress.current - 0.5, 0)) / Math.max(progress.total, 1)}%` }} /></div>
            </div>
            <button onClick={onStop} disabled={stopping} className="min-h-12 flex-shrink-0 rounded-xl border border-border px-4 text-sm text-ink-soft disabled:opacity-60">{stopping ? 'Stopping…' : 'Stop'}</button>
          </>
        ) : (
          <>
            <button onClick={onBack} disabled={!onBack} aria-label={backLabel} className={side}><Arrow back /></button>
            <button onClick={onList} aria-label={`${title}. Show all chapters`} className="min-h-12 min-w-0 flex-1 rounded-xl px-1 text-left">
              <span className="block truncate text-[15px] font-semibold leading-snug text-ink">{title}</span>
              <span className="block truncate text-xs leading-snug text-ink-soft">{note}</span>
            </button>
            {onForward ? (
              <button onClick={onForward} aria-label={forwardLabel} className={`${side} border border-border text-ink`}><Arrow /></button>
            ) : next ? (
              <button onClick={onNext} aria-label={next.needsText ? 'Add the book’s file to go on' : isPartway ? `I read on in ${normalizeTitle(next.title)}` : `I’ve read ${normalizeTitle(next.title)}`} className="flex min-h-12 flex-shrink-0 items-center gap-1.5 rounded-xl bg-rust pl-4 pr-3 text-sm font-semibold text-white">
                {next.needsText ? 'Add file' : isPartway ? 'I read on' : 'Next chapter'}<Arrow />
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
