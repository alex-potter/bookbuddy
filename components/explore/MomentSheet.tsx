'use client';

import { useState } from 'react';
import { FaceRow } from '@/components/ui/Face';
import type { Moment } from '@/lib/partway';
import { useBackToClose } from '@/lib/use-back-to-close';

interface Props {
  /** The chapter's name. */
  title: string;
  moments: Moment[];
  /** The first one to ask about. Those before it were remembered last time. */
  from: number;
  onFinish: () => void;
  /** The last moment remembered, or -1 for none. */
  onStop: (moment: number) => void;
  onClose: () => void;
}

const list = (names: string[]) => (names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} others` : names.join(' and ').replace(/ and (?=.* and )/g, ', '));

/** Finds where in a chapter someone is: its moments one by one, until they don't remember one. Nothing after that is shown. */
export default function MomentSheet({ title, moments, from, onFinish, onStop, onClose }: Props) {
  useBackToClose(onClose);
  const [at, setAt] = useState(from);
  const { place, people, what } = moments[at];
  const yes = () => (at === moments.length - 1 ? onFinish() : setAt(at + 1));
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 sm:items-center">
      <div role="dialog" aria-modal="true" aria-labelledby="moment-title" className="flex max-h-[88dvh] w-full max-w-md flex-col rounded-t-2xl border border-border bg-paper-raised p-5 sm:rounded-2xl" style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 pt-1">
            <h2 id="moment-title" className="text-lg font-semibold leading-snug text-ink">Do you remember this?</h2>
            <p className="truncate text-[13px] text-ink-soft">{title}</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="-mr-2 h-11 w-11 flex-shrink-0 text-ink-soft">✕</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto py-3">
          {moments.slice(0, at).map((m, i) => <p key={i} className="truncate py-0.5 text-[13px] text-ink-soft">✓ {m.what ?? m.place}</p>)}
          <div aria-live="polite" className="mt-2 rounded-2xl border border-border bg-paper p-4">
            <p className="text-[17px] leading-snug text-ink">
              {what ?? (at === 0 ? <>The chapter begins with {list(people)} at <strong className="font-semibold">{place}</strong>.</>
                : <>{list(people)} {people.length > 1 ? 'get' : 'gets'} to <strong className="font-semibold">{place}</strong>.</>)}
            </p>
            {what && place && <p className="mt-1 text-[13px] text-ink-soft">{place}</p>}
            {people.length > 0 && <div className="mt-3"><FaceRow names={people} /></div>}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => onStop(at - 1)} className="min-h-14 rounded-xl border border-border px-3 text-[15px] text-ink">No, not yet</button>
          <button onClick={yes} className="min-h-14 rounded-xl bg-rust px-3 text-[15px] font-semibold text-white">Yes</button>
        </div>
        <button onClick={onFinish} className="mt-2 min-h-11 w-full text-sm text-ink-soft">I finished the chapter</button>
      </div>
    </div>
  );
}
