'use client';

import { useState } from 'react';
import type { AnalysisResult, NarrativeArc, Snapshot } from '@/types';
import type { SnapshotTransform } from '@/lib/propagate-edit';
import NarrativeArcModal from '@/components/NarrativeArcModal';
import { FaceRow } from '@/components/ui/Face';
import StatusBadge from '@/components/ui/StatusBadge';

interface Props {
  arc: NarrativeArc;
  snapshots?: Snapshot[];
  chapterTitles?: string[];
  currentResult?: AnalysisResult;
  onResultEdit?: (result: AnalysisResult, propagate?: SnapshotTransform) => void;
  currentChapterIndex?: number;
}

export default function ArcCard({ arc, snapshots, chapterTitles, currentResult, onResultEdit, currentChapterIndex }: Props) {
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <>
      {modalOpen && (
        <NarrativeArcModal
          arcName={arc.name}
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
        className="flex w-full flex-col gap-1.5 rounded-xl border border-border bg-paper-raised p-3 text-left transition-colors hover:border-ink-dim"
      >
        <span className="flex w-full items-start justify-between gap-3">
          <span className="text-[15px] font-semibold leading-snug text-ink">{arc.name}</span>
          <StatusBadge status={arc.status} />
        </span>
        <span className="line-clamp-2 text-[13px] leading-snug text-ink-soft">{arc.summary}</span>
        <FaceRow names={arc.characters} />
      </button>
    </>
  );
}
