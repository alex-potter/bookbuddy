'use client';

import { useState } from 'react';
import type { AnalysisResult, Character, Snapshot } from '@/types';
import type { SnapshotTransform } from '@/lib/propagate-edit';
import CharacterModal from '@/components/CharacterModal';
import LocationModal from '@/components/LocationModal';
import Face from '@/components/ui/Face';
import StatusBadge from '@/components/ui/StatusBadge';

interface Props {
  character: Character;
  snapshots?: Snapshot[];
  chapterTitles?: string[];
  currentResult?: AnalysisResult;
  onResultEdit?: (result: AnalysisResult, propagate?: SnapshotTransform) => void;
  currentChapterIndex?: number;
  onChapterJump?: (index: number) => void;
}

export default function CharacterCard({ character, snapshots, chapterTitles, currentResult, onResultEdit, currentChapterIndex, onChapterJump }: Props) {
  const [modalOpen, setModalOpen] = useState(false);
  const [navEntity, setNavEntity] = useState<{ type: 'character' | 'location'; name: string } | null>(null);

  const handleEntityClick = (type: 'character' | 'location' | 'arc', name: string) => {
    if (type === 'character' || type === 'location') {
      setModalOpen(false);
      setNavEntity({ type, name });
    }
  };

  return (
    <>
      {modalOpen && <CharacterModal character={character} snapshots={snapshots} chapterTitles={chapterTitles} currentResult={currentResult} onResultEdit={onResultEdit} currentChapterIndex={currentChapterIndex} onClose={() => setModalOpen(false)} onEntityClick={handleEntityClick} onChapterJump={onChapterJump} />}
      {navEntity?.type === 'character' && (() => {
        const navChar = currentResult?.characters.find((c) => c.name === navEntity.name);
        return navChar ? (
          <CharacterModal character={navChar} snapshots={snapshots} chapterTitles={chapterTitles} currentResult={currentResult} onResultEdit={onResultEdit} currentChapterIndex={currentChapterIndex} onClose={() => setNavEntity(null)} onEntityClick={handleEntityClick} onChapterJump={onChapterJump} />
        ) : null;
      })()}
      {navEntity?.type === 'location' && (
        <LocationModal locationName={navEntity.name} snapshots={snapshots ?? []} chapterTitles={chapterTitles} currentResult={currentResult} onResultEdit={onResultEdit} currentChapterIndex={currentChapterIndex} onClose={() => setNavEntity(null)} onEntityClick={handleEntityClick} />
      )}
      <button
        onClick={() => setModalOpen(true)}
        className="flex w-full items-center gap-3 rounded-xl border border-border bg-paper-raised p-3 text-left transition-colors hover:border-ink-dim"
      >
        <Face name={character.name} size={44} dead={character.status === 'dead'} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-[15px] font-semibold leading-snug text-ink">{character.name}</span>
            {/* Most people are alive, so only the exceptions are worth a label. */}
            {character.status !== 'alive' && <StatusBadge status={character.status} />}
          </span>
          <span className="block truncate text-[13px] leading-snug text-ink-soft">
            {character.currentLocation && character.currentLocation !== 'Unknown' ? character.currentLocation : 'Whereabouts unknown'}
          </span>
          {character.description && <span className="mt-0.5 line-clamp-1 text-[13px] leading-snug text-ink-dim">{character.description}</span>}
        </span>
      </button>
    </>
  );
}
