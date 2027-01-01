'use client';

import { useMemo } from 'react';
import Face from '@/components/ui/Face';
import StatusBadge from '@/components/ui/StatusBadge';
import { chapterFocus } from '@/lib/chapter-focus';
import { normalizeTitle } from '@/lib/normalize-title';
import { placeLabel } from '@/lib/place-tree';
import type { Snapshot } from '@/types';
import { row, Rows, Section, type OnOpen } from './lists';

interface Props {
  /** Only chapters the reader has reached. */
  snapshots: Snapshot[];
  chapterIndex: number;
  chapterTitles: string[];
  onOpen: OnOpen;
  onAllChapters: () => void;
  /** The reader is in the middle of this chapter. */
  isPartway?: boolean;
}

/** What just happened: the chapter in short, where, who did what, and what it meant for the story. */
export default function ChapterTab({ snapshots, chapterIndex, chapterTitles, onOpen, onAllChapters, isPartway }: Props) {
  const focus = useMemo(() => chapterFocus(snapshots, chapterIndex), [snapshots, chapterIndex]);
  if (!focus) return <p className="p-8 text-center text-ink-soft">When you have read a chapter, what happened in it is here.</p>;
  const { summary, people, places, arcs } = focus;
  const isRefused = snapshots.find((s) => s.index === focus.index)?.refused;
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-2 px-1 text-lg font-semibold leading-snug text-ink">{normalizeTitle(chapterTitles[focus.index] ?? '')}</h1>
      {isPartway && <p className="mb-3 px-1 text-[15px] leading-relaxed text-ink-soft">{summary.length ? 'You are partway through. This is what you remember so far.' : 'You are partway through. What happened appears here when you finish the chapter.'}</p>}
      {isRefused && <p className="mb-7 px-1 text-[15px] leading-relaxed text-ink-soft">Google’s safety filter wouldn’t read this chapter, so nothing is known about it. Everyone is shown where they were before. You can try again under Chapters: tap the chapter, then “Analyze again”.</p>}
      {summary.map((s) => <p key={s} className="mb-3 px-1 text-[15px] leading-relaxed text-ink">{s}</p>)}
      {places.here.length > 0 && (
        <ul aria-label="Places in this chapter" className="mb-7 mt-4 flex flex-wrap gap-2">
          {places.here.map(({ place }) => (
            <li key={place.name} className="max-w-full"><button onClick={() => onOpen('location', place.name)} className="min-h-11 max-w-full truncate rounded-full border border-border px-4 text-[13px] text-ink">{placeLabel(place.name)}</button></li>
          ))}
        </ul>
      )}
      {people.here.length > 0 && (
        <Section title={isPartway ? 'Who you have met' : 'Who did what'}>
          <Rows items={people.here} few={10}>
            {({ character: c, path, events, isNew, died }) => (
              <li key={c.name}>
                <button onClick={() => onOpen('character', c.name)} className={`${row} !items-start`}>
                  <Face name={c.name} size={40} dead={c.status === 'dead'} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-snug text-ink">
                      {c.name}
                      {died ? <span className="ml-2 text-xs font-medium text-danger">Dies</span> : isNew && <span className="ml-2 text-xs font-medium text-rust">New</span>}
                    </span>
                    {path.length > 0 && <span className="block text-[13px] leading-snug text-ink-soft">{path.map((p) => placeLabel(p)).join(' → ')}</span>}
                    {events && <span className="mt-0.5 block text-sm leading-relaxed text-ink">{events}</span>}
                  </span>
                </button>
              </li>
            )}
          </Rows>
        </Section>
      )}
      {!isPartway && arcs.here.length > 0 && (
        <Section title="Storylines that moved on">
          <Rows items={arcs.here}>
            {({ arc: a }) => (
              <li key={a.name}>
                <button onClick={() => onOpen('arc', a.name)} className="min-h-[56px] w-full px-1 py-3 text-left">
                  <span className="flex items-start justify-between gap-3">
                    <span className="text-[15px] font-semibold leading-snug text-ink">{a.name}</span>
                    {a.status !== 'active' && <StatusBadge status={a.status} />}
                  </span>
                  {a.summary && <span className="mt-0.5 block text-sm leading-relaxed text-ink">{a.summary}</span>}
                </button>
              </li>
            )}
          </Rows>
        </Section>
      )}
      <button onClick={onAllChapters} className="min-h-12 w-full rounded-xl border border-border text-sm text-ink-soft">The story so far, chapter by chapter</button>
    </div>
  );
}
