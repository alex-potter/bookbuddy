'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { normalizeTitle } from '@/lib/normalize-title';
import { useBackToClose } from '@/lib/use-back-to-close';
import type { EbookChapter } from '@/types';

export interface ChapterActions {
  /** Move the bookmark, and analyze what is missing up to there. */
  onReadUpTo: (index: number) => void;
  onShow: (index: number) => void;
  onRecap: (index: number) => void;
  /** Analyze this chapter and those after it again. */
  onAnalyzeAgain: (index: number) => void;
  onDeleteFrom: (index: number) => void;
}

export interface Progress { current: number; total: number; chapterTitle?: string; chapterIndex?: number }

interface Props extends ChapterActions {
  chapters: EbookChapter[];
  /** The chapters that count, by book. */
  books: Array<{ index: number; title: string; chapters: number[] }>;
  /** The last chapter read, or null before the first. */
  here: number | null;
  partway?: number;
  lastAnalyzed: number;
  analyzed: Set<number>;
  progress: Progress | null;
}

const PER_LOCATION = 128;

/** The chapter a Kindle location is in. Kindles count about 128 characters a location. */
function chapterAtLocation(location: number, chapters: EbookChapter[]): number {
  let left = location * PER_LOCATION;
  const at = chapters.findIndex((ch) => (left -= ch.text.length) <= 0);
  return at < 0 ? chapters.length - 1 : at;
}

const howMany = (n: number) => (n === 1 ? '1 chapter' : `${n} chapters`);

/** Always in reach below the list: the next chapter, or how far the AI is. */
export function NextBar({ next, onNext, progress, onStop }: { next: { title: string; count: number; needsText?: boolean } | null; onNext: () => void; progress: Progress | null; onStop: () => void }) {
  if (!progress && !next) return null;
  return (
    <div className="flex-shrink-0 border-t border-border bg-paper-raised px-4 py-3">
      {progress ? (
        <div className="flex items-center gap-3" aria-live="polite">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] text-ink">{progress.chapterTitle ? normalizeTitle(progress.chapterTitle) : 'Getting ready…'}{progress.total > 1 ? ` · ${progress.current} of ${progress.total}` : ''}</p>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper-dark"><div className="h-full bg-rust transition-all" style={{ width: `${(100 * Math.max(progress.current - 0.5, 0)) / Math.max(progress.total, 1)}%` }} /></div>
          </div>
          <button onClick={onStop} className="min-h-12 flex-shrink-0 rounded-xl border border-border px-4 text-sm text-ink-soft">Stop</button>
        </div>
      ) : next && (
        <button onClick={onNext} className="min-h-12 w-full rounded-xl bg-rust px-4 py-2 text-[15px] font-semibold leading-snug text-white">
          {next.needsText ? 'Add the book’s file to go on' : `I’ve read ${normalizeTitle(next.title)}`}
        </button>
      )}
    </div>
  );
}

/** The book, chapter by chapter. Tapping one shows what can be done there. */
export default function ChapterList({ chapters, books, here, partway, lastAnalyzed, analyzed, progress, ...actions }: Props) {
  const [picked, setPicked] = useState<number | null>(null);
  const [open, setOpen] = useState<Set<number>>(() => new Set([books.find((b) => here !== null && b.chapters.includes(here))?.index ?? books[0]?.index]));
  const current = useRef<HTMLLIElement>(null);
  useEffect(() => { current.current?.scrollIntoView({ block: 'center' }); }, []);
  const toggle = (book: number) => setOpen((o) => { const now = new Set(o); if (!now.delete(book)) now.add(book); return now; });

  const row = (i: number) => {
    const isHere = i === here, isRead = here !== null && i < here, isBusy = progress?.chapterIndex === i;
    const note = isBusy ? 'Reading it now…' : i === partway ? 'You are partway through' : isHere ? (partway === undefined ? 'You are here' : 'Read') : !isRead && analyzed.has(i) ? 'Ready when you are' : '';
    return (
      <li key={i} ref={isHere ? current : undefined}>
        <button onClick={() => setPicked(i)} className={`flex min-h-[52px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left ${isHere ? 'bg-rust/10' : ''}`}>
          <span aria-hidden className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border text-xs ${isBusy ? 'animate-pulse border-rust' : isHere ? 'border-rust bg-rust text-white' : isRead ? 'border-transparent text-ink-dim' : 'border-border'}`}>
            {isHere || isRead ? '✓' : ''}
          </span>
          <span className="min-w-0 flex-1">
            <span className={`block truncate text-[15px] ${isHere ? 'font-semibold text-ink' : isRead ? 'text-ink-soft' : 'text-ink'}`}>{normalizeTitle(chapters[i].title)}</span>
            {note && <span className={`block text-xs ${isHere ? 'text-rust' : 'text-ink-soft'}`}>{note}</span>}
          </span>
          <svg aria-hidden viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="flex-shrink-0 text-ink-dim"><path d="m6 3 5 5-5 5" /></svg>
        </button>
      </li>
    );
  };

  return (
    <div>
      <KindleLocation chapters={chapters} onFound={setPicked} />

      {books.map((b) => (
        <section key={b.index}>
          {books.length > 1 && (
            <button onClick={() => toggle(b.index)} aria-expanded={open.has(b.index)} className="flex min-h-12 w-full items-center gap-2 px-1 text-left">
              <span className="min-w-0 flex-1 truncate text-base font-semibold text-ink">{b.title}</span>
              <span className="flex-shrink-0 text-xs text-ink-soft">{howMany(b.chapters.length)}</span>
              <span aria-hidden className={`text-ink-dim transition-transform ${open.has(b.index) ? 'rotate-90' : ''}`}>›</span>
            </button>
          )}
          {(books.length === 1 || open.has(b.index)) && <ul>{b.chapters.map(row)}</ul>}
        </section>
      ))}

      {picked !== null && (
        <ChapterSheet
          title={normalizeTitle(chapters[picked].title)} index={picked} here={here} isAnalyzed={analyzed.has(picked)} busy={!!progress}
          toRead={books.flatMap((b) => b.chapters).filter((i) => i > lastAnalyzed && i <= picked)}
          after={books.flatMap((b) => b.chapters).filter((i) => i >= picked && analyzed.has(i)).length}
          hasText={(i) => !!chapters[i].text} onClose={() => setPicked(null)} {...actions}
        />
      )}
    </div>
  );
}

function KindleLocation({ chapters, onFound }: { chapters: EbookChapter[]; onFound: (index: number) => void }) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const total = useMemo(() => Math.round(chapters.reduce((n, ch) => n + ch.text.length, 0) / PER_LOCATION), [chapters]);
  // Without the text there is nothing to count.
  if (!total) return null;
  if (!open) return <button onClick={() => setOpen(true)} className="mb-2 min-h-11 px-1 text-[13px] text-ink-soft underline decoration-border underline-offset-4">Reading on a Kindle? Find the chapter by location</button>;
  const at = Number(value) > 0 ? chapterAtLocation(Number(value), chapters) : null;
  return (
    <div className="mb-3 rounded-2xl border border-border p-3">
      <label className="block text-[13px] text-ink-soft">Kindle location, up to about {total.toLocaleString()}
        <input autoFocus inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))} className="mt-1.5 block h-12 w-full rounded-xl border border-border bg-paper-raised px-3 text-base text-ink" />
      </label>
      {at !== null && <button onClick={() => onFound(at)} className="mt-2 min-h-11 w-full rounded-xl border border-rust px-3 text-left text-sm text-ink">About {normalizeTitle(chapters[at].title)}</button>}
    </div>
  );
}

function ChapterSheet({ title, index, here, isAnalyzed, busy, toRead, after, hasText, onClose, onReadUpTo, onShow, onRecap, onAnalyzeAgain, onDeleteFrom }: ChapterActions & {
  title: string;
  index: number;
  here: number | null;
  isAnalyzed: boolean;
  busy: boolean;
  /** Chapters that have to be analyzed before the bookmark can be here. */
  toRead: number[];
  /** Analyzed chapters from this one on. */
  after: number;
  hasText: (index: number) => boolean;
  onClose: () => void;
}) {
  useBackToClose(onClose);
  const [sure, setSure] = useState<'again' | 'delete' | null>(null);
  const isRead = here !== null && index <= here;
  const act = (fn: (i: number) => void) => () => { onClose(); fn(index); };
  const base = 'min-h-12 w-full rounded-xl border border-border px-4 py-2 text-left text-[15px] disabled:opacity-40', plain = `${base} text-ink`;
  const missing = toRead.some((i) => !hasText(i));
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="chapter-sheet" onClick={(e) => e.stopPropagation()} className="max-h-[85dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-border bg-paper-raised p-5 sm:rounded-2xl" style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id="chapter-sheet" className="pt-2 text-lg font-semibold leading-snug text-ink">{title}</h2>
          <button onClick={onClose} aria-label="Close" className="-mr-2 h-11 w-11 flex-shrink-0 text-ink-soft">✕</button>
        </div>
        <div className="space-y-2">
          {!isRead && (
            <button disabled={busy && toRead.length > 0} onClick={act(onReadUpTo)} className="min-h-12 w-full rounded-xl bg-rust px-4 py-2 text-[15px] font-semibold text-white disabled:opacity-40">I’ve read up to here</button>
          )}
          {!isRead && toRead.length > 0 && (
            <p className="px-1 text-[13px] leading-snug text-ink-soft">{missing ? 'The book’s file is needed for this, so you’ll be asked for it.' : `The AI reads ${howMany(toRead.length)} for this. Nothing after this chapter.`}</p>
          )}
          {isRead && isAnalyzed && <button onClick={act(onShow)} className={plain}>Show on the map</button>}
          {isRead && isAnalyzed && <button onClick={act(onRecap)} className={plain}>What happened</button>}
          {isRead && index !== here && <button onClick={act(onReadUpTo)} className={plain}>I’ve only read up to here</button>}
          {isAnalyzed && hasText(index) && (
            <button disabled={busy} onClick={sure === 'again' ? act(onAnalyzeAgain) : () => setSure('again')} className={sure === 'again' ? 'min-h-12 w-full rounded-xl border border-rust bg-rust/10 px-4 py-2 text-left text-[15px] text-ink' : plain}>
              {sure === 'again' ? <>Tap again: the AI reads {howMany(after)} again. Corrections you made there are lost.</> : 'Read again from here'}
            </button>
          )}
          {/* Without the text it couldn't be read again. */}
          {isAnalyzed && hasText(index) && (
            <button disabled={busy} onClick={sure === 'delete' ? act(onDeleteFrom) : () => setSure('delete')} className={sure === 'delete' ? 'min-h-12 w-full rounded-xl bg-danger px-4 py-2 text-left text-[15px] text-white' : `${base} text-danger`}>
              {sure === 'delete' ? `Tap again to delete what is known from ${howMany(after)}` : 'Delete from here on'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
