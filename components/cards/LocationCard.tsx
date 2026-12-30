'use client';

import { useState } from 'react';
import type { AnalysisResult, Character, LocationInfo, Snapshot } from '@/types';
import type { SnapshotTransform } from '@/lib/propagate-edit';
import LocationModal from '@/components/LocationModal';
import { FaceRow } from '@/components/ui/Face';

interface Props {
  location: LocationInfo;
  characters: Character[];
  snapshots?: Snapshot[];
  chapterTitles?: string[];
  currentResult?: AnalysisResult;
  onResultEdit?: (result: AnalysisResult, propagate?: SnapshotTransform) => void;
  currentChapterIndex?: number;
}

export default function LocationCard({ location, characters, snapshots, chapterTitles, currentResult, onResultEdit, currentChapterIndex }: Props) {
  const [modalOpen, setModalOpen] = useState(false);

  const residentsHere = characters.filter((c) => c.currentLocation === location.name);

  return (
    <>
      {modalOpen && (
        <LocationModal
          locationName={location.name}
          snapshots={snapshots ?? []}
          chapterTitles={chapterTitles}
          currentResult={currentResult}
          onResultEdit={onResultEdit}
          currentChapterIndex={currentChapterIndex}
          onClose={() => setModalOpen(false)}
        />
      )}
      <button
        onClick={() => setModalOpen(true)}
        className="flex w-full items-center gap-3 rounded-xl border border-border bg-paper-raised p-3 text-left transition-colors hover:border-ink-dim"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold leading-snug text-ink">{location.name}</span>
          {(location.kind || location.parentLocation) && (
            <span className="block truncate text-[13px] leading-snug text-ink-soft">
              {[location.kind, location.parentLocation && `in ${location.parentLocation}`].filter(Boolean).join(' · ')}
            </span>
          )}
          {location.description && <span className="mt-0.5 line-clamp-1 text-[13px] leading-snug text-ink-dim">{location.description}</span>}
        </span>
        <FaceRow names={residentsHere.map((c) => c.name)} max={3} />
      </button>
    </>
  );
}
