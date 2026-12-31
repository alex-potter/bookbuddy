'use client';

import { useState } from 'react';
import BookStructureEditor from '@/components/BookStructureEditor';
import EntityManager from '@/components/EntityManager';
import ChapterList, { NextBar, type ChapterActions, type Progress } from './ChapterList';
import SetupChapters, { RangePicker } from './SetupChapters';
import { useBackToClose } from '@/lib/use-back-to-close';
import type { SnapshotTransform } from '@/lib/propagate-edit';
import type { AnalysisResult, BookContainer, ParsedEbook, Snapshot, StoredBookState } from '@/types';

interface Props extends ChapterActions {
  book: ParsedEbook;
  stored: StoredBookState;
  onClose: () => void;
  books: Array<{ index: number; title: string; chapters: number[] }>;
  here: number | null;
  /** The chapter the reader is in the middle of. */
  partway?: number;
  next: { title: string; count: number; needsText?: boolean } | null;
  onNext: () => void;
  progress: Progress | null;
  onStop: () => void;
  range: { start: number; end: number } | null;
  onRange: (range: { start: number; end: number } | null) => void;
  needsSetup: boolean;
  onCompleteSetup: (range: { start: number; end: number }) => void;
  onSaveContainer: (container: BookContainer) => void;
  onReextractTitles: (chapterOrders: number[]) => Promise<Map<number, { title: string; preview?: string }>>;
  /** Only what the reader has reached. A shared book holds the whole story. */
  readSnapshots: Snapshot[];
  readResult: AnalysisResult | null;
  onResultEdit: (result: AnalysisResult, propagate?: SnapshotTransform) => void;
}

const Chevron = () => <svg aria-hidden viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="flex-shrink-0 text-ink-dim"><path d="m6 3 5 5-5 5" /></svg>;

/** Everything about the open book that isn't reading its map: the chapters first, and then what is seldom needed. */
export default function WorkshopScreen(props: Props) {
  const { book, stored } = props;
  const [view, setView] = useState<'chapters' | 'people' | 'range'>('chapters');
  const [showStructure, setShowStructure] = useState(false);
  const back = () => (view === 'chapters' ? props.onClose() : setView('chapters'));
  useBackToClose(back);
  const titles = book.chapters.map((ch) => ch.title);
  const row = 'flex min-h-[52px] w-full items-center gap-3 border-b border-border px-4 py-2 text-left last:border-b-0';

  return (
    <div className="safe-screen fixed inset-0 z-[45] flex animate-slide-up flex-col bg-paper">
      {showStructure && stored.container && (
        <BookStructureEditor
          container={stored.container}
          chapters={book.chapters.map(({ order, title, bookIndex, preview, contentType }) => ({ order, title, bookIndex, preview, contentType }))}
          onSave={props.onSaveContainer} onClose={() => setShowStructure(false)} mode="manage" onReextract={props.onReextractTitles}
        />
      )}
      <header className="flex flex-shrink-0 items-center gap-1 border-b border-border bg-paper-raised py-1.5 pl-1.5 pr-4">
        <button onClick={back} aria-label={view === 'chapters' ? 'Close' : 'Back to the chapters'} className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-ink-soft">
          <svg aria-hidden viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={view === 'chapters' ? 'M4 4l8 8M12 4l-8 8' : 'M10 3 5 8l5 5'} /></svg>
        </button>
        <div className="min-w-0">
          <h1 className="text-base font-semibold leading-tight text-ink">{view === 'people' ? 'Fix people and places' : view === 'range' ? 'First and last chapter' : 'Chapters'}</h1>
          <p className="truncate text-[13px] text-ink-soft">{book.title}</p>
        </div>
      </header>

      <div key={view} className="flex-1 overflow-y-auto p-4">
        {props.needsSetup ? (
          <SetupChapters chapters={book.chapters} range={props.range} onRange={props.onRange} onDone={props.onCompleteSetup} />
        ) : view === 'chapters' ? (
          <>
            <ChapterList
              chapters={book.chapters} books={props.books} here={props.here} partway={props.partway} lastAnalyzed={stored.lastAnalyzedIndex}
              analyzed={new Set(stored.snapshots.map((s) => s.index))} progress={props.progress}
              onReadUpTo={props.onReadUpTo} onShow={props.onShow} onRecap={props.onRecap} onAnalyzeAgain={props.onAnalyzeAgain} onDeleteFrom={props.onDeleteFrom}
            />
            <h2 className="mb-2 mt-6 px-1 text-[13px] font-semibold text-ink-soft">This book</h2>
            <div className="overflow-hidden rounded-2xl border border-border bg-paper-raised">
              {props.readResult && (
                <button onClick={() => setView('people')} className={row}>
                  <span className="min-w-0 flex-1"><span className="block text-[15px] text-ink">Fix people and places</span><span className="block text-[13px] text-ink-soft">Someone is listed twice, or two are one</span></span><Chevron />
                </button>
              )}
              {stored.container && (
                <button onClick={() => setShowStructure(true)} className={row}>
                  <span className="min-w-0 flex-1"><span className="block text-[15px] text-ink">{stored.container.books.length > 1 ? 'Books and chapters' : 'Chapter names'}</span><span className="block text-[13px] text-ink-soft">Rename them, or leave some out</span></span><Chevron />
                </button>
              )}
              <button onClick={() => setView('range')} className={row}>
                <span className="min-w-0 flex-1"><span className="block text-[15px] text-ink">First and last chapter</span><span className="block text-[13px] text-ink-soft">Where the story starts and ends</span></span><Chevron />
              </button>
            </div>
          </>
        ) : view === 'range' ? (
          <div className="space-y-3">
            <p className="text-[13px] leading-snug text-ink-soft">Chapters outside these are never read.</p>
            <RangePicker
              chapters={book.chapters} start={props.range?.start ?? 0} end={props.range?.end ?? book.chapters.length - 1}
              onStart={(i) => props.onRange({ start: i, end: Math.max(i, props.range?.end ?? book.chapters.length - 1) })}
              onEnd={(i) => props.onRange({ start: Math.min(i, props.range?.start ?? 0), end: i })}
            />
            {props.range && <button onClick={() => props.onRange(null)} className="min-h-12 w-full rounded-xl border border-border text-sm text-ink-soft">Use all chapters</button>}
          </div>
        ) : props.readResult && (
          <EntityManager
            snapshots={props.readSnapshots} currentResult={props.readResult} chapterTitles={titles} onResultEdit={props.onResultEdit}
            bookTitle={book.title} bookAuthor={book.author} currentChapterIndex={props.here ?? 0}
          />
        )}
      </div>
      {view === 'chapters' && !props.needsSetup && <NextBar next={props.next} onNext={props.onNext} progress={props.progress} onStop={props.onStop} />}
    </div>
  );
}
