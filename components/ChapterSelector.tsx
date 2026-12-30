'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { EbookChapter, BookContainer } from '@/types';
import { normalizeTitle, shortTitle } from '@/lib/normalize-title';
import { getDisplayLabel, displayChapterNumber, findBookForChapter } from '@/lib/series';

interface Props {
  chapters: EbookChapter[];
  currentIndex: number;
  onChange: (index: number) => void;
  onAnalyze: () => void;
  onCancelAnalyze: () => void;
  onRebuild: () => void;
  onCancelRebuild: () => void;
  analyzing: boolean;
  rebuilding: boolean;
  rebuildProgress: { current: number; total: number; chapterTitle?: string; chapterIndex?: number } | null;
  lastAnalyzedIndex: number | null;
  snapshotIndices?: Set<number>;
  visibleChapterOrders?: Set<number> | null;
  chapterRange?: { start: number; end: number } | null;
  onSetRange?: (range: { start: number; end: number } | null) => void;
  onProcessBook?: () => void;
  onDeleteSnapshot?: (chapterIndex: number) => void;
  readingBookmark?: number;
  onSetBookmark?: (chapterIndex: number | null) => void;
  metaOnly?: boolean;
  needsSetup?: boolean;
  onCompleteSetup?: (range: { start: number; end: number }) => void;
  container?: BookContainer;
}

const BYTES_PER_LOCATION = 128;

function locationToChapterIndex(location: number, chapters: EbookChapter[]): number {
  const targetOffset = location * BYTES_PER_LOCATION;
  let cumulative = 0;
  for (let i = 0; i < chapters.length; i++) {
    cumulative += chapters[i].text.length;
    if (cumulative >= targetOffset) return i;
  }
  return chapters.length - 1;
}

function chapterIndexToLocation(index: number, chapters: EbookChapter[]): number {
  let cumulative = 0;
  for (let i = 0; i <= index; i++) cumulative += chapters[i].text.length;
  return Math.round(cumulative / BYTES_PER_LOCATION);
}

interface ChapterItemProps {
  ch: EbookChapter;
  globalIndex: number;
  currentIndex: number;
  lastAnalyzedIndex: number | null;
  snapshotIndices?: Set<number>;
  isExcluded: boolean;
  rebuilding: boolean;
  rebuildProgress: { current: number; total: number; chapterTitle?: string; chapterIndex?: number } | null;
  mode: 'chapter' | 'location';
  chapters: EbookChapter[];
  onChange: (index: number) => void;
  setLocationInput: (v: string) => void;
  onDeleteSnapshot?: (index: number) => void;
  isRangeStart?: boolean;
  isRangeEnd?: boolean;
  onSetRangeStart?: (index: number) => void;
  onSetRangeEnd?: (index: number) => void;
  readingBookmark?: number;
  onSetBookmark?: (chapterIndex: number | null) => void;
}

function ChapterItem({
  ch, globalIndex, currentIndex, lastAnalyzedIndex, snapshotIndices,
  isExcluded, rebuilding, rebuildProgress, mode, chapters, onChange, setLocationInput, onDeleteSnapshot,
  isRangeStart, isRangeEnd, onSetRangeStart, onSetRangeEnd,
  readingBookmark, onSetBookmark,
}: ChapterItemProps) {
  const isRebuildingThis = rebuilding && rebuildProgress && globalIndex === (rebuildProgress.chapterIndex ?? rebuildProgress.current - 1);
  const hasSnapshot = snapshotIndices?.has(globalIndex) ?? false;
  const isLastAnalyzed = lastAnalyzedIndex !== null && globalIndex === lastAnalyzedIndex;
  const isAnalyzed = lastAnalyzedIndex !== null && globalIndex < lastAnalyzedIndex;
  const isCurrent = globalIndex === currentIndex;
  // Chapters up to the furthest point the user has reached (read or analyzed) are navigable
  const frontier = Math.max(currentIndex, lastAnalyzedIndex ?? -1);

  const isBeyondBookmark = readingBookmark != null && globalIndex > readingBookmark;

  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isBookmark = globalIndex === readingBookmark;
  const analyzed = hasSnapshot || isAnalyzed || isLastAnalyzed;
  const act = (fn: () => void) => () => { fn(); setMenuOpen(false); };
  const note = [
    isRebuildingThis && 'Analyzing…',
    isBookmark && 'Bookmark',
    isRangeStart && 'Range starts',
    isRangeEnd && 'Range ends',
    mode === 'location' && `~${chapterIndexToLocation(globalIndex, chapters).toLocaleString()}`,
  ].filter(Boolean).join(' · ');
  const action = 'min-h-11 rounded-lg border border-border bg-paper-raised px-3 text-[13px] text-ink';

  return (
    <li className={`rounded-lg ${isCurrent ? 'bg-paper-dark' : ''}`}>
      <div className="flex items-center">
        <button
          onClick={() => {
            onChange(globalIndex);
            if (mode === 'location') setLocationInput(String(chapterIndexToLocation(globalIndex, chapters)));
          }}
          disabled={globalIndex > frontier || isExcluded}
          className={`flex min-h-11 min-w-0 flex-1 items-center gap-2.5 px-2.5 py-1.5 text-left ${isBeyondBookmark ? 'opacity-60' : ''}`}
        >
          <span
            className={`h-2 w-2 flex-shrink-0 rounded-full ${isRebuildingThis ? 'animate-pulse bg-teal' : analyzed ? 'bg-ok' : 'border border-ink-dim'}`}
            role="img" aria-label={analyzed ? 'Analyzed' : 'Not analyzed'}
          />
          <span className="min-w-0">
            <span className={`block truncate text-sm ${isCurrent ? 'font-semibold text-ink' : globalIndex <= frontier ? 'text-ink' : 'text-ink-soft'}`}>{normalizeTitle(ch.title)}</span>
            {note && <span className="block truncate text-xs text-ink-soft">{note}</span>}
          </span>
        </button>
        <button
          onClick={() => { setMenuOpen(!menuOpen); setConfirmDelete(false); }}
          aria-label={`Options for ${normalizeTitle(ch.title)}`} aria-expanded={menuOpen}
          className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-ink-soft"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><circle cx="2.5" cy="8" r="1.5" /><circle cx="8" cy="8" r="1.5" /><circle cx="13.5" cy="8" r="1.5" /></svg>
        </button>
      </div>
      {menuOpen && (
        <div className="grid grid-cols-2 gap-2 px-2.5 pb-2.5">
          {onSetBookmark && <button className={action} onClick={act(() => onSetBookmark(isBookmark ? null : globalIndex))}>{isBookmark ? 'Clear bookmark' : 'Bookmark here'}</button>}
          {onSetRangeStart && <button className={action} onClick={act(() => onSetRangeStart(globalIndex))}>Start range here</button>}
          {onSetRangeEnd && <button className={action} onClick={act(() => onSetRangeEnd(globalIndex))}>End range here</button>}
          {onDeleteSnapshot && hasSnapshot && (
            <button
              className={`min-h-11 rounded-lg border border-danger/50 px-3 text-[13px] ${confirmDelete ? 'col-span-2 bg-danger text-white' : 'text-danger'}`}
              onClick={() => { if (confirmDelete) act(() => onDeleteSnapshot(globalIndex))(); else setConfirmDelete(true); }}
            >
              {confirmDelete ? 'Tap again to delete this and all later analysis' : 'Delete analysis'}
            </button>
          )}
        </div>
      )}
    </li>
  );
}

interface RangePickerProps {
  chapters: EbookChapter[];
  visible?: Set<number> | null;
  start: number;
  end: number;
  onStart: (index: number) => void;
  onEnd: (index: number) => void;
}

/** Uses the phone's own picker, which handles long lists better than anything custom. */
function RangePicker({ chapters, visible, start, end, onStart, onEnd }: RangePickerProps) {
  const options = chapters.flatMap((ch, i) => visible && !visible.has(i) && i !== start && i !== end ? [] : [
    <option key={ch.id} value={i}>{normalizeTitle(ch.title)}</option>,
  ]);
  return (
    <div className="space-y-2">
      {([['From', start, onStart], ['To', end, onEnd]] as const).map(([label, value, onPick]) => (
        <label key={label} className="flex items-center gap-3 text-[13px] text-ink-soft">
          <span className="w-10 flex-shrink-0">{label}</span>
          <select value={value} onChange={(e) => onPick(Number(e.target.value))} className="h-11 min-w-0 flex-1 rounded-lg border border-border bg-paper-raised px-3 text-sm text-ink">
            {options}
          </select>
        </label>
      ))}
    </div>
  );
}

interface ComboboxProps {
  chapters: EbookChapter[];
  currentIndex: number;
  lastAnalyzedIndex: number | null;
  isOmnibus: boolean;
  bookGroups: Map<number, { bookTitle: string; items: Array<{ ch: EbookChapter; globalIndex: number; chapterNum: number }> }>;
  onChange: (index: number) => void;
  container?: BookContainer;
  visibleChapterOrders?: Set<number> | null;
}

function ChapterCombobox({ chapters, currentIndex, lastAnalyzedIndex, isOmnibus, bookGroups, onChange, container, visibleChapterOrders }: ComboboxProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const currentCh = chapters[currentIndex];
  const displayLabel = currentCh ? normalizeTitle(currentCh.title) : '—';
  const subLabel = (() => {
    if (!currentCh) return '';
    if (container) return getDisplayLabel(container, currentCh.order);
    if (currentCh.bookIndex === undefined) return `${currentIndex + 1} of ${visibleChapterOrders?.size ?? chapters.length} chapters`;
    let num = 0, bookTotal = 0;
    for (const c of chapters) {
      if (c.bookIndex === currentCh.bookIndex) { bookTotal++; if (c.order <= currentCh.order) num++; }
    }
    return `Ch. ${num} of ${bookTotal} · ${currentCh.bookTitle}`;
  })();

  // Flat list for filtering
  type FlatItem = { globalIndex: number; label: string; groupLabel?: string; chapterNum?: number };
  const flatItems: FlatItem[] = isOmnibus
    ? [...bookGroups.entries()].flatMap(([, { bookTitle, items }]) =>
        items.map(({ ch, globalIndex, chapterNum }) => ({
          globalIndex,
          chapterNum: container ? displayChapterNumber(container, ch.bookIndex ?? 0, ch.order) : chapterNum,
          label: normalizeTitle(ch.title),
          groupLabel: container ? (findBookForChapter(container, ch.order)?.title ?? bookTitle) : bookTitle,
        })),
      )
    : chapters.flatMap((ch, i) => {
        if (visibleChapterOrders && !visibleChapterOrders.has(i)) return [];
        return [{ globalIndex: i, label: normalizeTitle(ch.title), chapterNum: container ? displayChapterNumber(container, 0, ch.order) : undefined }];
      });

  const q = query.toLowerCase();
  const filtered = q
    ? flatItems.filter((it) =>
        it.label.toLowerCase().includes(q) ||
        it.groupLabel?.toLowerCase().includes(q) ||
        String(it.chapterNum ?? it.globalIndex + 1).startsWith(q),
      )
    : flatItems;

  function openDropdown() {
    setQuery('');
    setOpen(true);
    setTimeout(() => {
      // Scroll active item into view
      const active = listRef.current?.querySelector('[data-active="true"]');
      active?.scrollIntoView({ block: 'nearest' });
    }, 0);
  }

  function select(index: number) {
    onChange(index);
    setOpen(false);
    setQuery('');
  }

  function handleKey(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { setOpen(false); setQuery(''); }
    if (e.key === 'Enter' && filtered.length > 0) { select(filtered[0].globalIndex); }
  }

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    function handler(e: MouseEvent) {
      if (!containerRef.current?.contains(e.target as Node)) { setOpen(false); setQuery(''); }
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  // Group filtered items by book for omnibus display
  const groups: Array<{ label?: string; items: FlatItem[] }> = [];
  if (isOmnibus) {
    const seen = new Map<string, FlatItem[]>();
    for (const it of filtered) {
      const g = it.groupLabel ?? '';
      if (!seen.has(g)) { seen.set(g, []); groups.push({ label: g, items: seen.get(g)! }); }
      seen.get(g)!.push(it);
    }
  } else {
    groups.push({ items: filtered });
  }

  return (
    <div ref={containerRef} className="relative">
      {/* Trigger */}
      <button
        type="button"
        onClick={openDropdown}
        className="w-full flex items-center justify-between bg-paper border border-border rounded-lg px-3 py-2.5 text-left focus:outline-none focus:border-rust hover:border-ink-dim transition-colors"
      >
        <span className="text-sm text-ink truncate min-w-0">{displayLabel}</span>
        <span className="flex-shrink-0 ml-2 text-ink-dim text-xs">▾</span>
      </button>
      <p className="mt-1.5 text-xs text-ink-dim">{subLabel}</p>

      {/* Dropdown */}
      {open && (
        <div className="absolute z-50 top-full mt-1 left-0 right-0 bg-paper-raised border border-border rounded-lg shadow-xl flex flex-col max-h-[60vh] overflow-hidden">
          {/* Search input */}
          <div className="px-2 pt-2 pb-1.5 border-b border-border">
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKey}
              placeholder="Search chapters…"
              className="w-full bg-paper border border-border rounded-md px-3 h-11 text-base text-ink placeholder-ink-dim focus:outline-none focus:border-rust "
            />
          </div>
          {/* List */}
          <div ref={listRef} className="overflow-y-auto flex-1">
            {groups.length === 0 || (groups.length === 1 && groups[0].items.length === 0) ? (
              <p className="px-3 py-4 text-xs text-ink-dim text-center">No chapters match</p>
            ) : (
              groups.map((group, gi) => (
                <div key={gi}>
                  {group.label && (
                    <div className="px-2.5 pt-2 pb-0.5 text-[11px] font-semibold text-ink-dim">{group.label}</div>
                  )}
                  {group.items.map((it) => {
                    const isActive = it.globalIndex === currentIndex;
                    const analyzed = lastAnalyzedIndex !== null && it.globalIndex <= lastAnalyzedIndex;
                    return (
                      <button
                        key={it.globalIndex}
                        data-active={isActive}
                        onClick={() => select(it.globalIndex)}
                        className={`w-full min-h-11 text-left px-3 py-1.5 text-sm transition-colors ${
                          isActive
                            ? 'bg-rust/10 text-rust font-medium'
                            : analyzed
                            ? 'text-rust hover:bg-paper'
                            : 'text-ink hover:bg-paper'
                        }`}
                      >
                        <span className="text-ink-dim mr-1.5 tabular-nums">
                          {it.chapterNum !== undefined ? `${it.chapterNum}.` : `${it.globalIndex + 1}.`}
                        </span>
                        {it.label}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ChapterSelector({
  chapters, currentIndex, onChange, onAnalyze, onCancelAnalyze, onRebuild, onCancelRebuild,
  analyzing, rebuilding, rebuildProgress, lastAnalyzedIndex,
  snapshotIndices, visibleChapterOrders,
  chapterRange, onSetRange, onProcessBook, onDeleteSnapshot, readingBookmark, onSetBookmark, metaOnly,
  needsSetup, onCompleteSetup, container,
}: Props) {
  const [mode, setMode] = useState<'chapter' | 'location'>('chapter');
  const [locationInput, setLocationInput] = useState('');

  const isOmnibus = container
    ? container.books.filter(b => !b.excluded).length > 1
    : chapters.some((ch) => ch.bookIndex !== undefined);
  const totalLocations = chapterIndexToLocation(chapters.length - 1, chapters);
  const busy = analyzing || rebuilding || !!metaOnly;

  // Derive visible set directly from the container prop so filtering stays
  // accurate even if the parent's visibleChapterOrders is stale.
  const effectiveVisible = useMemo(() => {
    if (visibleChapterOrders) return visibleChapterOrders;
    if (!container) return null;
    const visible = new Set<number>();
    for (const b of container.books) {
      if (b.excluded) continue;
      for (let o = b.chapterStart; o <= b.chapterEnd; o++) {
        if (!b.excludedChapters.includes(o)) visible.add(o);
      }
    }
    return visible;
  }, [visibleChapterOrders, container]);

  // Build book groups (omnibus only), filtering by effectiveVisible
  const bookGroups = new Map<number, {
    bookTitle: string;
    items: Array<{ ch: EbookChapter; globalIndex: number; chapterNum: number }>;
  }>();
  if (isOmnibus) {
    const counters = new Map<number, number>();
    for (let i = 0; i < chapters.length; i++) {
      const ch = chapters[i];
      if (effectiveVisible && !effectiveVisible.has(i)) continue;
      const bIdx = ch.bookIndex ?? 0;
      if (!bookGroups.has(bIdx)) bookGroups.set(bIdx, { bookTitle: ch.bookTitle ?? '', items: [] });
      const num = (counters.get(bIdx) ?? 0) + 1;
      counters.set(bIdx, num);
      bookGroups.get(bIdx)!.items.push({ ch, globalIndex: i, chapterNum: num });
    }
  }

  // Auto-expand the book containing currentIndex
  const currentBookIdx = isOmnibus ? (chapters[currentIndex]?.bookIndex ?? 0) : undefined;
  const [expandedBooks, setExpandedBooks] = useState<Set<number>>(() =>
    currentBookIdx !== undefined ? new Set([currentBookIdx]) : new Set(),
  );
  useEffect(() => {
    if (currentBookIdx !== undefined) {
      setExpandedBooks((prev) => prev.has(currentBookIdx) ? prev : new Set([...prev, currentBookIdx]));
    }
  }, [currentBookIdx]);

  function toggleExpand(bookIdx: number) {
    setExpandedBooks((prev) => {
      const next = new Set(prev);
      if (next.has(bookIdx)) next.delete(bookIdx); else next.add(bookIdx);
      return next;
    });
  }

  function handleLocationChange(raw: string) {
    setLocationInput(raw);
    const loc = parseInt(raw, 10);
    if (!isNaN(loc) && loc > 0) onChange(locationToChapterIndex(loc, chapters));
  }

  function handleModeSwitch(next: 'chapter' | 'location') {
    setMode(next);
    if (next === 'location') setLocationInput(String(chapterIndexToLocation(currentIndex, chapters)));
  }

  function handleSetRangeStart(index: number) {
    const end = chapterRange?.end ?? (chapters.length - 1);
    onSetRange?.({ start: index, end: Math.max(index, end) });
  }

  function handleSetRangeEnd(index: number) {
    const start = chapterRange?.start ?? 0;
    onSetRange?.({ start: Math.min(start, index), end: index });
  }

  const rangeStart = chapterRange?.start;
  const rangeEnd = chapterRange?.end;
  const itemProps = {
    currentIndex, lastAnalyzedIndex, snapshotIndices, rebuilding, rebuildProgress, mode, chapters, onChange, setLocationInput,
    onDeleteSnapshot,
    onSetRangeStart: onSetRange ? handleSetRangeStart : undefined,
    onSetRangeEnd: onSetRange ? handleSetRangeEnd : undefined,
    readingBookmark,
    onSetBookmark,
  };

  if (needsSetup && onCompleteSetup) {
    const setupStart = chapterRange?.start ?? 0;
    const setupEnd = chapterRange?.end ?? (chapters.length - 1);
    return (
      <div className="flex flex-col h-full">
        <h2 className="text-sm font-semibold text-ink mb-1">Set up your book</h2>
        <p className="text-xs text-ink-dim mb-4">
          Choose which chapters to analyze. Front &amp; back matter have been auto-detected — adjust if needed.
        </p>

        <div className="mb-4">
          <RangePicker chapters={chapters} start={setupStart} end={setupEnd} onStart={handleSetRangeStart} onEnd={handleSetRangeEnd} />
        </div>

        {/* What will be read */}
        <ul className="mb-4">
          {chapters.map((ch, i) => {
            const inRange = i >= setupStart && i <= setupEnd;
            return (
              <li key={ch.id} className={`flex items-baseline gap-2 py-1.5 text-sm ${inRange ? 'text-ink' : 'text-ink-dim line-through'}`}>
                <span className="w-7 flex-shrink-0 text-right text-xs tabular-nums text-ink-dim">{i + 1}</span>
                <span className="truncate">{normalizeTitle(ch.title)}</span>
              </li>
            );
          })}
        </ul>

        {/* Confirm button */}
        <button
          onClick={() => onCompleteSetup({ start: setupStart, end: setupEnd })}
          className="sticky bottom-3 min-h-12 w-full rounded-lg bg-rust text-sm font-semibold text-white shadow-lg"
        >
          Confirm &amp; Continue
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      {/* Mode toggle */}
      <div className="flex rounded-lg overflow-hidden border border-border mb-4">
        {(['chapter', 'location'] as const).map((m) => (
          <button
            key={m}
            onClick={() => handleModeSwitch(m)}
            className={`flex-1 min-h-11 text-[13px] font-medium transition-colors ${
              mode === m ? 'bg-paper-dark text-ink' : 'bg-transparent text-ink-dim hover:text-ink'
            }`}
          >
            {m === 'chapter' ? 'By Chapter' : 'Kindle Location'}
          </button>
        ))}
      </div>

      {/* Currently at */}
      <div className="mb-4">
        <label className="block text-xs font-medium text-ink-dim mb-2">Currently at</label>
        {mode === 'chapter' ? (
          <ChapterCombobox
            chapters={chapters}
            currentIndex={currentIndex}
            lastAnalyzedIndex={lastAnalyzedIndex}
            isOmnibus={isOmnibus}
            bookGroups={bookGroups}
            onChange={onChange}
            container={container}
            visibleChapterOrders={effectiveVisible}
          />
        ) : (
          <>
            <input
              type="number" min={1} max={totalLocations} value={locationInput}
              onChange={(e) => handleLocationChange(e.target.value)}
              placeholder="e.g. 3421"
              className="w-full bg-paper border border-border rounded-lg px-3 py-2.5 text-ink text-sm focus:outline-none focus:border-rust"
            />
            <p className="mt-1.5 text-xs text-ink-dim">≈ {normalizeTitle(chapters[currentIndex]?.title ?? '')} · ~{totalLocations.toLocaleString()} total</p>
            <p className="mt-0.5 text-xs text-ink-dim">Approximate (±1 chapter)</p>
          </>
        )}
      </div>

      {/* Analyze */}
      {analyzing ? (
        <button onClick={onCancelAnalyze} className="w-full min-h-12 rounded-lg text-sm font-semibold border border-danger/50 text-danger hover:bg-danger/30 transition-colors">
          Cancel
          {rebuildProgress && <span className="ml-1.5 text-danger text-xs">({rebuildProgress.current}/{rebuildProgress.total})</span>}
        </button>
      ) : (
        <button
          onClick={onAnalyze} disabled={busy}
          title={metaOnly ? 'Add the book’s file to analyze' : undefined}
          className={`w-full min-h-12 rounded-lg text-sm font-semibold transition-colors ${
            busy ? 'bg-paper-dark text-ink-dim cursor-not-allowed' : 'bg-rust text-white hover:bg-rust/90'
          }`}
        >
          Analyze up to here
        </button>
      )}
      {metaOnly && (
        <p className="mt-1.5 text-xs text-center text-ink-dim">Add the book’s file to analyze</p>
      )}
      {!busy && !metaOnly && lastAnalyzedIndex !== null && lastAnalyzedIndex >= 0 && lastAnalyzedIndex < currentIndex && (
        <p className="mt-1.5 text-xs text-center text-ink-dim">From “{shortTitle(chapters[lastAnalyzedIndex + 1]?.title ?? '')}”, one chapter at a time</p>
      )}

      {/* Rebuild */}
      <div className="mt-2">
        {rebuilding ? (
          <button onClick={onCancelRebuild} className="w-full min-h-11 rounded-lg text-[13px] font-medium border border-danger/50 text-danger hover:bg-danger/30 transition-colors">
            Cancel rebuild
            {rebuildProgress && <span className="ml-1 text-danger">({rebuildProgress.current}/{rebuildProgress.total})</span>}
          </button>
        ) : (
          <button
            onClick={onRebuild} disabled={busy}
            title="Re-analyze from chapter 1, overwriting existing data"
            className={`w-full min-h-11 rounded-lg text-[13px] font-medium border transition-colors ${
              busy ? 'border-border/50 text-ink-dim cursor-not-allowed' : 'border-border text-ink-dim hover:text-ink hover:border-ink-dim'
            }`}
          >
            Rebuild from scratch
          </button>
        )}
        {!busy && <p className="mt-1 text-xs text-center text-ink-dim">Re-analyze ch.1–{currentIndex + 1} from scratch</p>}
      </div>

      {/* Analysis range */}
      {onSetRange && (
        <div className="mt-4 rounded-xl border border-border bg-paper-raised p-3 space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-[13px] font-semibold text-ink">Chapters to analyze</p>
            {chapterRange && (
              <button
                onClick={() => onSetRange(null)}
                className="-my-2 -mr-2 min-h-11 px-3 text-[13px] text-ink-soft"
              >
                Use all
              </button>
            )}
          </div>
          <RangePicker
            chapters={chapters} visible={effectiveVisible}
            start={rangeStart ?? 0} end={rangeEnd ?? chapters.length - 1}
            onStart={handleSetRangeStart} onEnd={handleSetRangeEnd}
          />
          {onProcessBook && chapterRange && (
            <button
              onClick={onProcessBook}
              disabled={busy}
              className={`w-full min-h-11 rounded-lg text-sm font-semibold transition-colors ${
                busy
                  ? 'bg-paper-dark text-ink-dim cursor-not-allowed'
                  : 'bg-rust/15 text-rust hover:bg-rust/25 border border-rust/30'
              }`}
            >
              Analyze this whole range
            </button>
          )}
        </div>
      )}

      {/* Chapter list */}
      <div className="mt-5">
        <p className="text-xs font-medium text-ink-dim mb-2">Chapters</p>

        {isOmnibus ? (
          // If both range boundaries fall within the same book group, promote its
          // chapters to a clean flat list and hide all other groups.
          (() => {
            const focusedGroup = (rangeStart !== undefined && rangeEnd !== undefined)
              ? [...bookGroups.entries()].find(([, { items }]) => {
                  const indices = items.map((it) => it.globalIndex);
                  return indices.includes(rangeStart) && indices.includes(rangeEnd);
                })
              : undefined;

            if (focusedGroup) {
              const [, { items }] = focusedGroup;
              const visibleItems = items.filter(({ globalIndex }) =>
                (rangeStart === undefined || globalIndex >= rangeStart) &&
                (rangeEnd === undefined || globalIndex <= rangeEnd),
              );
              return (
                <ul className="space-y-0.5">
                  {visibleItems.map(({ ch, globalIndex }) => (
                    <ChapterItem key={ch.id} ch={ch} globalIndex={globalIndex} isExcluded={false} isRangeStart={rangeStart === globalIndex} isRangeEnd={rangeEnd === globalIndex} {...itemProps} />
                  ))}
                </ul>
              );
            }

            return (
          <ul className="space-y-1.5">
            {[...bookGroups.entries()].map(([bookIdx, { bookTitle, items }]) => {
              const rangeFilteredItems = items.filter(({ globalIndex }) =>
                (rangeStart === undefined || globalIndex >= rangeStart) &&
                (rangeEnd === undefined || globalIndex <= rangeEnd),
              );
              if (rangeFilteredItems.length === 0) return null;
              const isExpanded = expandedBooks.has(bookIdx);
              const analyzedCount = rangeFilteredItems.filter(({ globalIndex }) =>
                lastAnalyzedIndex !== null && globalIndex <= lastAnalyzedIndex,
              ).length;
              const isCurrent = rangeFilteredItems.some(({ globalIndex }) => globalIndex === currentIndex);

              return (
                <li key={bookIdx}>
                  {/* Book header */}
                  <div className={`flex items-center rounded-lg border transition-colors ${
                    isCurrent
                      ? 'border-rust/20 bg-rust/5'
                      : 'border-border bg-paper/20 hover:bg-paper/40'
                  }`}>
                    <button
                      onClick={() => toggleExpand(bookIdx)}
                      className="flex-1 flex min-h-11 items-center gap-2 px-2.5 text-left min-w-0"
                    >
                      <span className={`flex-shrink-0 text-[11px] ${isExpanded ? 'text-ink-soft' : 'text-ink-dim'}`}>
                        {isExpanded ? '▾' : '▸'}
                      </span>
                      <span className={`text-sm font-semibold truncate ${isCurrent ? 'text-ink' : 'text-ink-soft'}`}>
                        {bookTitle}
                      </span>
                    </button>
                    <div className="flex items-center gap-1.5 pr-2 flex-shrink-0">
                      <span className="text-[11px] text-ink-dim">
                        {analyzedCount > 0 ? `${analyzedCount}/${items.length}` : `${items.length} ch.`}
                      </span>
                    </div>
                  </div>

                  {/* Chapters (expanded) */}
                  {isExpanded && (
                    <ul className="mt-0.5 space-y-0.5">
                      {rangeFilteredItems.map(({ ch, globalIndex }) => (
                        <ChapterItem key={ch.id} ch={ch} globalIndex={globalIndex} isExcluded={false} isRangeStart={rangeStart === globalIndex} isRangeEnd={rangeEnd === globalIndex} {...itemProps} />
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
            );
          })()
        ) : (
          /* Flat list for non-omnibus */
          <ul className="space-y-0.5">
            {chapters.map((ch, i) => {
              if (effectiveVisible && !effectiveVisible.has(i)) return null;
              if (rangeStart !== undefined && i < rangeStart) return null;
              if (rangeEnd !== undefined && i > rangeEnd) return null;
              return <ChapterItem key={ch.id} ch={ch} globalIndex={i} isExcluded={false} isRangeStart={rangeStart === i} isRangeEnd={rangeEnd === i} {...itemProps} />;
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
