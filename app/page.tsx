'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BOOK_FILES, isBookFile, useAccept } from '@/lib/file-types';
import { BOOK_TYPES, parseBook } from '@/lib/book-parser';
import { today } from '@/lib/made-with';
import { withoutBookText } from '@/lib/share-book';
import type { AnswerRecord, AnalysisResult, BookExport, BookContainer, BookFilter, BookMeta, ChapterEvent, Character, LocationInfo, NarrativeArc, ParentArc, ParsedEbook, QueueJob, ReadingPosition, SavedBookEntry, Snapshot, StoredBookState } from '@/types';
import { containerKey, syncFromResult, rebuildEntityGraph, type MentionedNames } from '@/lib/entity-graph';
import ChapterSelector from '@/components/ChapterSelector';
import { FaceColors, faceColors } from '@/components/ui/Face';
import { castOf } from '@/lib/place-layout';
import { detectChapterRange } from '@/lib/chapter-range';
import { listenForWaits } from '@/lib/llm-requests';
import { saveFile } from '@/lib/save-file';
import { shareUnchanged } from '@/lib/share-unchanged';
import { normalizeTitle, shortTitle } from '@/lib/normalize-title';
import { applyEdit } from '@/lib/apply-edit';
import { forgetLimits, geminiLimit } from '@/lib/gemini-usage';
import { answerDoubt, otherPlaces, undoAnswer, type Answer } from '@/lib/answer-doubt';
import { findDoubtful, type Doubtful } from '@/lib/doubtful';
import { isFinished, isSameBook, nextStep } from '@/lib/next-chapter';
import { matchSystemBars } from '@/lib/system-bars';
import { fetchBook, listenForBooks } from '@/lib/open-with';
import CharacterMap from '@/components/map/CharacterMap';
import SeriesPicker from '@/components/SeriesPicker';
import SettingsModal from '@/components/SettingsModal';
import GeminiKeySetup from '@/components/GeminiKeySetup';
import GithubLibrary from '@/components/GithubLibrary';
import UploadZone from '@/components/UploadZone';
import { saveChapters, loadChapters } from '@/lib/chapter-storage';
import { lastOpenBook, rememberOpenBook, listSavedBooks, loadBookState, saveBookState, deleteBookState, migrateFromLocalStorage, onCrossTabSync, restoreIndex } from '@/lib/book-storage';
import ProcessingQueue from '@/components/ProcessingQueue';
import ChatPanel from '@/components/ChatPanel';
import { buildShareMarkdown, shareReadingContext } from '@/lib/share-context';
import type { SnapshotTransform } from '@/lib/propagate-edit';
import RecapSheet from '@/components/RecapSheet';
import StoryTimeline from '@/components/StoryTimeline';
import WelcomeBanner from '@/components/WelcomeBanner';
import DoubtSheet, { questionFor } from '@/components/DoubtSheet';
import ReportSheet from '@/components/ReportSheet';
import UpdateNotice from '@/components/UpdateNotice';
import InstallFirst from '@/components/pwa/InstallFirst';
import ReadMoreSheet from '@/components/ReadMoreSheet';
import LibrarySubmitModal from '@/components/LibrarySubmitModal';
import BookmarkModal from '@/components/BookmarkModal';
import BookStructureEditor from '@/components/BookStructureEditor';
import { useDerivedEntities } from '@/lib/use-derived-entities';
import { buildContainer, getActiveParentArcs, getStaleBooks, computeArcGroupingHash, getExcludedOrders, findBookForChapter } from '@/lib/series';
import { generateParentArcs, generateSeriesArcs } from '@/lib/generate-arcs';
import SearchFAB from '@/components/SearchFAB';
import SearchSheet from '@/components/SearchSheet';
import CharacterModal from '@/components/CharacterModal';
import LocationModal from '@/components/LocationModal';
import NarrativeArcModal from '@/components/NarrativeArcModal';
import ExploreHeader from '@/components/explore/ExploreHeader';
import BottomNav from '@/components/explore/BottomNav';
import PullUpSheet from '@/components/explore/PullUpSheet';
import RecapStrip from '@/components/explore/RecapStrip';
import NewCharacterCard from '@/components/cards/CharacterCard';
import NewLocationCard from '@/components/cards/LocationCard';
import ArcCard from '@/components/cards/ArcCard';
import WorkshopScreen from '@/components/workshop/WorkshopScreen';

/** Chapters between checks for duplicate people and places while reading along. Each check takes two requests. */
const TIDY_EVERY = 5;

type SortKey = 'importance' | 'name' | 'status';
type MainTab = 'characters' | 'locations' | 'arcs' | 'map';

const IMPORTANCE_ORDER: Record<Character['importance'], number> = {
  main: 0,
  secondary: 1,
  minor: 2,
};

async function importBookFile(file: File): Promise<{ title: string; author: string }> {
  const text = await file.text();
  const payload = JSON.parse(text) as { version?: number; title?: string; author?: string } & Record<string, unknown>;
  if (!payload.title || !payload.author) {
    throw new Error('Invalid book file: missing title or author.');
  }

  let state: StoredBookState;

  if (payload.version === 3) {
    const v3 = payload as unknown as BookExport;
    state = {
      lastAnalyzedIndex: v3.snapshots?.length ? Math.max(...v3.snapshots.map((s) => s.index)) : -2,
      result: v3.result ?? { characters: [], summary: '' },
      snapshots: v3.snapshots ?? [],
      bookMeta: v3.bookMeta,
      chapterRange: undefined,
      container: v3.container,
    };
  } else if (payload.version === 2 && payload.state && typeof payload.state === 'object') {
    // Legacy v2 export (still produced by some library submissions). Migrate to v3 shape.
    const s = payload.state as Partial<StoredBookState> & {
      excludedChapters?: number[];
      parentArcs?: ParentArc[];
    };
    const chapterCount = s.bookMeta?.chapters?.length ?? 0;
    const container: BookContainer = s.container ?? {
      books: [{
        index: 0,
        title: payload.title,
        chapterStart: 0,
        chapterEnd: Math.max(0, chapterCount - 1),
        excludedChapters: s.excludedChapters ?? [],
        confirmed: false,
        ...(s.parentArcs ? { parentArcs: s.parentArcs } : {}),
      }],
      unassignedChapters: [],
    };
    state = {
      lastAnalyzedIndex: s.lastAnalyzedIndex ?? (s.snapshots?.length ? Math.max(...s.snapshots.map((sn) => sn.index)) : -2),
      result: s.result ?? { characters: [], summary: '' },
      snapshots: s.snapshots ?? [],
      bookMeta: s.bookMeta,
      chapterRange: undefined,
      container,
    };
  } else {
    throw new Error('This isn’t a Cast Atlas book file.');
  }

  await saveBookState(payload.title, payload.author, state);
  return { title: payload.title, author: payload.author };
}

/** Find the snapshot with the highest index ≤ targetIndex */
function bestSnapshot(snapshots: Snapshot[], targetIndex: number): Snapshot | null {
  let best: Snapshot | null = null;
  for (const s of snapshots) {
    if (s.index <= targetIndex && (best === null || s.index > best.index)) best = s;
  }
  return best;
}

/** Add/replace a snapshot for this index */
function upsertSnapshot(snapshots: Snapshot[], index: number, result: AnalysisResult, model?: string, appVersion?: string, events?: ChapterEvent[]): Snapshot[] {
  const without = snapshots.filter((s) => s.index !== index);
  return shareUnchanged([...without, { index, result, analyzedAt: today(), ...(model ? { model } : {}), ...(appVersion ? { appVersion } : {}), ...(events?.length ? { events } : {}) }]);
}

const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? 'dev';

// Per-entity-type budget in characters for retrieveContext's sketch tier.
// Conservative: 40k each × 3 entity types = 120k max if all tiers fill, but
// sketch trimming + the analyze route's own context-window management usually
// keep the actual prompt size much smaller. Tune down if cold-start prompts
// feel oversized for small-context models.
async function analyzeChapter(
  bookTitle: string,
  bookAuthor: string,
  chapter: { title: string; text: string },
  previousResult: AnalysisResult | null,
  chapterOrder: number,
  chapters: Array<{ title: string }>,
): Promise<{ result: AnalysisResult; model: string; events?: ChapterEvent[] }> {
  const { analyzeChapterClient, modelInUse, RECENT } = await import('@/lib/ai-client');
  const events: ChapterEvent[] = [];
  const result = await analyzeChapterClient(bookTitle, bookAuthor, chapter, previousResult, (ev) => events.push(ev), chapters.slice(Math.max(0, chapterOrder - RECENT), chapterOrder).map((c) => c.title));
  const model = modelInUse() || 'unknown';

  // Update the entity graph so future chapters see who was last mentioned when
  try {
    const mentioned: MentionedNames = { characters: new Set(), locations: new Set(), arcs: new Set() };
    const key = (name: string) => name.toLowerCase().trim();
    for (const ev of events) {
      for (const c of ev.characterSnapshots) mentioned.characters.add(key(c.name));
      for (const l of ev.locationSnapshots) mentioned.locations.add(key(l.name));
      for (const a of ev.arcSnapshots ?? []) mentioned.arcs.add(key(a.name));
    }
    await syncFromResult(containerKey(bookTitle, bookAuthor), result, mentioned, chapterOrder);
  } catch (err) {
    console.warn('[analyzeChapter] syncFromResult failed (graph may lag):', err);
  }

  return { result, model, events };
}

async function reconcileResult(
  bookTitle: string,
  bookAuthor: string,
  result: AnalysisResult,
  recentChapterText?: string,
): Promise<AnalysisResult> {
  const { reconcileResultClient } = await import('@/lib/ai-client');
  return reconcileResultClient(bookTitle, bookAuthor, result, recentChapterText?.slice(0, 30_000));
}

/** Fire parent arc grouping if the book (or a specific book within a series) is fully analyzed. */
async function maybeGenerateParentArcs(
  stored: StoredBookState,
  bookTitle: string,
  bookAuthor: string,
  rangeEnd: number,
  cancelled: boolean,
): Promise<StoredBookState> {
  if (cancelled) return stored;
  if (stored.lastAnalyzedIndex < rangeEnd) return stored;
  if (!stored.result.arcs?.length) return stored;

  // If we have a multi-book container, do per-book grouping
  if (stored.container && stored.container.books.length > 1) {
    let container = { ...stored.container, books: [...stored.container.books] };
    let anyBookGrouped = false;

    for (let bi = 0; bi < container.books.length; bi++) {
      const bookDef = container.books[bi];
      // Check if all chapters in this book are analyzed
      const bookEnd = bookDef.chapterEnd;
      if (stored.lastAnalyzedIndex < bookEnd) continue;
      // Skip if already grouped and not stale
      const currentHash = computeArcGroupingHash(bookDef);
      if (bookDef.arcGroupingHash === currentHash && bookDef.parentArcs?.length) continue;

      // Gather arcs from snapshots within this book's range
      const bookSnapshots = stored.snapshots.filter(
        (s) => s.index >= bookDef.chapterStart && s.index <= bookDef.chapterEnd
          && !bookDef.excludedChapters.includes(s.index),
      );
      const lastSnap = bookSnapshots.sort((a, b) => b.index - a.index)[0];
      const bookArcs = lastSnap?.result.arcs ?? [];
      if (!bookArcs.length) continue;

      try {
        const parentArcs = await generateParentArcs(bookTitle, bookAuthor, bookArcs);
        container.books[bi] = {
          ...bookDef,
          parentArcs,
          arcGroupingHash: currentHash,
        };
        anyBookGrouped = true;
      } catch (e) {
        console.warn(`[parent-arcs] Per-book generation failed for "${bookDef.title}":`, e);
      }
    }

    let result = { ...stored, container };

    // If all books have per-book arcs, generate series-level arcs
    if (anyBookGrouped) {
      const booksWithArcs = container.books
        .filter((b) => b.parentArcs?.length)
        .map((b) => ({ bookTitle: b.title, parentArcs: b.parentArcs! }));
      if (booksWithArcs.length >= 2) {
        try {
          const seriesArcs = await generateSeriesArcs(bookTitle, bookAuthor, booksWithArcs);
          result = { ...result, container: { ...result.container, seriesArcs } };
        } catch (e) {
          console.warn('[parent-arcs] Series-level generation failed:', e);
        }
      }
    }

    return result;
  }

  // Single-book fallback: store parentArcs on the first book in the container
  try {
    const parentArcs = await generateParentArcs(bookTitle, bookAuthor, stored.result.arcs);
    const updatedBooks = stored.container.books.map((b, i) =>
      i === 0 ? { ...b, parentArcs } : b
    );
    return { ...stored, container: { ...stored.container, books: updatedBooks } };
  } catch (e) {
    console.warn('[parent-arcs] Generation failed:', e);
    return stored;
  }
}

function SetupPrompt({ onComplete, onOpenSettings, onClose }: { onComplete: () => void; onOpenSettings: () => void; onClose: () => void }) {
  async function handleKey(geminiKey: string) {
    const { loadAiSettings, saveAiSettings } = await import('@/lib/ai-client');
    const { DEFAULT_GEMINI_MODEL } = await import('@/lib/llm-requests');
    forgetLimits();
    saveAiSettings({ ...loadAiSettings(), provider: 'gemini', model: DEFAULT_GEMINI_MODEL, geminiKey });
    onComplete();
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 p-4 text-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Connect Google Gemini" onClick={(e) => e.stopPropagation()} className="bg-paper-raised border border-border rounded-2xl p-6 max-w-md w-full max-h-full overflow-y-auto space-y-4">
        <div>
          <h3 className="font-bold text-ink text-sm">Connect Google Gemini to analyze this book</h3>
          <p className="mt-1 text-xs text-ink-dim">It&apos;s free. Google may use what you send on the free tier to improve its products.</p>
        </div>
        <GeminiKeySetup onKey={handleKey} />
        <button onClick={onOpenSettings} className="text-xs text-ink-dim hover:text-ink transition-colors">
          Use a different provider
        </button>
        <button onClick={onClose} className="ml-6 text-xs text-ink-dim hover:text-ink transition-colors">Not now</button>
      </div>
    </div>
  );
}

export default function Home() {
  const [isDark, setIsDark] = useState(true);

  // Sync theme with <html class> and localStorage
  useEffect(() => {
    const stored = localStorage.getItem('theme');
    const dark = stored !== 'light';
    setIsDark(dark);
    document.documentElement.classList.toggle('dark', dark);
    matchSystemBars(dark);
  }, []);

  function toggleTheme() {
    const next = !isDark;
    setIsDark(next);
    document.documentElement.classList.toggle('dark', next);
    matchSystemBars(next);
    localStorage.setItem('theme', next ? 'dark' : 'light');
  }

  // --- IndexedDB migration (runs once) ---
  const [migrationDone, setMigrationDone] = useState(false);
  useEffect(() => { migrateFromLocalStorage().then(restoreIndex).catch(() => 0).then(() => { setMyBooksRev((r) => r + 1); setMigrationDone(true); }); }, []);

  // --- Save error surfacing ---
  const [saveError, setSaveError] = useState<string | null>(null);

  const [book, setBook] = useState<ParsedEbook | null>(null);
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  const [pendingBook, setPendingBook] = useState<ParsedEbook | null>(null);
  const [seriesOptions, setSeriesOptions] = useState<Array<SavedBookEntry & { hasContainer: boolean }>>([]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  // Which chapter index the currently displayed result corresponds to (null = latest)
  const [viewingSnapshotIndex, setViewingSnapshotIndex] = useState<number | null>(null);
  const [spoilerDismissedIndex, setSpoilerDismissedIndex] = useState<number | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(false);
  const bookTypes = useAccept(BOOK_TYPES);
  const sharedTypes = useAccept(BOOK_FILES);
  const [savedNote, setSavedNote] = useState('');
  const [showDoubts, setShowDoubts] = useState<false | 'questions' | 'answers'>(false);
  const [showReport, setShowReport] = useState(false);
  const [doubtful, setDoubtful] = useState<Doubtful[]>([]);

  const [uploadTab, setUploadTab] = useState<'file' | 'mybooks' | 'library'>('file');
  const [importError, setImportError] = useState<string | null>(null);
  const [myBooksRev, setMyBooksRev] = useState(0);
  const [parentArcsRev, setParentArcsRev] = useState(0);
  const [containerRev, setContainerRev] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showWorkshop, setShowWorkshop] = useState(false);
  const [submitBook, setSubmitBook] = useState<{ title: string; author: string } | null>(null);
  const [showTimeline, setShowTimeline] = useState(false);
  const [recapChapter, setRecapChapter] = useState<number | null>(null);
  const [showChat, setShowChat] = useState(false);
  const [shareLabel, setShareLabel] = useState<'Share' | 'Copied!' | 'Shared!'>('Share');

  async function handleShare() {
    if (!book || !result || !stored || stored.lastAnalyzedIndex < 0) return;
    const chapterTitles = book.chapters.map((c) => c.title);
    const currentChapterTitle = chapterTitles[stored.lastAnalyzedIndex] ?? `Chapter ${stored.lastAnalyzedIndex + 1}`;
    const markdown = buildShareMarkdown(
      book.title, book.author, stored.lastAnalyzedIndex, currentChapterTitle,
      book.chapters.length, result, stored.snapshots, chapterTitles,
    );
    try {
      const outcome = await shareReadingContext(markdown, book.title);
      setShareLabel(outcome === 'shared' ? 'Shared!' : 'Copied!');
      setTimeout(() => setShareLabel('Share'), 2500);
    } catch {
      // AbortError — user cancelled share sheet; do nothing
    }
  }

  async function handleImport(file: File) {
    setImportError(null);
    try {
      const { title, author } = await importBookFile(file);
      loadBookFromMeta(title, author);
      setBookmarkModalMode('import');
      setShowBookmarkModal(true);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed.');
    }
  }

  const [rebuilding, setRebuilding] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [rebuildProgress, setRebuildProgress] = useState<{ current: number; total: number; chapterTitle?: string; chapterIndex?: number } | null>(null);
  const rebuildCancelRef = useRef(false);
  const analyzeCancelRef = useRef(false);

  const [queue, setQueue] = useState<QueueJob[]>([]);
  const [waiting, setWaiting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const working = analyzing || rebuilding || queue.some((j) => j.status === 'running');
  // A phone that locks its screen pauses the app, and the chapter with it.
  useEffect(() => {
    if (!working) return;
    let lock: WakeLockSentinel | undefined;
    let done = false;
    const hold = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock?.request('screen').then((l) => { if (done) void l.release(); else lock = l; }, () => { /* low battery, or not supported */ });
    };
    hold();
    document.addEventListener('visibilitychange', hold); // the lock is lost whenever the app is left
    const quiet = listenForWaits((ms) => setWaiting(ms > 0));
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', hold);
      void lock?.release();
      quiet();
      setWaiting(false);
      setStopping(false);
    };
  }, [working]);
  const queueCancelRef = useRef(false);
  const queueRunningRef = useRef(false);
  // Stable ref to the active book so the queue processor doesn't capture a stale closure
  const bookRef = useRef<ParsedEbook | null>(null);

  const [chapterRange, setChapterRangeState] = useState<{ start: number; end: number } | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [showSetupPrompt, setShowSetupPrompt] = useState(false);
  const setupRetryRef = useRef<() => void>(() => {});

  // Fire-and-forget save wrappers — surface errors instead of swallowing them
  function persistState(title: string, author: string, state: StoredBookState) {
    saveBookState(title, author, state).catch((err) => {
      console.error('[book-storage] Save failed:', err);
      setSaveError('Failed to save analysis data. Your browser storage may be full.');
    });
  }

  // Export: use in-memory state for active book, fall back to IndexedDB
  async function exportBook(title: string, author: string, liveParsed?: ParsedEbook) {
    const isActiveBook = book && book.title === title && book.author === author;
    let state = isActiveBook ? storedRef.current : await loadBookState(title, author);
    if (!state) return;
    // Synthesize bookMeta from live parsed book if it wasn't saved yet
    if (!state.bookMeta && liveParsed && liveParsed.title === title && liveParsed.author === author) {
      state = { ...state, bookMeta: {
        chapters: liveParsed.chapters.map(({ id, title: t, order, bookIndex, bookTitle }) => ({ id, title: t, order, bookIndex, bookTitle })),
        books: liveParsed.books,
      }};
    }
    const payload: BookExport = withoutBookText({
      version: 3,
      title,
      author,
      container: state.container,
      bookMeta: state.bookMeta!,
      snapshots: state.snapshots,
      result: state.result,
    });
    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
    try {
      const folder = await saveFile(`${title} — ${author}.castatlas`, blob);
      if (folder) setSavedNote(`“${title}” was saved to ${folder}.`);
    } catch (err) {
      setSavedNote(err instanceof Error ? err.message : 'The file couldn’t be saved.');
    }
  }

  function setChapterRange(range: { start: number; end: number } | null) {
    setChapterRangeState(range);
    if (book && storedRef.current) {
      const updated: StoredBookState = { ...storedRef.current };
      if (range) updated.chapterRange = range; else delete updated.chapterRange;
      storedRef.current = updated;
      persistState(book.title, book.author, updated);
    }
  }

  function handleSetBookmark(index: number | null) {
    if (!book || !storedRef.current) return;
    const stored = storedRef.current;
    const updated: StoredBookState = { ...stored, readingBookmark: index ?? undefined };
    // Clean up: if readingBookmark is undefined, delete the key entirely
    if (index == null) delete (updated as any).readingBookmark;
    storedRef.current = updated;
    persistState(book.title, book.author, updated);

    // Navigate to the bookmarked chapter
    const bookmark = index ?? stored.lastAnalyzedIndex;
    setCurrentIndex(bookmark);
    setSpoilerDismissedIndex(null);
    if (bookmark >= stored.lastAnalyzedIndex) {
      setResult(stored.result);
      setViewingSnapshotIndex(null);
    } else {
      const snap = bestSnapshot(stored.snapshots, bookmark);
      if (snap) {
        setResult(snap.result);
        setViewingSnapshotIndex(snap.index);
      }
    }
  }

  function handleSetReadingPosition(position: ReadingPosition) {
    if (!book || !storedRef.current) return;
    const stored = storedRef.current;
    const updated: StoredBookState = { ...stored, readingPosition: position, readingBookmark: position.chapterIndex };
    persistState(book.title, book.author, updated);
    storedRef.current = updated;
    setCurrentIndex(position.chapterIndex);
    const snap = bestSnapshot(updated.snapshots, position.chapterIndex);
    if (snap) setResult(snap.result);
  }

  function handleUpdateParentArcs(parentArcs: ParentArc[]) {
    if (!book || !storedRef.current) return;
    const stored = storedRef.current;

    if (stored.container && stored.container.books.length > 1 && bookFilter.mode === 'books' && bookFilter.indices.length === 1) {
      // Save to the specific book's parentArcs
      const bookIndex = bookFilter.indices[0];
      const updatedBooks = stored.container.books.map((b) =>
        b.index === bookIndex ? { ...b, parentArcs: parentArcs.length > 0 ? parentArcs : undefined } : b,
      );
      const updated = { ...stored, container: { ...stored.container, books: updatedBooks } };
      storedRef.current = updated;
      persistState(book.title, book.author, updated);
    } else if (stored.container && stored.container.books.length > 1 && bookFilter.mode === 'all') {
      // Save to series-level arcs
      const updated = { ...stored, container: { ...stored.container, seriesArcs: parentArcs.length > 0 ? parentArcs : undefined } };
      storedRef.current = updated;
      persistState(book.title, book.author, updated);
    } else {
      // Single-book fallback: save parentArcs on the first book in the container
      const updatedBooks = stored.container.books.map((b, i) =>
        i === 0 ? { ...b, parentArcs: parentArcs.length > 0 ? parentArcs : undefined } : b
      );
      const updated = { ...stored, container: { ...stored.container, books: updatedBooks } };
      storedRef.current = updated;
      persistState(book.title, book.author, updated);
    }
    setParentArcsRev((r) => r + 1);
  }

  function handleSaveContainer(updatedContainer: BookContainer) {
    if (!book || !storedRef.current) return;

    const nonExcluded = updatedContainer.books.filter(b => !b.excluded);
    const isMultiBook = nonExcluded.length > 1;

    // Sync chapter bookIndex/bookTitle with the container so the rest of the UI
    // (workshop chapter list, explore view) reflects the updated structure.
    const updatedChapters = book.chapters.map(ch => {
      if (!isMultiBook) return { ...ch, bookIndex: undefined, bookTitle: undefined };
      const cBook = findBookForChapter(updatedContainer, ch.order);
      return cBook ? { ...ch, bookIndex: cBook.index, bookTitle: cBook.title } : ch;
    });
    setBook({ ...book, chapters: updatedChapters, books: nonExcluded.map(b => b.title) });

    // Also sync bookMeta so the persisted data matches
    const bookMeta = storedRef.current.bookMeta;
    const updatedBookMeta = bookMeta ? {
      ...bookMeta,
      chapters: bookMeta.chapters.map(ch => {
        if (!isMultiBook) return { ...ch, bookIndex: undefined, bookTitle: undefined };
        const cBook = findBookForChapter(updatedContainer, ch.order);
        return cBook ? { ...ch, bookIndex: cBook.index, bookTitle: cBook.title } : ch;
      }),
      books: nonExcluded.map(b => b.title),
    } : bookMeta;

    // If the user is completing initial setup via the structure editor, derive
    // the analysis range from the container's effective bounds. Without this,
    // the workshop's "Set up your book" view keeps showing chapters the user
    // just excluded, because chapterRange and needsSetup were initialized from
    // detectChapterRange and never sync with the editor's edits.
    let newRange: { start: number; end: number } | undefined;
    if (needsSetup) {
      const excludedSet = getExcludedOrders(updatedContainer);
      const visibleOrders = book.chapters
        .map(ch => ch.order)
        .filter(o => !excludedSet.has(o));
      if (visibleOrders.length > 0) {
        newRange = { start: Math.min(...visibleOrders), end: Math.max(...visibleOrders) };
      }
    }

    const updated: StoredBookState = {
      ...storedRef.current,
      container: updatedContainer,
      bookMeta: updatedBookMeta,
      ...(newRange ? { chapterRange: newRange } : {}),
    };
    storedRef.current = updated;
    persistState(book.title, book.author, updated);
    rebuildEntityGraph(containerKey(book.title, book.author), updated.snapshots).catch((err) => {
      console.error('[entity-graph] rebuildEntityGraph failed:', err);
    });
    setContainerRev(r => r + 1);
    setShowBookStructureEditor(false);
    setLockedBookIndices(undefined);

    if (newRange) {
      setChapterRangeState(newRange);
      setNeedsSetup(false);
      setCurrentIndex(newRange.start);
    }
  }

  async function handleAppendToSeries(existingTitle: string, existingAuthor: string) {
    if (!pendingBook) return;
    const existing = await loadBookState(existingTitle, existingAuthor);
    if (!existing?.container || !existing.bookMeta) return;

    const maxOrder = Math.max(...existing.bookMeta.chapters.map((ch) => ch.order));
    const offset = maxOrder + 1;
    // Namespace incoming chapter ids so they don't collide with existing chapters
    // (EPUBs commonly reuse short itemIds like "ch1"; without prefixing, textMap
    // lookups in loadBookFromMeta would return the wrong chapter's text).
    const idPrefix = `b${existing.container.books.length}-`;

    // Rebase new EPUB's chapters
    const rebasedMeta = pendingBook.chapters.map((ch) => ({
      id: idPrefix + ch.id,
      title: ch.title,
      order: ch.order + offset,
      bookIndex: (ch.bookIndex ?? 0) + existing.container.books.length,
      bookTitle: ch.bookTitle,
      preview: ch.preview,
      contentType: ch.contentType,
    }));

    // Merge bookMeta
    const mergedBookMeta: BookMeta = {
      chapters: [...existing.bookMeta.chapters, ...rebasedMeta],
      books: [...(existing.bookMeta.books ?? []), ...pendingBook.books],
    };

    // Build container for new books using rebasedMeta
    const chapterTexts = new Map<number, { title: string; text: string }>();
    for (const ch of pendingBook.chapters) {
      chapterTexts.set(ch.order + offset, { title: ch.title, text: ch.text });
    }
    const newBookMeta: BookMeta = {
      chapters: rebasedMeta,
      books: pendingBook.books,
    };
    const newContainer = buildContainer(newBookMeta, detectChapterRange, chapterTexts, pendingBook.title);

    // Reindex new books to continue from existing
    const reindexedNewBooks = newContainer.books.map((b, i) => ({
      ...b,
      index: existing.container.books.length + i,
    }));

    const mergedContainer: BookContainer = {
      books: [...existing.container.books, ...reindexedNewBooks],
      seriesArcs: existing.container.seriesArcs,
      unassignedChapters: [
        ...existing.container.unassignedChapters,
        ...newContainer.unassignedChapters,
      ],
    };

    // Load existing chapter texts BEFORE any save/delete so we can preserve them.
    // saveChapters replaces the entire IndexedDB entry, and deleteBookState (called
    // on rename) cascades to deleteChapters — so without preloading + remerging here,
    // book 1's texts (and book 2's, in the rename case) get wiped.
    const existingChapterEntries = (await loadChapters(existingTitle, existingAuthor).catch(() => null)) ?? [];
    const newChapterEntries = pendingBook.chapters.filter((ch) => ch.text).map((ch) => ({
      id: idPrefix + ch.id,
      text: ch.text,
      htmlHead: (ch as unknown as Record<string, string>)._htmlHead,
    }));
    const mergedChapterEntries = [...existingChapterEntries, ...newChapterEntries];

    // Prompt for series title if going from 1 to 2+ books
    let seriesTitle = existingTitle;
    const seriesAuthor = existingAuthor;
    if (existing.container.books.length === 1) {
      const suggested = `${existingTitle} series`;
      const userTitle = prompt('Name this series:', suggested);
      if (userTitle?.trim()) seriesTitle = userTitle.trim();
    }

    const updatedState: StoredBookState = {
      ...existing,
      bookMeta: mergedBookMeta,
      container: mergedContainer,
    };

    // If title changed (series rename), save under new key and delete old.
    // deleteBookState also deletes chapter texts at the old key, so persist the
    // merged texts AFTER deletion to avoid losing them.
    if (seriesTitle !== existingTitle) {
      await saveBookState(seriesTitle, seriesAuthor, updatedState);
      await deleteBookState(existingTitle, existingAuthor).catch(() => {});
    } else {
      await saveBookState(existingTitle, existingAuthor, updatedState);
    }

    if (mergedChapterEntries.length > 0) {
      await saveChapters(seriesTitle, seriesAuthor, mergedChapterEntries).catch(() => {});
    }

    await rebuildEntityGraph(containerKey(seriesTitle, seriesAuthor), updatedState.snapshots).catch((err) => {
      console.error('[entity-graph] rebuildEntityGraph failed:', err);
    });

    // Clear pending state
    setPendingBook(null);
    setSeriesOptions([]);

    // Reload the merged book
    await loadBookFromMeta(seriesTitle, seriesAuthor);

    // Show editor scoped to new books
    const lockedIndices = new Set(existing.container.books.map((b) => b.index));
    setLockedBookIndices(lockedIndices);
    setBookStructureMode('setup');
    setShowBookStructureEditor(true);
  }

  async function handleReextractTitles(
    chapterOrders: number[],
  ): Promise<Map<number, { title: string; preview?: string }>> {
    if (!book) return new Map();

    const { loadChapters } = await import('@/lib/chapter-storage');
    const { extractExtendedHeading, extractText, extractPreview } = await import('@/lib/epub-parser');

    const entries = await loadChapters(book.title, book.author);
    if (!entries) return new Map();

    const orderToId = new Map<number, string>();
    if (storedRef.current?.bookMeta) {
      for (const ch of storedRef.current.bookMeta.chapters) {
        orderToId.set(ch.order, ch.id);
      }
    }

    const result = new Map<number, { title: string; preview?: string }>();
    for (const order of chapterOrders) {
      const id = orderToId.get(order);
      if (!id) continue;
      const entry = entries.find((e) => e.id === id);
      if (!entry) continue;

      let newTitle: string | undefined;

      // Try re-extraction from stored HTML head
      if (entry.htmlHead) {
        const headingMatch = entry.htmlHead.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
        const rawTitle = headingMatch?.[1] ? extractText(headingMatch[1]) : '';
        if (rawTitle.trim()) {
          newTitle = rawTitle.trim();
        } else {
          const extended = extractExtendedHeading(entry.htmlHead);
          if (extended) newTitle = extended;
        }
      }

      // Fallback: use first line of plain text only if it looks title-like (short, no sentence punctuation)
      if (!newTitle) {
        const firstLine = entry.text.split('\n').find((l) => l.trim().length > 0)?.trim();
        if (firstLine && firstLine.length < 60 && !/[.!?,;]/.test(firstLine)) {
          newTitle = firstLine;
        }
      }

      if (newTitle) {
        const preview = extractPreview(entry.text);
        result.set(order, { title: newTitle, preview: preview || undefined });
      }
    }

    // Update bookMeta with new titles
    if (result.size > 0 && storedRef.current?.bookMeta) {
      const updatedChapters = storedRef.current.bookMeta.chapters.map((ch) => {
        const update = result.get(ch.order);
        if (!update) return ch;
        return { ...ch, title: update.title, preview: update.preview ?? ch.preview };
      });
      const updatedMeta = { ...storedRef.current.bookMeta, chapters: updatedChapters };
      storedRef.current = { ...storedRef.current, bookMeta: updatedMeta };
      persistState(book.title, book.author, storedRef.current);
    }

    return result;
  }

  function completeSetup(range: { start: number; end: number }) {
    setChapterRange(range);
    setNeedsSetup(false);
    setCurrentIndex(range.start);
  }

  const [tab, setTab] = useState<MainTab>('map');
  const [sortKey, setSortKey] = useState<SortKey>('importance');

  const [playing, setPlaying] = useState(false);
  const [playSpeed, setPlaySpeed] = useState(2000); // ms per step
  const [showBookmarkModal, setShowBookmarkModal] = useState(false);
  const [bookmarkModalMode, setBookmarkModalMode] = useState<'import' | 'update'>('update');
  const [showBookStructureEditor, setShowBookStructureEditor] = useState(false);
  const [bookStructureMode, setBookStructureMode] = useState<'setup' | 'manage'>('setup');
  const [lockedBookIndices, setLockedBookIndices] = useState<Set<number> | undefined>(undefined);
  const [bookFilter, setBookFilter] = useState<BookFilter>({ mode: 'all' });
  const [showSearch, setShowSearch] = useState(false);
  const [searchEntity, setSearchEntity] = useState<{ type: 'character' | 'location' | 'arc'; name: string } | null>(null);
  const playIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Drive playback: advance one snapshot per interval tick
  useEffect(() => {
    if (playIntervalRef.current) { clearInterval(playIntervalRef.current); playIntervalRef.current = null; }
    if (!playing) return;
    playIntervalRef.current = setInterval(() => {
      const stored = storedRef.current;
      if (!stored?.snapshots?.length) { setPlaying(false); return; }
      const snaps = [...stored.snapshots].sort((a, b) => a.index - b.index);
      setViewingSnapshotIndex((cur) => {
        const pos = cur === null ? snaps.length - 1 : snaps.findIndex((s) => s.index === cur);
        const next = pos + 1;
        if (next >= snaps.length) {
          // Reached the end — stop
          setPlaying(false);
          return null;
        }
        const target = snaps[next];
        setCurrentIndex(target.index);
        setResult(target.result);
        return target.index;
      });
    }, playSpeed);
    return () => { if (playIntervalRef.current) clearInterval(playIntervalRef.current); };
  }, [playing, playSpeed]);

  // Sync state across browser tabs via BroadcastChannel
  useEffect(() => {
    return onCrossTabSync(async (msg) => {
      if (!book || msg.title !== book.title || msg.author !== book.author) return;
      if (msg.type === 'state') {
        const updated = await loadBookState(msg.title, msg.author);
        if (!updated) return;
        storedRef.current = updated;
        if (!playing) {
          setResult(updated.result);
          setCurrentIndex(updated.lastAnalyzedIndex);
          setViewingSnapshotIndex(null);
        }
      }
    });
  }, [book, playing]);

  const storedRef = useRef<StoredBookState | null>(null);
  const seriesBaseRef = useRef<AnalysisResult | null>(null);

  const visibleChapterOrders = useMemo(() => {
    void containerRev; // reactive trigger — containerRev increments on every container save
    const container = storedRef.current?.container;
    if (!container) return null;
    const targetBooks = bookFilter.mode === 'all'
      ? container.books
      : container.books.filter((b) => bookFilter.indices.includes(b.index));
    const visible = new Set<number>();
    for (const b of targetBooks) {
      if (b.excluded) continue;
      for (let o = b.chapterStart; o <= b.chapterEnd; o++) {
        if (!b.excludedChapters.includes(o)) visible.add(o);
      }
    }
    return visible;
  }, [containerRev, bookFilter]);

  const visibleSnapshots = useMemo(() => {
    const snaps = storedRef.current?.snapshots ?? [];
    if (!visibleChapterOrders) return snaps;
    return snaps.filter((s) => visibleChapterOrders.has(s.index));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storedRef.current?.snapshots, visibleChapterOrders]);

  // Auto-navigate when current chapter falls outside visible set
  useEffect(() => {
    if (!visibleChapterOrders || visibleChapterOrders.size === 0 || visibleChapterOrders.has(currentIndex)) return;
    const stored = storedRef.current;
    if (stored?.snapshots?.length) {
      const visibleSnaps = stored.snapshots
        .filter((s) => visibleChapterOrders.has(s.index))
        .sort((a, b) => b.index - a.index);
      if (visibleSnaps.length > 0) {
        const target = visibleSnaps[0];
        setCurrentIndex(target.index);
        setResult(target.result);
        setViewingSnapshotIndex(target.index);
        return;
      }
    }
    setCurrentIndex(Math.min(...visibleChapterOrders));
  }, [visibleChapterOrders, currentIndex]);

  const handleSearchEntitySelect = useCallback((type: 'character' | 'location' | 'arc', name: string) => {
    setShowSearch(false);
    setSearchEntity({ type, name });
  }, []);

  const applyResultEdit = useCallback((
    updatedResult: AnalysisResult,
    propagate?: SnapshotTransform,
  ) => {
    if (!book) return;
    // When propagating, shallow-copy to guarantee a new reference so React re-renders
    // even if the transform was a no-op on the current result (e.g. historical-only entity)
    const newResult = propagate ? { ...updatedResult } : updatedResult;
    setResult(newResult);
    const cur = storedRef.current;
    if (cur) {
      let updated: StoredBookState = applyEdit(cur, viewingSnapshotIndex, newResult, propagate);
      const latestArcs = updated.result.arcs ?? [];

      // Sync per-book parentArcs in container with arc edits (rename, delete, merge, split)
      if (updated.container) {
        const oldArcNamesS = new Set((cur.result.arcs ?? []).map((a) => a.name));
        const newArcNamesS = new Set((latestArcs).map((a) => a.name));
        const removedS = [...oldArcNamesS].filter((n) => !newArcNamesS.has(n));
        const addedS = [...newArcNamesS].filter((n) => !oldArcNamesS.has(n));

        const syncedBooks = updated.container.books.map((b) => {
          if (!b.parentArcs?.length) return b;
          let bookParentArcs: ParentArc[];
          if (removedS.length === 1 && addedS.length === 1) {
            bookParentArcs = b.parentArcs.map((pa) => ({
              ...pa,
              children: pa.children.map((c) => c === removedS[0] ? addedS[0] : c),
            }));
          } else {
            bookParentArcs = b.parentArcs.map((pa) => ({
              ...pa,
              children: pa.children.filter((c) => !removedS.includes(c)),
            }));
            if (addedS.length > 0 && removedS.length === 0) {
              const newArcs = (latestArcs).filter((a) => addedS.includes(a.name));
              for (const na of newArcs) {
                const placed = bookParentArcs.find((pa) =>
                  pa.children.some((c) => {
                    const existing = (latestArcs).find((a) => a.name === c);
                    return existing?.characters.some((ch) => na.characters.includes(ch));
                  })
                );
                if (placed) placed.children.push(na.name);
                else bookParentArcs[bookParentArcs.length - 1]?.children.push(na.name);
              }
            }
          }
          bookParentArcs = bookParentArcs.filter((pa) => pa.children.length > 0);
          return { ...b, parentArcs: bookParentArcs.length > 0 ? bookParentArcs : undefined };
        });
        updated = { ...updated, container: { ...updated.container, books: syncedBooks } };
      }

      storedRef.current = updated;
      persistState(book.title, book.author, updated);
      if (propagate) {
        rebuildEntityGraph(containerKey(book.title, book.author), updated.snapshots).catch((err) => {
          console.error('[entity-graph] rebuildEntityGraph failed:', err);
        });
      }
    }
  }, [book, viewingSnapshotIndex]);

  // Keep bookRef in sync so the queue processor can read the active book without stale closures
  useEffect(() => { bookRef.current = book; }, [book]);

  // Queue processor: runs one job at a time, saving results to localStorage
  useEffect(() => {
    if (queueRunningRef.current) return;
    const job = queue.find((j) => j.status === 'waiting');
    if (!job) return;

    queueRunningRef.current = true;
    queueCancelRef.current = false;
    const { id, title, author } = job;
    setQueue((q) => q.map((j) => j.id === id ? { ...j, status: 'running' as const } : j));

    async function run() {
      try {
        const stored = await loadBookState(title, author);
        if (!stored?.bookMeta) throw new Error('No book metadata — open the book first');

        const entries = await loadChapters(title, author);
        if (!entries?.length) throw new Error('The book’s text isn’t here. Open its file again.');
        const textMap = new Map(entries.map(({ id: cid, text }) => [cid, text]));

        const chapters = stored.bookMeta.chapters.map((ch) => ({ ...ch, text: textMap.get(ch.id) ?? '' }));
        const startIndex = stored.lastAnalyzedIndex >= 0 ? stored.lastAnalyzedIndex + 1 : 0;
        const toIndex = chapters.length - 1;
        const total = toIndex - startIndex + 1;

        if (total <= 0) {
          setQueue((q) => q.map((j) => j.id === id ? { ...j, status: 'done' as const } : j));
          return;
        }

        let accumulated: AnalysisResult | null = stored.lastAnalyzedIndex >= 0 ? stored.result : null;
        let snapshots = [...(stored.snapshots ?? [])];
        const excluded = getExcludedOrders(stored.container);
        let latestStored: StoredBookState = { ...stored };
        let recentText = '';
        const MAX_RECENT_TEXT = 30_000;

        for (let i = startIndex; i <= toIndex; i++) {
          if (queueCancelRef.current) {
            setQueue((q) => q.map((j) => j.id === id ? { ...j, status: 'waiting' as const, progress: undefined } : j));
            return;
          }
          setQueue((q) => q.map((j) => j.id === id
            ? { ...j, progress: { current: i - startIndex + 1, total, chapterTitle: chapters[i]?.title } }
            : j));

          const ch = chapters[i];
          if (excluded.has(i)) {
            if (accumulated) {
              snapshots = upsertSnapshot(snapshots, i, accumulated);
              latestStored = { ...latestStored, lastAnalyzedIndex: i, result: accumulated, snapshots };
              persistState(title, author, latestStored);
              if (bookRef.current?.title === title && bookRef.current?.author === author) {
                storedRef.current = latestStored;
              }
            }
            continue;
          }

          const { result: chResult, model: chModel, events: chEvents } = await analyzeChapter(title, author, { title: ch.title, text: ch.text }, accumulated, i, chapters);
          accumulated = chResult;
          recentText += `\n=== ${ch.title} ===\n${ch.text}`;
          if (recentText.length > MAX_RECENT_TEXT) recentText = recentText.slice(-MAX_RECENT_TEXT);
          snapshots = upsertSnapshot(snapshots, i, accumulated, chModel, APP_VERSION, chEvents);
          latestStored = { ...latestStored, lastAnalyzedIndex: i, result: accumulated, snapshots };
          persistState(title, author, latestStored);

          // If this is the active book, update the live view too
          if (bookRef.current?.title === title && bookRef.current?.author === author) {
            storedRef.current = latestStored;
            setResult(accumulated);
            setViewingSnapshotIndex(null);
          }

          // Periodic reconciliation every 10 chapters
          const chaptersProcessed = i - startIndex + 1;
          if (accumulated && chaptersProcessed > 0 && chaptersProcessed % 10 === 0) {
            setQueue((q) => q.map((j) => j.id === id
              ? { ...j, progress: { current: chaptersProcessed, total, chapterTitle: 'Reconciling…' } }
              : j));
            try {
              accumulated = await reconcileResult(title, author, accumulated, recentText);
              snapshots = upsertSnapshot(snapshots, i, accumulated, chModel, APP_VERSION, chEvents);
              latestStored = { ...latestStored, result: accumulated, snapshots };
              persistState(title, author, latestStored);
              if (bookRef.current?.title === title && bookRef.current?.author === author) {
                storedRef.current = latestStored;
                setResult(accumulated);
              }
            } catch (reconcileErr) {
              console.warn('[queue] Periodic reconciliation failed, continuing:', reconcileErr);
            }
          }
        }

        // Final reconciliation after all chapters processed
        if (accumulated) {
          setQueue((q) => q.map((j) => j.id === id
            ? { ...j, progress: { current: total, total, chapterTitle: 'Reconciling…' } }
            : j));
          try {
            accumulated = await reconcileResult(title, author, accumulated, recentText);
            const lastSnapshot = snapshots.find((s) => s.index === toIndex);
            snapshots = upsertSnapshot(snapshots, toIndex, accumulated, lastSnapshot?.model, APP_VERSION, lastSnapshot?.events);
            latestStored = { ...latestStored, result: accumulated, snapshots };
            persistState(title, author, latestStored);
            if (bookRef.current?.title === title && bookRef.current?.author === author) {
              storedRef.current = latestStored;
              setResult(accumulated);
            }
          } catch (reconcileErr) {
            console.warn('[queue] Final reconciliation failed, keeping unreconciled result:', reconcileErr);
          }
        }

        // Generate parent arcs after full book processing
        if (accumulated?.arcs?.length) {
          try {
            const parentArcs = await generateParentArcs(title, author, accumulated.arcs);
            const updatedBooks = latestStored.container.books.map((b, i) =>
              i === 0 ? { ...b, parentArcs } : b
            );
            latestStored = { ...latestStored, container: { ...latestStored.container, books: updatedBooks } };
            persistState(title, author, latestStored);
            if (bookRef.current?.title === title && bookRef.current?.author === author) {
              storedRef.current = latestStored;
            }
          } catch (e) { console.warn('[parent-arcs] Queue generation failed:', e); }
        }

        setQueue((q) => q.map((j) => j.id === id ? { ...j, status: 'done' as const, progress: undefined } : j));
      } catch (err) {
        setQueue((q) => q.map((j) => j.id === id
          ? { ...j, status: 'error' as const, error: err instanceof Error ? err.message : 'Failed', progress: undefined }
          : j));
      } finally {
        queueRunningRef.current = false;
      }
    }

    run();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue]);

  function activateBook(parsed: ParsedEbook, initialStored: StoredBookState | null) {
    const bookMeta: BookMeta = {
      chapters: parsed.chapters.map(({ id, title, order, bookIndex, bookTitle, preview, contentType }) =>
        ({ id, title, order, bookIndex, bookTitle, preview, contentType })),
      books: parsed.books,
    };
    let stateToSave: StoredBookState = initialStored
      ? { ...initialStored, bookMeta }
      : { lastAnalyzedIndex: -2, result: { characters: [], summary: '' }, snapshots: [], bookMeta, container: { books: [], unassignedChapters: [] } };

    // Build container if missing (always — single or multi-book)
    if (!stateToSave.container || stateToSave.container.books.length === 0) {
      const chapterTexts = new Map<number, { title: string; text: string }>();
      for (const ch of parsed.chapters) {
        chapterTexts.set(ch.order, { title: ch.title, text: ch.text });
      }
      const ctr = buildContainer(bookMeta, detectChapterRange, chapterTexts, parsed.title);
      stateToSave = { ...stateToSave, container: ctr };
    }

    storedRef.current = stateToSave;
    setContainerRev(r => r + 1);
    persistState(parsed.title, parsed.author, stateToSave);
    // Persist chapter texts in IndexedDB so re-upload is not required next session
    const chaptersWithText = parsed.chapters.filter((ch) => ch.text).map((ch) => ({
      id: ch.id,
      text: ch.text,
      htmlHead: (ch as unknown as Record<string, string>)._htmlHead,
    }));
    if (chaptersWithText.length > 0) {
      saveChapters(parsed.title, parsed.author, chaptersWithText).catch(() => {});
    }
    seriesBaseRef.current = initialStored?.lastAnalyzedIndex === -1 ? initialStored.result : null;
    setChapterRangeState(initialStored?.chapterRange ?? null);
    setBook(parsed);
    rememberOpenBook({ title: parsed.title, author: parsed.author });
    setBookFilter({ mode: 'all' });
    if (initialStored && initialStored.lastAnalyzedIndex >= 0) {
      const bookmark = initialStored.readingBookmark;
      if (bookmark != null && bookmark < initialStored.lastAnalyzedIndex) {
        // Load the bookmark's snapshot as the default view
        const snap = bestSnapshot(initialStored.snapshots, bookmark);
        setResult(snap?.result ?? initialStored.result);
        setViewingSnapshotIndex(snap?.index ?? null);
        setSpoilerDismissedIndex(null);
        setCurrentIndex(bookmark);
      } else {
        setResult(initialStored.result);
        setViewingSnapshotIndex(null);
        setSpoilerDismissedIndex(null);
        const nextIdx = Math.min(initialStored.lastAnalyzedIndex + 1, parsed.chapters.length - 1);
        setCurrentIndex(nextIdx);
      }
    } else {
      setViewingSnapshotIndex(null);
      setSpoilerDismissedIndex(null);
      setCurrentIndex(0);
    }

    const isNewBook = !initialStored || initialStored.lastAnalyzedIndex === -2;
    const hasNoRange = !initialStored?.chapterRange;
    const hasText = parsed.chapters.some((ch) => ch.text);

    if (isNewBook && hasNoRange && hasText) {
      const detected = detectChapterRange(parsed.chapters);
      setChapterRangeState(detected);
      setNeedsSetup(true);
    } else {
      setNeedsSetup(false);
    }

    // Show book structure editor for books with unconfirmed structure
    if (stateToSave.container.books.some((b) => !b.confirmed)) {
      setBookStructureMode('setup');
      setShowBookStructureEditor(true);
    }
  }

  async function loadBookFromMeta(title: string, author: string) {
    let stored = await loadBookState(title, author);
    if (!stored) return;

    // Try to restore chapter texts from IndexedDB
    let textMap: Map<string, string> | null = null;
    try {
      const entries = await loadChapters(title, author);
      if (entries && entries.length > 0) {
        textMap = new Map(entries.map(({ id, text }) => [id, text]));
      }
    } catch { /* IndexedDB unavailable — proceed without text */ }
    const parsed: ParsedEbook = stored.bookMeta
      ? {
          title,
          author,
          chapters: stored.bookMeta.chapters.map((ch) => ({ ...ch, text: textMap?.get(ch.id) ?? '' })),
          books: stored.bookMeta.books ?? [],
        }
      : {
          title,
          author,
          // No chapter list available — analysis data still loads fine
          chapters: [],
          books: [],
        };
    activateBook(parsed, stored);
  }

  /** Called whenever the user selects a chapter in the sidebar */
  function handleChapterChange(i: number) {
    setCurrentIndex(i);
    const stored = storedRef.current;
    if (!stored || stored.lastAnalyzedIndex < 0) return;

    const bookmark = Math.min(
      stored.readingBookmark ?? stored.lastAnalyzedIndex,
      stored.lastAnalyzedIndex,
    );

    if (i > bookmark) {
      // Beyond bookmark — don't load snapshot yet, show spoiler warning
      setSpoilerDismissedIndex(null);
      return;
    }

    // Within bookmark — clear spoiler state and load snapshot
    setSpoilerDismissedIndex(null);

    if (i >= stored.lastAnalyzedIndex) {
      setResult(stored.result);
      setViewingSnapshotIndex(null);
    } else {
      const snap = bestSnapshot(stored.snapshots, i);
      if (snap) {
        setResult(snap.result);
        setViewingSnapshotIndex(snap.index);
      }
    }
  }

  function handleDismissSpoiler() {
    const stored = storedRef.current;
    if (!stored) return;
    setSpoilerDismissedIndex(currentIndex);
    if (currentIndex >= stored.lastAnalyzedIndex) {
      setResult(stored.result);
      setViewingSnapshotIndex(null);
    } else {
      const snap = bestSnapshot(stored.snapshots, currentIndex);
      if (snap) {
        setResult(snap.result);
        setViewingSnapshotIndex(snap.index);
      }
    }
  }

  const handleFile = useCallback(async (file: File) => {
    // A shared or exported book, not an ebook
    if (isBookFile(file.name)) {
      await handleImport(file);
      return;
    }
    setParsing(true);
    setParseError(null);
    setBook(null);
    setPendingBook(null);
    setSeriesOptions([]);
    setResult(null);
    storedRef.current = null;
    seriesBaseRef.current = null;
    try {
      const parsed = await parseBook(file);
      const ownStored = await loadBookState(parsed.title, parsed.author);
      if (ownStored) {
        activateBook(parsed, ownStored);
        return;
      }
      const others = listSavedBooks(parsed.title, parsed.author).filter((b) => b.lastAnalyzedIndex >= 0);
      if (others.length > 0) {
        const withFlags = await Promise.all(others.map(async (b) => {
          const state = await loadBookState(b.title, b.author);
          return { ...b, hasContainer: !!(state?.container?.books?.length && state?.bookMeta) };
        }));
        setPendingBook(parsed);
        setSeriesOptions(withFlags);
      } else {
        activateBook(parsed, null);
      }
    } catch (err) {
      setParseError(err instanceof Error ? err.message : 'That book couldn’t be read.');
    } finally {
      setParsing(false);
    }
  }, []);

  // Books opened from other Android apps. One that arrives during an analysis waits for it to finish.
  const [incomingUrl, setIncomingUrl] = useState<string | null>(null);
  useEffect(() => listenForBooks(setIncomingUrl), []);
  useEffect(() => {
    if (!incomingUrl || !migrationDone || analyzing || rebuilding) return;
    setIncomingUrl(null);
    setShowWorkshop(false);
    fetchBook(incomingUrl).then(handleFile, (err: Error) => {
      setBook(null);
      setUploadTab('file');
      setParseError(err.message);
    });
  }, [incomingUrl, migrationDone, analyzing, rebuilding, handleFile]);

  // Pick up where the reader left off, unless another app just sent a book.
  const resumed = useRef(false);
  useEffect(() => {
    if (!migrationDone || resumed.current) return;
    resumed.current = true;
    const last = lastOpenBook();
    if (last && !incomingUrl && !bookRef.current) void loadBookFromMeta(last.title, last.author);
    else if (listSavedBooks().length) setUploadTab('mybooks');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [migrationDone]);

  /** Give an imported book its text, keeping the analysis it came with. */
  const epubInputRef = useRef<HTMLInputElement>(null);
  async function addText(file: File) {
    const stored = storedRef.current;
    if (!book || !stored) return;
    setAnalyzeError(null);
    try {
      const parsed = await parseBook(file);
      if (!isSameBook(book.chapters, parsed.chapters)) {
        throw new Error(`That file doesn’t match “${book.title}”. It needs to be the same edition, with the same chapters.`);
      }
      activateBook({ ...parsed, title: book.title, author: book.author }, stored);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'That book couldn’t be read.');
    }
  }

  async function handleContinueFrom(prevTitle: string, prevAuthor: string) {
    if (!pendingBook) return;
    const prevStored = await loadBookState(prevTitle, prevAuthor);
    if (!prevStored) { activateBook(pendingBook, null); return; }
    const carried: StoredBookState = { lastAnalyzedIndex: -1, result: prevStored.result, snapshots: [], container: prevStored.container };
    setPendingBook(null);
    setSeriesOptions([]);
    activateBook(pendingBook, carried);
  }

  function handleStartFresh() {
    if (!pendingBook) return;
    setPendingBook(null);
    setSeriesOptions([]);
    activateBook(pendingBook, null);
  }

  function analyzableIndices(from: number, to: number): number[] {
    if (!book) return [];
    const result: number[] = [];
    for (let i = from; i <= to; i++) {
      const ch = book.chapters[i];
      if (!ch) continue;
      if (visibleChapterOrders && !visibleChapterOrders.has(i)) continue;
      result.push(i);
    }
    return result;
  }

  /** If no AI provider is set up, ask for one and run `retry` once it is. */
  async function providerReady(retry: () => void): Promise<boolean> {
    const { canAnalyze, loadAiSettings } = await import('@/lib/ai-client');
    if (canAnalyze(loadAiSettings())) return true;
    setupRetryRef.current = retry;
    setShowSetupPrompt(true);
    return false;
  }

  /** `from` starts partway in, for someone who picks up a series at a later book. */
  const analyzeTo = useCallback(async (lastChapter: number, from?: number) => {
    if (!book || needsSetup) return;

    if (!await providerReady(() => analyzeTo(lastChapter, from))) return;

    analyzeCancelRef.current = false;
    setAnalyzing(true);
    setAnalyzeError(null);

    const range = from === undefined ? chapterRange : { start: from, end: chapterRange?.end ?? book.chapters.length - 1 };
    if (from !== undefined) setChapterRange(range);
    const stored = storedRef.current;
    const rangeStart = range?.start ?? 0;
    const rangeEnd = range?.end ?? (book.chapters.length - 1);
    const lastAnalyzed = stored && stored.lastAnalyzedIndex >= 0 ? stored.lastAnalyzedIndex : -1;
    const startIndex = Math.max(lastAnalyzed + 1, rangeStart);
    const endIndex = Math.min(lastChapter, rangeEnd);
    const toAnalyze = analyzableIndices(startIndex, endIndex);
    const total = toAnalyze.length;
    if (total === 0) { setAnalyzing(false); setRebuildProgress(null); return; }
    setRebuildProgress({ current: 0, total });

    let accumulated: AnalysisResult | null =
      stored && stored.lastAnalyzedIndex >= 0 ? stored.result : seriesBaseRef.current;
    let snapshots: Snapshot[] = stored?.snapshots ?? [];
    const analyzeBase = stored ?? { lastAnalyzedIndex: -1, result: { characters: [], summary: '' }, snapshots: [], container: { books: [], unassignedChapters: [] } };

    try {
      for (let step = 0; step < toAnalyze.length; step++) {
        if (analyzeCancelRef.current) break;
        const i = toAnalyze[step];
        const ch = book.chapters[i];
        setRebuildProgress({ current: step + 1, total, chapterTitle: ch.title, chapterIndex: i });
        const { result: chapterResult, model: chapterModel, events: chapterEvents } = await analyzeChapter(book.title, book.author, { title: ch.title, text: ch.text }, accumulated, i, book.chapters);
        accumulated = chapterResult;
        snapshots = upsertSnapshot(snapshots, i, accumulated, chapterModel, APP_VERSION, chapterEvents);
        const partial: StoredBookState = { ...analyzeBase, lastAnalyzedIndex: i, result: accumulated, snapshots };
        storedRef.current = partial;
        persistState(book.title, book.author, partial);
        setResult(accumulated);
        setViewingSnapshotIndex(null);
      }

      // Two entries can turn out to be one person ("Strider" is Aragorn). Whole books are checked as they
      // go; someone reading along gets the same check every few chapters.
      const analyzed = storedRef.current;
      if (analyzed && accumulated && !analyzeCancelRef.current && Math.floor(snapshots.length / TIDY_EVERY) > Math.floor((snapshots.length - toAnalyze.length) / TIDY_EVERY)) {
        setRebuildProgress({ current: total, total, chapterTitle: 'Checking for duplicates…' });
        try {
          const last = analyzed.lastAnalyzedIndex;
          const tidied = await reconcileResult(book.title, book.author, accumulated, book.chapters[last]?.text);
          const previous = analyzed.snapshots.find((s) => s.index === last);
          storedRef.current = { ...analyzed, result: tidied, snapshots: upsertSnapshot(analyzed.snapshots, last, tidied, previous?.model, APP_VERSION, previous?.events) };
          persistState(book.title, book.author, storedRef.current);
          setResult(tidied);
        } catch (err) {
          console.warn('[analyze] Duplicate check failed, continuing:', err);
        }
      }

      // Generate parent arcs if all chapters in range are now analyzed
      const rEnd = chapterRange?.end ?? (book.chapters.length - 1);
      const withParents = await maybeGenerateParentArcs(storedRef.current!, book.title, book.author, rEnd, analyzeCancelRef.current);
      storedRef.current = withParents;
      persistState(book.title, book.author, withParents);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Analysis failed.');
    } finally {
      setAnalyzing(false);
      setRebuildProgress(null);
      analyzeCancelRef.current = false;
    }
  }, [book, visibleChapterOrders, chapterRange, needsSetup]);

  const handleAnalyze = () => analyzeTo(currentIndex);

  const handleRebuild = useCallback(async () => {
    if (!book) return;
    if (!await providerReady(handleRebuild)) return;
    rebuildCancelRef.current = false;
    setRebuilding(true);
    setAnalyzeError(null);
    const rebuildRangeStart = chapterRange?.start ?? 0;
    const rebuildRangeEnd = Math.min(currentIndex, chapterRange?.end ?? currentIndex);
    const toRebuild = analyzableIndices(rebuildRangeStart, rebuildRangeEnd);
    const rebuildTotal = toRebuild.length;
    if (rebuildTotal === 0) { setRebuilding(false); setRebuildProgress(null); return; }
    setRebuildProgress({ current: 0, total: rebuildTotal });

    let accumulated: AnalysisResult | null = seriesBaseRef.current;
    let snapshots: Snapshot[] = storedRef.current?.snapshots ?? [];
    const rebuildBase = storedRef.current ?? { lastAnalyzedIndex: -1, result: { characters: [], summary: '' }, snapshots: [], container: { books: [], unassignedChapters: [] } };

    try {
      for (let step = 0; step < toRebuild.length; step++) {
        if (rebuildCancelRef.current) break;
        const i = toRebuild[step];
        const ch = book.chapters[i];
        setRebuildProgress({ current: step + 1, total: rebuildTotal, chapterTitle: ch.title, chapterIndex: i });
        const { result: rebuildResult, model: rebuildModel, events: rebuildEvents } = await analyzeChapter(book.title, book.author, { title: ch.title, text: ch.text }, accumulated, i, book.chapters);
        accumulated = rebuildResult;
        snapshots = upsertSnapshot(snapshots, i, accumulated, rebuildModel, APP_VERSION, rebuildEvents);
        const partial: StoredBookState = { ...rebuildBase, lastAnalyzedIndex: i, result: accumulated, snapshots };
        storedRef.current = partial;
        persistState(book.title, book.author, partial);
        setResult(accumulated);
        setViewingSnapshotIndex(null);
      }

      const rEnd = chapterRange?.end ?? (book.chapters.length - 1);
      const withParents = await maybeGenerateParentArcs(storedRef.current!, book.title, book.author, rEnd, rebuildCancelRef.current);
      storedRef.current = withParents;
      persistState(book.title, book.author, withParents);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Rebuild failed.');
    } finally {
      setRebuilding(false);
      setRebuildProgress(null);
      rebuildCancelRef.current = false;
    }
  }, [book, currentIndex, visibleChapterOrders, chapterRange]);

  // Process the full range start→end regardless of currentIndex
  const handleProcessBook = useCallback(async () => {
    if (!book) return;
    if (!await providerReady(handleProcessBook)) return;
    rebuildCancelRef.current = false;
    setRebuilding(true);
    setAnalyzeError(null);
    const rangeStart = chapterRange?.start ?? 0;
    const rangeEnd = chapterRange?.end ?? (book.chapters.length - 1);
    const toProcess = analyzableIndices(rangeStart, rangeEnd);
    const total = toProcess.length;
    if (total === 0) { setRebuilding(false); setRebuildProgress(null); return; }
    setRebuildProgress({ current: 0, total });

    let accumulated: AnalysisResult | null = seriesBaseRef.current;
    let snapshots: Snapshot[] = storedRef.current?.snapshots ?? [];
    const processBase = storedRef.current ?? { lastAnalyzedIndex: -1, result: { characters: [], summary: '' }, snapshots: [], container: { books: [], unassignedChapters: [] } };

    try {
      for (let step = 0; step < toProcess.length; step++) {
        if (rebuildCancelRef.current) break;
        const i = toProcess[step];
        const ch = book.chapters[i];
        setRebuildProgress({ current: step + 1, total, chapterTitle: ch.title, chapterIndex: i });
        const { result: chResult, model: chModel, events: chEvents } = await analyzeChapter(book.title, book.author, { title: ch.title, text: ch.text }, accumulated, i, book.chapters);
        accumulated = chResult;
        snapshots = upsertSnapshot(snapshots, i, accumulated, chModel, APP_VERSION, chEvents);
        const partial: StoredBookState = { ...processBase, lastAnalyzedIndex: i, result: accumulated, snapshots };
        storedRef.current = partial;
        persistState(book.title, book.author, partial);
        setResult(accumulated);
        setCurrentIndex(i);
        setViewingSnapshotIndex(null);
      }

      const rEnd = chapterRange?.end ?? (book.chapters.length - 1);
      const withParents = await maybeGenerateParentArcs(storedRef.current!, book.title, book.author, rEnd, rebuildCancelRef.current);
      storedRef.current = withParents;
      persistState(book.title, book.author, withParents);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Process failed.');
    } finally {
      setRebuilding(false);
      setRebuildProgress(null);
      rebuildCancelRef.current = false;
    }
  }, [book, visibleChapterOrders, chapterRange]);

  const handleDeleteSnapshot = useCallback((index: number) => {
    if (!book || !storedRef.current) return;
    const cur = storedRef.current;
    // Remove snapshot at index and all later ones (they're based on the deleted analysis)
    const newSnapshots = cur.snapshots.filter((s) => s.index < index);
    if (newSnapshots.length === 0) {
      const updated: StoredBookState = { lastAnalyzedIndex: -2, result: { characters: [], summary: '' }, snapshots: [], bookMeta: cur.bookMeta, container: cur.container };
      storedRef.current = updated;
      persistState(book.title, book.author, updated);
      rebuildEntityGraph(containerKey(book.title, book.author), []).catch((err) => {
        console.error('[entity-graph] rebuildEntityGraph failed:', err);
      });
      setResult(null);
      setViewingSnapshotIndex(null);
      return;
    }
    const sortedSnaps = [...newSnapshots].sort((a, b) => b.index - a.index);
    const newLastIdx = sortedSnaps[0].index;
    const newResult = sortedSnaps[0].result;
    const updated: StoredBookState = { lastAnalyzedIndex: newLastIdx, result: newResult, snapshots: newSnapshots, bookMeta: cur.bookMeta, container: cur.container };
    storedRef.current = updated;
    persistState(book.title, book.author, updated);
    rebuildEntityGraph(containerKey(book.title, book.author), newSnapshots).catch((err) => {
      console.error('[entity-graph] rebuildEntityGraph failed:', err);
    });
    setResult(newResult);
    setViewingSnapshotIndex(null);
    if (currentIndex > newLastIdx) setCurrentIndex(newLastIdx);
  }, [book, currentIndex]);

  const characters = result?.characters ?? [];
  // The bookmark is the spoiler ceiling. Looking back at an earlier chapter doesn't lower it,
  // and choosing "Show anyway" on a later one raises it.
  const lastAnalyzed = storedRef.current?.lastAnalyzedIndex ?? 0;
  const currentChapterIndex = spoilerDismissedIndex ?? Math.max(0, Math.min(storedRef.current?.readingBookmark ?? lastAnalyzed, lastAnalyzed));
  /** Chapters the reader has reached. Anything that shows or sends story content takes these, not every stored chapter. */
  const readSnapshots = useMemo(() => visibleSnapshots.filter((s) => s.index <= currentChapterIndex), [visibleSnapshots, currentChapterIndex]);
  const derived = useDerivedEntities(readSnapshots, result ?? null);
  /** Asked first: the question whose answer was just taken back. */
  const askFirst = useRef<string | null>(null);
  /** Not answered yet. What was read last matters most. */
  function openQuestions(chapters: Snapshot[]): Doubtful[] {
    const answered = new Set(storedRef.current?.answered);
    const first = askFirst.current;
    return findDoubtful(chapters, (i) => book?.chapters[i]?.text).filter((d) => !answered.has(d.id))
      .sort((a, b) => Number(b.id === first) - Number(a.id === first) || b.chapter - a.chapter);
  }
  // Looking through a long book takes a moment, so it waits until the screen has settled.
  useEffect(() => {
    if (!book || analyzing || rebuilding) return;
    const t = setTimeout(() => {
      setDoubtful(openQuestions(readSnapshots));
    }, 400);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book, readSnapshots, analyzing, rebuilding]);
  /** Save what an answer, or taking one back, made of the book. */
  function keepAnswer(updated: StoredBookState, changed: boolean) {
    if (!book) return;
    const saved = changed ? { ...updated, snapshots: shareUnchanged(updated.snapshots) } : updated;
    storedRef.current = saved;
    persistState(book.title, book.author, saved);
    const shown = viewingSnapshotIndex === null ? saved.result : saved.snapshots.find((s) => s.index === viewingSnapshotIndex)?.result;
    if (shown) setResult({ ...shown });
    setContainerRev((r) => r + 1);
  }
  function settleDoubt(d: Doubtful, answer: Answer, said: { question: string; answer: string }) {
    if (!storedRef.current) return;
    keepAnswer(answerDoubt(storedRef.current, d, answer, said), !('right' in answer));
    setDoubtful(doubtful.filter((x) => x.id !== d.id));
  }
  /** Answers to show. Version 0.0.23 kept no record, but anything called right can still be asked again. */
  function knownAnswers(): AnswerRecord[] {
    const cur = storedRef.current;
    const recorded = cur?.answers ?? [];
    const older = new Set((cur?.answered ?? []).filter((id) => !recorded.some((a) => a.id === id)));
    if (!older.size) return recorded;
    const asked = findDoubtful(readSnapshots, (i) => book?.chapters[i]?.text).filter((d) => older.has(d.id));
    return [...asked.map((d) => ({ id: d.id, question: questionFor(d, (book?.chapters ?? []).map((ch) => ch.title)), answer: 'You said this was right', changes: [] })), ...recorded];
  }
  function takeBack(id: string) {
    if (!storedRef.current || !book) return;
    const updated = undoAnswer(storedRef.current, id);
    keepAnswer(updated, true);
    askFirst.current = id;
    setDoubtful(openQuestions(updated.snapshots.filter((s) => s.index <= currentChapterIndex)));
  }

  // Build last-mentioned-chapter maps from snapshot events (names actually mentioned per chapter),
  // bounded to snapshots at or before the selected chapter.
  const { charLastMentioned, locLastMentioned } = useMemo(() => {
    const charMap = new Map<string, number>();
    const locMap = new Map<string, number>();
    if (!result) return { charLastMentioned: charMap, locLastMentioned: locMap };

    const charAlias = new Map<string, string>();
    for (const c of result.characters) {
      const canonical = c.name.toLowerCase();
      charAlias.set(canonical, canonical);
      for (const a of c.aliases ?? []) charAlias.set(a.toLowerCase(), canonical);
    }
    const locAlias = new Map<string, string>();
    for (const l of result.locations ?? []) {
      const canonical = l.name.toLowerCase();
      locAlias.set(canonical, canonical);
      for (const a of l.aliases ?? []) locAlias.set(a.toLowerCase(), canonical);
    }

    for (const snap of readSnapshots) {
      if (!snap.events?.length) continue;
      for (const ev of snap.events) {
        for (const n of ev.characters ?? []) {
          const k = charAlias.get(n.toLowerCase());
          if (!k) continue;
          const prev = charMap.get(k) ?? -1;
          if (snap.index > prev) charMap.set(k, snap.index);
        }
        for (const n of ev.locations ?? []) {
          const k = locAlias.get(n.toLowerCase());
          if (!k) continue;
          const prev = locMap.get(k) ?? -1;
          if (snap.index > prev) locMap.set(k, snap.index);
        }
      }
    }
    return { charLastMentioned: charMap, locLastMentioned: locMap };
  }, [result, readSnapshots]);

  // Fallback for characters when no events recorded that name: parse Character.lastSeen (chapter title).
  const chapterTitleToIndex = useMemo(() => {
    const map = new Map<string, number>();
    if (!book) return map;
    for (let i = 0; i < book.chapters.length; i++) {
      const t = book.chapters[i].title;
      if (!map.has(t)) map.set(t, i);
    }
    return map;
  }, [book]);
  const charRecency = (c: Character): number => {
    const fromEvents = charLastMentioned.get(c.name.toLowerCase());
    if (fromEvents !== undefined) return fromEvents;
    return chapterTitleToIndex.get(c.lastSeen) ?? -1;
  };

  const displayed = [...characters].sort((a, b) => {
    const la = charRecency(a);
    const lb = charRecency(b);
    if (la !== lb) return lb - la;
    if (sortKey === 'name') return a.name.localeCompare(b.name);
    if (sortKey === 'status') return a.status.localeCompare(b.status);
    return IMPORTANCE_ORDER[a.importance] - IMPORTANCE_ORDER[b.importance];
  });
  const displayedLocations = [...(result?.locations ?? [])].sort((a, b) => {
    const la = locLastMentioned.get(a.name.toLowerCase()) ?? -1;
    const lb = locLastMentioned.get(b.name.toLowerCase()) ?? -1;
    if (la !== lb) return lb - la;
    return a.name.localeCompare(b.name);
  });

  if (pendingBook) {
    return (
      <main className="min-h-full">
        <SeriesPicker
          newBookTitle={pendingBook.title}
          newBookAuthor={pendingBook.author}
          savedBooks={seriesOptions}
          onAppendToSeries={handleAppendToSeries}
          onContinueFrom={handleContinueFrom}
          onStartFresh={handleStartFresh}
        />
      </main>
    );
  }

  if (!book) {
    void myBooksRev; void migrationDone; // trigger re-render after deletion or migration
    const savedBooks = listSavedBooks();
    return (
      <main className="min-h-full flex flex-col bg-paper">
        <UpdateNotice />
        {showSettings && <SettingsModal onClose={() => setShowSettings(false)} />}
        {submitBook && <LibrarySubmitModal title={submitBook.title} author={submitBook.author} onClose={() => setSubmitBook(null)} />}
        <div className="flex items-end border-b border-border px-2 sm:px-6 pt-4 sm:pt-6 overflow-x-auto scrollbar-none">
          {([
            { key: 'file', label: 'Open a book' },
            { key: 'mybooks', label: `My Books${savedBooks.length > 0 ? ` (${savedBooks.length})` : ''}` },
            { key: 'library', label: 'Library' },
          ] as const).map(({ key, label }) => (
            <button
              key={key}
              onClick={() => setUploadTab(key)}
              suppressHydrationWarning={key === 'mybooks'}
              className={`min-h-11 flex-shrink-0 px-2.5 sm:px-4 py-2 text-[13px] sm:text-sm font-medium rounded-t-lg border-b-2 transition-colors -mb-px whitespace-nowrap ${
                uploadTab === key
                  ? 'border-rust text-rust'
                  : 'border-transparent text-ink-dim hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
          <div className="flex-shrink-0 ml-auto px-2 flex items-center gap-2">
            <ProcessingQueue
              jobs={queue}
              onRemove={(id) => setQueue((q) => q.filter((j) => j.id !== id))}
              onCancelCurrent={() => { queueCancelRef.current = true; }}
              onClearDone={() => setQueue((q) => q.filter((j) => j.status !== 'done' && j.status !== 'error'))}
            />
            <button
              onClick={() => setShowSettings(true)}
              className="min-h-11 px-2 text-xs text-ink-soft"
              aria-label="Settings"
            >
              Settings
            </button>
          </div>
        </div>
        <div className="flex-1 p-4 sm:p-6">
          {uploadTab === 'file' ? (
            <>
              <InstallFirst hasBooks={savedBooks.length > 0} />
              <WelcomeBanner />
              {parseError && <p role="alert" className="mx-auto mb-4 max-w-sm rounded-xl border border-danger/40 bg-danger/10 p-3 text-sm text-danger">{parseError}</p>}
              <UploadZone onFile={handleFile} parsing={parsing} />
            </>
          ) : uploadTab === 'library' ? (
            <GithubLibrary onFile={handleFile} />
          ) : (
            /* My Books */
            <div className="max-w-2xl">
              {/* Import */}
              <div className="mb-5 flex items-center gap-3">
                <label
                  htmlFor="book-file-import"
                  className="flex min-h-11 items-center px-3.5 bg-paper-dark text-ink text-[13px] font-medium rounded-lg cursor-pointer hover:bg-paper-dark/80 transition-colors border border-border"
                >
                  Import .castatlas
                </label>
                <input
                  id="book-file-import"
                  type="file"
                  accept={sharedTypes}
                  className="sr-only"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImport(f); e.target.value = ''; }}
                />
                {importError && <p className="text-xs text-danger">{importError}</p>}
              </div>
              {savedNote && <p role="status" className="mb-4 rounded-xl border border-border bg-paper-raised p-3 text-[13px] text-ink">{savedNote}</p>}

              {savedBooks.length === 0 ? (
                <div className="flex flex-col items-center justify-center min-h-[30vh] gap-3 text-center">
                  <span className="text-4xl opacity-30">📚</span>
                  <p className="text-ink-soft font-medium">No books yet</p>
                  <p className="text-sm text-ink-dim">Books you open will appear here for quick access.</p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-xs font-medium text-ink-dim tabular-nums">
                      {savedBooks.length} saved book{savedBooks.length !== 1 ? 's' : ''}
                    </p>
                  </div>
                  <ul className="space-y-2">
                    {savedBooks.map((entry) => {
                      const analyzed = entry.lastAnalyzedIndex >= 0;
                      const queuedJob = queue.find((j) => j.title === entry.title && j.author === entry.author && (j.status === 'waiting' || j.status === 'running'));
                      const fullyProcessed = entry.chapterCount != null && entry.lastAnalyzedIndex >= entry.chapterCount - 1;
                      return (
                        <li key={`${entry.title}::${entry.author}`} className="overflow-hidden rounded-xl border border-border bg-paper-raised">
                          <button onClick={() => loadBookFromMeta(entry.title, entry.author)} className="block w-full px-4 pb-1 pt-3 text-left">
                            <span className="block font-serif text-base leading-snug text-ink">{entry.title}</span>
                            <span className="mt-0.5 block text-[13px] text-ink-soft">
                              {entry.author} · {!analyzed ? 'Not started' : entry.chapterCount ? `${Math.min(100, Math.round(((entry.lastAnalyzedIndex + 1) / entry.chapterCount) * 100))}% read` : 'Started'}
                            </span>
                          </button>
                          <div className="flex flex-wrap items-center px-2 pb-1 text-[13px] text-ink-soft">
                            {pendingDelete === `${entry.title}::${entry.author}` ? (
                              <>
                                <button
                                  onClick={() => {
                                    deleteBookState(entry.title, entry.author).catch(() => {});
                                    setPendingDelete(null);
                                    setMyBooksRev((r) => r + 1);
                                  }}
                                  className="min-h-11 px-2 font-semibold text-danger"
                                >
                                  Delete this book’s data
                                </button>
                                <button onClick={() => setPendingDelete(null)} className="min-h-11 px-2">Cancel</button>
                              </>
                            ) : (
                              <>
                                {!fullyProcessed && (
                                  <button
                                    onClick={() => setQueue((q) => (queuedJob
                                      ? q.filter((j) => j.id !== queuedJob.id)
                                      : [...q, { id: `${entry.title}::${entry.author}::${Date.now()}`, title: entry.title, author: entry.author, status: 'waiting' }]))}
                                    className={`min-h-11 px-2 ${queuedJob ? 'text-rust' : ''}`}
                                  >
                                    {queuedJob ? 'Stop analyzing' : 'Analyze it all'}
                                  </button>
                                )}
                                {analyzed && <button onClick={() => setSubmitBook({ title: entry.title, author: entry.author })} className="min-h-11 px-2">Share</button>}
                                {analyzed && <button onClick={() => exportBook(entry.title, entry.author)} className="min-h-11 px-2">Export</button>}
                                <button onClick={() => setPendingDelete(`${entry.title}::${entry.author}`)} className="min-h-11 px-2">Delete</button>
                              </>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          )}
        </div>
      </main>
    );
  }

  const stored = storedRef.current;
  void parentArcsRev; // trigger re-render when parent arcs are updated
  const hasStoredState = !!stored && stored.lastAnalyzedIndex >= 0;
  const isSeriesContinuation = stored?.lastAnalyzedIndex === -1;
  const isMetaOnly = book.chapters.every((ch) => !ch.text);
  const busy = analyzing || rebuilding;
  const snapshotIndices = new Set(visibleSnapshots.map((s) => s.index));
  // Whether the displayed result is from a historical snapshot rather than the latest
  const isViewingHistory = viewingSnapshotIndex !== null;
  const readingPosition: ReadingPosition | undefined = stored?.readingPosition ?? (
    stored?.readingBookmark != null ? { chapterIndex: stored.readingBookmark } : undefined
  );

  const isBeyondBookmark = stored?.readingBookmark != null && currentIndex > stored.readingBookmark;
  const showSpoilerBanner = isBeyondBookmark && spoilerDismissedIndex !== currentIndex;

  // The map fills the screen and has its own chapter control.
  const showMap = tab === 'map' && !!result && hasStoredState;
  const storyChapters = book.chapters.flatMap((_, i) => (!visibleChapterOrders || visibleChapterOrders.has(i)) && (!chapterRange || (i >= chapterRange.start && i <= chapterRange.end)) ? [i] : []);
  const finished = !!stored && hasStoredState && !needsSetup && isFinished({
    lastAnalyzed: stored.lastAnalyzedIndex, bookmark: stored.readingBookmark, chapters: storyChapters, analyzed: stored.snapshots.map((s) => s.index),
  });
  const next = stored && hasStoredState && !needsSetup ? nextStep({
    lastAnalyzed: stored.lastAnalyzedIndex,
    bookmark: stored.readingBookmark,
    chapters: storyChapters,
    readable: (i) => !!book.chapters[i].text,
  }) : null;
  // For the first screen: chapters grouped by book, and the book the chosen chapter is in, unless that's the first.
  const pickable = (stored?.container?.books ?? []).filter((b) => !b.excluded).map((b) => ({
    index: b.index, title: b.title,
    chapters: book.chapters.flatMap((_, i) => (i >= b.chapterStart && i <= b.chapterEnd && !b.excludedChapters.includes(i) ? [i] : [])),
  })).filter((b) => b.chapters.length);
  const startBook = pickable.slice(1).find((b) => b.chapters.includes(currentIndex));
  const upToHere = book.chapters.flatMap((_, i) => (i <= currentIndex && (!visibleChapterOrders || visibleChapterOrders.has(i)) ? [i] : []));
  function addNext() {
    if (!next) return;
    if (next.needsText) return void epubInputRef.current?.click();
    if (stored?.readingBookmark != null) handleSetBookmark(next.target);
    if (next.toAnalyze) void analyzeTo(next.target);
    else handleChapterChange(next.target);
    if (next.toAnalyze) setCurrentIndex(next.target);
  }
  const colors = faceColors(castOf(readSnapshots));

  return (
    <FaceColors.Provider value={colors}>
    <main className="h-full flex flex-col overflow-hidden bg-paper">
      <UpdateNotice />
      {/* Modals — unchanged */}
      {showDoubts && stored && (
        <DoubtSheet
          doubts={doubtful} chapterTitles={book.chapters.map((ch) => ch.title)} placesFor={(d) => otherPlaces(stored, d)}
          onAnswer={settleDoubt} onClose={() => setShowDoubts(false)}
          answers={knownAnswers()} onUndo={takeBack} startWithAnswers={showDoubts === 'answers'}
        />
      )}
      {showReport && <ReportSheet book={book} onClose={() => setShowReport(false)} />}
      {showMore && <ReadMoreSheet onClose={() => setShowMore(false)} onReady={() => { setShowMore(false); setAnalyzeError(null); }} />}
      {submitBook && <LibrarySubmitModal title={submitBook.title} author={submitBook.author} onClose={() => setSubmitBook(null)} />}
      {showSettings && <SettingsModal onClose={() => { setShowSettings(false); setShowSetupPrompt(false); }} />}
      {showSetupPrompt && (
        <SetupPrompt
          onComplete={() => { setShowSetupPrompt(false); setupRetryRef.current(); }}
          onOpenSettings={() => { setShowSetupPrompt(false); setShowSettings(true); }}
          onClose={() => setShowSetupPrompt(false)}
        />
      )}
      {showBookmarkModal && book && (
        <BookmarkModal
          chapters={book.chapters}
          currentBookmark={storedRef.current?.readingBookmark ?? null}
          mode={bookmarkModalMode}
          onSelect={(index) => {
            handleSetBookmark(index);
            setShowBookmarkModal(false);
          }}
          onClose={() => {
            // Closing without an answer must not reveal the whole book.
            if (bookmarkModalMode === 'import' && storedRef.current?.readingBookmark == null) handleSetBookmark(0);
            setShowBookmarkModal(false);
          }}
          onShowAll={() => {
            handleSetBookmark(storedRef.current?.lastAnalyzedIndex ?? null);
            setShowBookmarkModal(false);
          }}
          visibleChapterOrders={visibleChapterOrders}
        />
      )}
      {showTimeline && book && (
        <StoryTimeline
          snapshots={readSnapshots}
          chapterTitles={book.chapters.map((ch) => ch.title)}
          currentIndex={viewingSnapshotIndex ?? currentChapterIndex}
          currentResult={result ?? undefined}
          onResultEdit={applyResultEdit}
          readingPosition={readingPosition}
          onSetReadingPosition={handleSetReadingPosition}
          onClose={() => setShowTimeline(false)}
          onJumpToChapter={(i) => { handleChapterChange(i); setShowTimeline(false); }}
          container={stored?.container}
        />
      )}

      {recapChapter !== null && (
        <RecapSheet
          snapshots={readSnapshots}
          chapterTitles={book.chapters.map((ch) => ch.title)}
          chapterIndex={recapChapter}
          onClose={() => setRecapChapter(null)}
          onPerson={(name) => setSearchEntity({ type: 'character', name })}
          onAllChapters={() => { setRecapChapter(null); setShowTimeline(true); }}
        />
      )}

      {/* WorkshopScreen — full-screen overlay */}
      {showWorkshop && stored && (
        <WorkshopScreen
          book={book}
          stored={stored}
          result={result}
          currentIndex={currentIndex}
          onClose={() => setShowWorkshop(false)}
          onChapterChange={handleChapterChange}
          onAnalyze={handleAnalyze}
          onCancelAnalyze={() => { analyzeCancelRef.current = true; }}
          onRebuild={handleRebuild}
          onCancelRebuild={() => { rebuildCancelRef.current = true; }}
          onProcessBook={handleProcessBook}
          onDeleteSnapshot={handleDeleteSnapshot}
          onSetBookmark={handleSetBookmark}
          onSetRange={setChapterRange}
          analyzing={analyzing}
          rebuilding={rebuilding}
          rebuildProgress={rebuildProgress}
          chapterRange={chapterRange}
          snapshotIndices={snapshotIndices}
          visibleChapterOrders={visibleChapterOrders}
          isMetaOnly={isMetaOnly}
          needsSetup={needsSetup}
          onCompleteSetup={completeSetup}
          derived={derived}
          onResultEdit={applyResultEdit}
          currentChapterIndex={currentChapterIndex}
          onSaveContainer={handleSaveContainer}
          onReextractTitles={handleReextractTitles}
          savedBooks={listSavedBooks()}
          onLoadBook={loadBookFromMeta}
          onDeleteBook={(title, author) => { deleteBookState(title, author).catch(() => {}); }}
          onImportFile={handleFile}
          queue={queue}
          onRemoveJob={(id) => setQueue((q) => q.filter((j) => j.id !== id))}
          onCancelCurrentJob={() => { queueCancelRef.current = true; }}
          onClearDone={() => setQueue((q) => q.filter((j) => j.status !== 'done' && j.status !== 'error'))}
        />
      )}

      {/* BookStructureEditor — rendered after WorkshopScreen so the setup modal stacks on top when both are open (e.g. after appending a sequel from Workshop's Library tab) */}
      {showBookStructureEditor && book && storedRef.current?.container && (
        <BookStructureEditor
          container={storedRef.current.container}
          chapters={book.chapters.map(({ order, title, bookIndex, preview, contentType }) =>
            ({ order, title, bookIndex, preview, contentType }))}
          onSave={handleSaveContainer}
          onClose={() => { setShowBookStructureEditor(false); setLockedBookIndices(undefined); }}
          mode={bookStructureMode}
          onReextract={handleReextractTitles}
          lockedBookIndices={lockedBookIndices}
          doubts={book.doubts}
          onReport={() => setShowReport(true)}
        />
      )}

      {/* ExploreHeader */}
      <ExploreHeader
        bookTitle={book.title}
        currentChapterIndex={visibleChapterOrders ? Math.max(0, [...visibleChapterOrders].filter((i) => i <= currentIndex).length - 1) : currentIndex}
        totalChapters={visibleChapterOrders?.size ?? book.chapters.length}
        onChapterPillTap={() => {
          setBookmarkModalMode('update');
          setShowBookmarkModal(true);
        }}
        onOpenWorkshop={() => setShowWorkshop(true)}
        onAnswers={stored?.answered?.length ? () => setShowDoubts('answers') : undefined}
        onReport={() => setShowReport(true)}
        onOpenChat={() => setShowChat(true)}
        onOpenSettings={() => setShowSettings(true)}
        onChangeBook={() => { rememberOpenBook(null); setUploadTab('mybooks'); setBook(null); setResult(null); storedRef.current = null; seriesBaseRef.current = null; }}
        onToggleTheme={toggleTheme}
        isDark={isDark}
        hasStoredState={hasStoredState}
      />

      {/* RecapStrip */}
      {result?.summary && !showMap && (
        <RecapStrip summary={result.summary} onOpen={() => setRecapChapter(currentIndex)} />
      )}

      {/* Main scrollable content area */}
      <div className={showMap ? 'flex-shrink-0 px-3 pt-3 empty:hidden lg:pl-20' : 'flex-1 overflow-y-auto p-4 pb-32 lg:pl-20'}>
{/* Spoiler banner */}
        {showSpoilerBanner && (
          <div className="mb-4 flex items-center gap-3 px-4 py-3 bg-rust/10 border border-rust/30 rounded-xl flex-shrink-0">
            <span className="text-rust text-sm flex-shrink-0">&#9888;</span>
            <p className="flex-1 text-sm text-ink-soft">
              “{shortTitle(book.chapters[currentIndex]?.title ?? '')}” is past your bookmark, “{shortTitle(book.chapters[currentChapterIndex]?.title ?? '')}”.
            </p>
            <button
              onClick={handleDismissSpoiler}
              className="flex-shrink-0 px-3 py-1 text-xs font-medium bg-rust/20 hover:bg-rust/30 text-rust rounded-lg transition-colors"
            >
              Show anyway
            </button>
          </div>
        )}

        {/* Empty state */}
        {(!result || !hasStoredState) && !busy && !rebuildProgress && (
          <div className="flex min-h-[55vh] flex-col items-center justify-center gap-3 px-4 text-center">
            <p className="text-lg font-semibold text-ink">
              {isSeriesContinuation ? 'Your series characters are ready' : 'How far have you read?'}
            </p>
            <p className="max-w-xs text-sm text-ink-soft">
              {isSeriesContinuation
                ? 'Only new chapters will be read. Everyone you already know carries forward.'
                : 'Cast Atlas reads only up to there, then shows you who is where. No spoilers.'}
            </p>
            <select
              value={currentIndex} onChange={(e) => handleChapterChange(Number(e.target.value))} aria-label="Last chapter you have read"
              className="mt-2 h-12 w-full max-w-xs rounded-lg border border-border bg-paper-raised px-3 text-sm text-ink"
            >
              {pickable.length > 1 ? pickable.map((b) => (
                <optgroup key={b.index} label={b.title}>
                  {b.chapters.map((i) => <option key={book.chapters[i].id} value={i}>{normalizeTitle(book.chapters[i].title)}</option>)}
                </optgroup>
              )) : book.chapters.map((ch, i) => (!visibleChapterOrders || visibleChapterOrders.has(i) || i === currentIndex) && (
                <option key={ch.id} value={i}>{normalizeTitle(ch.title)}</option>
              ))}
            </select>
            <button
              onClick={() => (isMetaOnly ? epubInputRef.current?.click() : needsSetup ? setShowWorkshop(true) : handleAnalyze())}
              className="min-h-12 w-full max-w-xs rounded-lg bg-rust text-sm font-semibold text-white"
            >
              {isMetaOnly ? 'Add the book’s file to analyze' : needsSetup ? 'Set up this book' : startBook ? `Read all ${upToHere.length} chapters` : 'Analyze up to here'}
            </button>
            {!isMetaOnly && !needsSetup && startBook && (
              <button
                onClick={() => analyzeTo(currentIndex, startBook.chapters[0])}
                className="min-h-12 w-full max-w-xs rounded-lg border border-border bg-paper-raised px-3 py-2 text-sm font-medium text-ink"
              >
                Start at “{startBook.title}” ({startBook.chapters.filter((i) => i <= currentIndex).length})
              </button>
            )}
            {!isMetaOnly && !needsSetup && upToHere.length > 5 && (
              <p className="max-w-xs text-[13px] text-ink-soft">
                {upToHere.length > 400 ? 'That is more than Gemini’s free tier does in a day (500 requests). ' : ''}
                Each chapter takes 10 to 40 seconds. You can stop at any time and keep what’s done.
              </p>
            )}
          </div>
        )}

        {/* Setup prompt */}
        {/* Progress indicator */}
        {analyzeError && !busy && (
          <div role="alert" className="mb-3 flex items-center gap-2 rounded-xl border border-danger/40 bg-danger/10 py-1 pl-3 text-[13px] text-danger">
            <p className="min-w-0 flex-1 py-1">{analyzeError}</p>
            {/Gemini/.test(analyzeError) && geminiLimit() && <button onClick={() => setShowMore(true)} className="min-h-11 flex-shrink-0 px-2 font-semibold underline">Options</button>}
            <button onClick={() => setAnalyzeError(null)} aria-label="Dismiss" className="h-11 w-11 flex-shrink-0">✕</button>
          </div>
        )}
        {incomingUrl && (analyzing || rebuilding) && (
          <p className="mb-3 text-[13px] text-ink-soft">Your new book will open when this finishes.</p>
        )}
        {(analyzing || rebuilding) && rebuildProgress && (
          <div role="status" className="mb-3 rounded-xl border border-border bg-paper-raised pl-4 pr-1 pt-1">
            <div className="flex items-center gap-3">
              <span className="h-3.5 w-3.5 flex-shrink-0 animate-spin rounded-full border-2 border-rust border-t-transparent" />
              <div className="min-w-0 flex-1 py-1.5">
                <p className="truncate text-sm font-medium text-ink">{rebuildProgress.chapterTitle ? normalizeTitle(rebuildProgress.chapterTitle) : 'Reading…'}</p>
                <p className="text-xs text-ink-soft">
                  {waiting ? 'The AI is busy. Trying again in a moment…' : rebuildProgress.total > 1 ? `Reading chapter ${rebuildProgress.current} of ${rebuildProgress.total}. Keep the app open.` : 'Reading this chapter. Keep the app open.'}
                </p>
              </div>
              <button
                onClick={() => { if (rebuilding) rebuildCancelRef.current = true; else analyzeCancelRef.current = true; setStopping(true); }}
                disabled={stopping}
                className="min-h-11 flex-shrink-0 px-3 text-[13px] text-ink-soft disabled:opacity-60"
              >
                {stopping ? 'Stopping…' : 'Stop'}
              </button>
            </div>
            <div className="-ml-4 -mr-1 mt-1 h-1 overflow-hidden rounded-b-xl bg-paper-dark">
              <div className="h-full bg-rust transition-all duration-300" style={{ width: `${((rebuildProgress.current - 0.5) / rebuildProgress.total) * 100}%` }} />
            </div>
          </div>
        )}

        {/* Tab content */}
        {result && !showMap && (
          <div>
            {tab === 'characters' && (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                  {displayed.map((character) => (
                    <NewCharacterCard
                      key={character.name}
                      character={character}
                      snapshots={readSnapshots}
                      chapterTitles={book.chapters.map((ch) => ch.title)}
                      currentResult={result}
                      onResultEdit={applyResultEdit}
                      currentChapterIndex={currentChapterIndex}
                      onChapterJump={handleChapterChange}
                    />
                  ))}
                </div>
              </>
            )}

            {tab === 'locations' && result?.locations && (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {displayedLocations.map((location) => (
                  <NewLocationCard
                    key={location.name}
                    location={location}
                    characters={characters}
                    snapshots={readSnapshots}
                    chapterTitles={book.chapters.map((ch) => ch.title)}
                    currentResult={result}
                    onResultEdit={applyResultEdit}
                    currentChapterIndex={currentChapterIndex}
                  />
                ))}
              </div>
            )}

            {tab === 'arcs' && result?.arcs && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {result.arcs.map((arc) => (
                  <ArcCard
                    key={arc.name}
                    arc={arc}
                    snapshots={readSnapshots}
                    chapterTitles={book.chapters.map((ch) => ch.title)}
                    currentResult={result}
                    onResultEdit={applyResultEdit}
                    currentChapterIndex={currentChapterIndex}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <input
        ref={epubInputRef} type="file" accept={bookTypes} className="hidden" aria-label="Add the book’s file"
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void addText(file); }}
      />

      {showMap && (
        <CharacterMap
          characters={result.characters}
          snapshots={readSnapshots}
          lastChapter={currentChapterIndex}
          chapterIndex={currentIndex}
          chapterTitles={book.chapters.map((ch) => ch.title)}
          onChapterChange={handleChapterChange}
          currentResult={result}
          onResultEdit={applyResultEdit}
          onSearch={() => setShowSearch(true)}
          onRecap={setRecapChapter}
          next={next && { title: book.chapters[next.target].title, count: next.toAnalyze, needsText: next.needsText }}
          onNext={addNext}
          onShare={finished ? () => setSubmitBook({ title: book.title, author: book.author }) : undefined}
          bookTitle={book.title}
          checks={doubtful.length}
          onCheck={() => setShowDoubts('questions')}
          followed={stored?.followed}
          onFollow={(names) => {
            if (!storedRef.current) return;
            storedRef.current = { ...storedRef.current, followed: names.length ? names : undefined };
            persistState(book.title, book.author, storedRef.current);
            setContainerRev((r) => r + 1); // stored state lives in a ref, so ask for a redraw
          }}
          busy={busy}
        />
      )}

      {/* PullUpSheet — bottom chapter navigation */}
      {!showMap && <PullUpSheet
        chapters={book.chapters}
        currentIndex={currentIndex}
        snapshots={readSnapshots}
        onChapterSelect={(i) => handleChapterChange(i)}
        visibleChapterOrders={visibleChapterOrders}
      />}

      {/* BottomNav — 4-tab bar */}
      <BottomNav activeTab={tab} onChange={setTab} />

      {/* ChatPanel, SearchFAB, SearchSheet, search entity modals — unchanged */}
      {showChat && result && stored && stored.lastAnalyzedIndex >= 0 && (
        <ChatPanel
          bookTitle={book.title}
          bookAuthor={book.author}
          lastAnalyzedIndex={currentChapterIndex}
          currentChapterTitle={book.chapters[currentChapterIndex]?.title ?? `Chapter ${currentChapterIndex + 1}`}
          totalChapters={visibleChapterOrders?.size ?? book.chapters.length}
          result={readSnapshots[readSnapshots.length - 1]?.result ?? result}
          snapshots={readSnapshots}
          chapterTitles={book.chapters.map((ch) => ch.title)}
          onClose={() => setShowChat(false)}
        />
      )}
      {result && stored && hasStoredState && !showSearch && !searchEntity && !showMap && (
        <SearchFAB onClick={() => setShowSearch(true)} />
      )}
      {result && stored && (
        <SearchSheet
          isOpen={showSearch}
          onClose={() => setShowSearch(false)}
          onEntitySelect={handleSearchEntitySelect}
          characters={derived.aggregated.characters}
          locations={derived.aggregated.locations}
          arcs={derived.aggregated.arcs}
        />
      )}
      {searchEntity?.type === 'character' && (() => {
        let char = result?.characters.find((c) => c.name === searchEntity.name);
        if (!char) {
          char = derived.aggregated.characters.find((e) => e.character.name === searchEntity.name)?.character;
        }
        if (!char) return null;
        const inCurrent = !!result?.characters.find((c) => c.name === searchEntity.name);
        return (
          <CharacterModal
            character={char}
            snapshots={readSnapshots}
            chapterTitles={book?.chapters.map((ch) => ch.title) ?? []}
            currentResult={inCurrent ? result ?? undefined : undefined}
            onResultEdit={inCurrent ? applyResultEdit : undefined}
            currentChapterIndex={currentChapterIndex}
            onClose={() => setSearchEntity(null)}
            onEntityClick={(type, name) => {
              setSearchEntity({ type, name });
            }}
          />
        );
      })()}
      {searchEntity?.type === 'location' && (() => {
        const inCurrent = result?.locations?.some((l) => l.name === searchEntity.name) ?? false;
        return (
          <LocationModal
            locationName={searchEntity.name}
            snapshots={readSnapshots}
            chapterTitles={book?.chapters.map((ch) => ch.title) ?? []}
            currentResult={inCurrent ? result ?? undefined : undefined}
            onResultEdit={inCurrent ? applyResultEdit : undefined}
            currentChapterIndex={currentChapterIndex}
            onClose={() => setSearchEntity(null)}
            onEntityClick={(type, name) => {
              setSearchEntity({ type, name });
            }}
          />
        );
      })()}
      {searchEntity?.type === 'arc' && (() => {
        const inCurrent = result?.arcs?.some((a) => a.name === searchEntity.name) ?? false;
        return (
          <NarrativeArcModal
            arcName={searchEntity.name}
            snapshots={readSnapshots}
            chapterTitles={book?.chapters.map((ch) => ch.title) ?? []}
            currentResult={inCurrent ? result ?? undefined : undefined}
            onResultEdit={inCurrent ? applyResultEdit : undefined}
            currentChapterIndex={currentChapterIndex}
            onClose={() => setSearchEntity(null)}
            onEntityClick={(type, name) => {
              setSearchEntity({ type, name });
            }}
          />
        );
      })()}
    </main>
    </FaceColors.Provider>
  );
}
