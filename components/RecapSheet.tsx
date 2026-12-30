'use client';

import { useBackToClose } from '@/lib/use-back-to-close';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Snapshot } from '@/types';
import { normalizeTitle } from '@/lib/normalize-title';
import { chapterRecap } from '@/lib/recap';
import Face from '@/components/ui/Face';

interface Props {
  /** Only chapters the reader has reached. */
  snapshots: Snapshot[];
  chapterTitles: string[];
  chapterIndex: number;
  onClose: () => void;
  onPerson: (name: string) => void;
  onAllChapters?: () => void;
}

/** Longer casts start folded, so the summary and main people come first. */
const SHOWN = 8;

export default function RecapSheet({ snapshots, chapterTitles, chapterIndex, onClose, onPerson, onAllChapters }: Props) {
  useBackToClose(onClose);
  const chapters = useMemo(() => snapshots.map((s) => s.index).sort((a, b) => a - b), [snapshots]);
  const [at, setAt] = useState(() => Math.max(0, chapters.findLastIndex((i) => i <= chapterIndex)));
  const [all, setAll] = useState(false);
  const index = chapters[at];
  const recap = useMemo(() => chapterRecap(snapshots, index), [snapshots, index]);
  const body = useRef<HTMLDivElement>(null);
  const go = (to: number) => { setAt(to); setAll(false); body.current?.scrollTo(0, 0); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!recap) return null;
  const people = all ? recap.people : recap.people.slice(0, SHOWN);
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60" onClick={onClose}>
      <div role="dialog" aria-label="Recap" className="mx-auto flex max-h-[88dvh] w-full max-w-xl flex-col rounded-t-2xl border-t border-border bg-paper-raised" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-1 border-b border-border px-1 py-1.5">
          <button onClick={() => go(at - 1)} disabled={at === 0} aria-label="Previous chapter" className="h-11 w-11 flex-shrink-0 text-xl text-ink-soft disabled:opacity-30">‹</button>
          <h2 className="min-w-0 flex-1 text-center text-[15px] font-semibold leading-snug text-ink">{normalizeTitle(chapterTitles[index] ?? '')}</h2>
          <button onClick={() => go(at + 1)} disabled={at >= chapters.length - 1} aria-label="Next chapter" className="h-11 w-11 flex-shrink-0 text-xl text-ink-soft disabled:opacity-30">›</button>
          <button onClick={onClose} aria-label="Close" className="h-11 w-11 flex-shrink-0 text-ink-soft">✕</button>
        </div>
        <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4" style={{ paddingBottom: 'calc(1rem + env(safe-area-inset-bottom))' }}>
          {recap.summary.map((s) => <p key={s} className="mb-3 text-[15px] leading-relaxed text-ink">{s}</p>)}
          {recap.people.length > 0 && <h3 className="mb-1 mt-5 text-sm font-semibold text-ink">Who did what</h3>}
          <ul className="divide-y divide-border">
            {people.map(({ character: c, path, events, isNew, died }) => (
              <li key={c.name}>
                <button onClick={() => onPerson(c.name)} className="flex w-full gap-3 py-3 text-left">
                  <Face name={c.name} size={36} dead={c.status === 'dead'} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-snug text-ink">
                      {c.name}
                      {died ? <span className="ml-2 text-xs font-medium text-danger">Dies</span> : isNew && <span className="ml-2 text-xs font-medium text-ink-soft">New</span>}
                    </span>
                    {path.length > 0 && <span className="block text-[13px] leading-snug text-ink-soft">{path.join(' → ')}</span>}
                    {events && <span className="mt-1 block text-sm leading-relaxed text-ink">{events}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {recap.people.length > people.length && (
            <button onClick={() => setAll(true)} className="min-h-11 w-full text-sm font-medium text-rust">Show {recap.people.length - people.length} more</button>
          )}
          {onAllChapters && <button onClick={onAllChapters} className="mt-2 min-h-11 w-full text-sm text-ink-soft">See every chapter so far</button>}
        </div>
      </div>
    </div>
  );
}
