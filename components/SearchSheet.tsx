'use client';

import { plainLetters } from '@/lib/names';
import { useBackToClose } from '@/lib/use-back-to-close';
import { useEffect, useRef, useState } from 'react';
import type { Character, NarrativeArc } from '@/types';
import type { AggregatedCharacter, AggregatedLocation, AggregatedArc } from '@/lib/aggregate-entities';

type EntityType = 'character' | 'location' | 'arc';

interface SearchResult {
  type: EntityType;
  name: string;
  aliases: string[];
  description: string;
  status?: Character['status'];
  importance?: Character['importance'];
  currentLocation?: string;
  parentLocation?: string;
  arc?: string;
  arcStatus?: NarrativeArc['status'];
  characterCount?: number;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onEntitySelect: (type: EntityType, name: string) => void;
  characters: AggregatedCharacter[];
  locations: AggregatedLocation[];
  arcs: AggregatedArc[];
}

const TYPE_BADGE: Record<EntityType, { label: string; className: string }> = {
  character: { label: 'Character', className: 'bg-danger/15 text-danger' },
  location:  { label: 'Location',  className: 'bg-teal/15 text-teal' },
  arc:       { label: 'Arc',       className: 'bg-teal/15 text-teal' },
};

const STATUS_BADGE_STYLES: Record<string, string> = {
  alive:     'bg-ok/10 text-ok border-ok/20',
  dead:      'bg-danger/10 text-danger border-danger/20',
  unknown:   'bg-paper-dark text-ink-soft border-border ',
  uncertain: 'bg-amber/10 text-amber border-amber/20',
};

const ARC_STATUS_STYLES: Record<string, string> = {
  active:   'bg-rust/15 text-rust border-rust/25',
  resolved: 'bg-ok/15 text-ok border-ok/25',
  dormant:  'bg-ink-dim text-ink-soft border-border ',
};

function buildSearchItems(
  characters: AggregatedCharacter[],
  locations: AggregatedLocation[],
  arcs: AggregatedArc[],
): SearchResult[] {
  const results: SearchResult[] = [];
  for (const c of characters) {
    results.push({
      type: 'character',
      name: c.character.name,
      aliases: c.character.aliases ?? [],
      description: c.character.description,
      status: c.character.status,
      importance: c.character.importance,
      currentLocation: c.character.currentLocation,
    });
  }
  for (const l of locations) {
    results.push({
      type: 'location',
      name: l.location.name,
      aliases: l.location.aliases ?? [],
      description: l.location.description,
      parentLocation: l.location.parentLocation,
      arc: l.location.arc,
    });
  }
  for (const a of arcs) {
    results.push({
      type: 'arc',
      name: a.arc.name,
      aliases: [],
      description: a.arc.summary,
      arcStatus: a.arc.status,
      characterCount: a.arc.characters.length,
    });
  }
  return results;
}

function matchesQuery(item: SearchResult, query: string): boolean {
  if (!query) return true;
  const q = plainLetters(query);
  return [item.name, ...item.aliases].some((n) => plainLetters(n).includes(q));
}

export default function SearchSheet({ isOpen, onClose, onEntitySelect, characters, locations, arcs }: Props) {
  useBackToClose(onClose, isOpen);
  const [query, setQuery] = useState('');
  const sheetRef = useRef<HTMLDivElement>(null);

  // Reset state when sheet opens + body scroll lock
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      document.body.style.overflow = 'hidden';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [isOpen]);

  // Swipe-to-dismiss tracking
  const touchStartY = useRef(0);
  const touchCurrentY = useRef(0);
  const isDragging = useRef(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartY.current = touchCurrentY.current = e.touches[0].clientY;
    isDragging.current = true;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isDragging.current) return;
    touchCurrentY.current = e.touches[0].clientY;
    const delta = touchCurrentY.current - touchStartY.current;
    if (delta > 0 && sheetRef.current) {
      sheetRef.current.style.transform = `translateY(${delta}px)`;
    }
  };

  const handleTouchEnd = () => {
    if (!isDragging.current) return;
    isDragging.current = false;
    const delta = touchCurrentY.current - touchStartY.current;
    if (sheetRef.current) {
      sheetRef.current.style.transform = '';
    }
    if (delta > 100) {
      onClose();
    }
  };

  if (!isOpen) return null;

  const allItems = buildSearchItems(characters, locations, arcs);
  // Before anything is typed, the most important people, who are usually who the reader wants.
  const filtered = query ? allItems.filter((item) => matchesQuery(item, query)) : allItems.filter((item) => item.type === 'character').slice(0, 12);

  // Sort: characters first, then locations, then arcs; alpha within each group
  const typeOrder: Record<EntityType, number> = { character: 0, location: 1, arc: 2 };
  if (query) filtered.sort((a, b) => typeOrder[a.type] - typeOrder[b.type] || a.name.localeCompare(b.name));

  const handleResultTap = (item: SearchResult) => {
    onEntitySelect(item.type, item.name);
  };

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Sheet */}
      <div
        ref={sheetRef}
        className="fixed inset-x-0 bottom-0 z-50 flex flex-col bg-paper-raised rounded-t-2xl shadow-2xl transition-transform duration-300"
        style={{ maxHeight: '80dvh' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Only the handle drags the sheet, or scrolling the results back up would close it. */}
        <div onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd} className="flex touch-none justify-center pb-3 pt-3">
          <div className="h-1 w-10 rounded-full bg-border" />
        </div>

            {/* Search input */}
            <div className="px-4 pb-3">
              <input
                type="search"
                placeholder="Search people, places and storylines"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="w-full text-base min-h-11 px-3 rounded-lg border bg-paper outline-none transition-colors border-border text-ink placeholder-ink-dim focus:border-rust"
              />
            </div>

            {/* Results list */}
            <div className="flex-1 overflow-y-auto px-3 pb-4">
              {allItems.length === 0 && (
                <p className="text-sm text-ink-dim text-center py-8">Nobody to search for yet</p>
              )}
              {allItems.length > 0 && query && filtered.length === 0 && (
                <p className="text-sm text-ink-dim text-center py-8">No matches found</p>
              )}
              {filtered.map((item) => (
                <button
                  key={`${item.type}-${item.name}`}
                  onClick={() => handleResultTap(item)}
                  className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-paper active:bg-paper-dark transition-colors"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-ink">{item.name}</span>
                    <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${TYPE_BADGE[item.type].className}`}>
                      {TYPE_BADGE[item.type].label}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-xs text-ink-soft">{[item.currentLocation !== 'Unknown' && item.currentLocation, item.description].filter(Boolean).join(' · ')}</p>
                </button>
              ))}
            </div>
      </div>
    </>
  );
}
