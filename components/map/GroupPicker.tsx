'use client';

import { plainLetters } from '@/lib/names';
import { useBackToClose } from '@/lib/use-back-to-close';
import { useState } from 'react';
import type { Character, NarrativeArc } from '@/types';
import Face from '@/components/ui/Face';

interface Props {
  cast: Character[];
  arcs: NarrativeArc[];
  chosen: string[];
  /** An empty list means everyone. */
  onDone: (names: string[]) => void;
  onClose: () => void;
}

/** Choose who the map follows. */
export default function GroupPicker({ cast, arcs, chosen, onDone, onClose }: Props) {
  useBackToClose(onClose);
  const [picked, setPicked] = useState(() => new Set(chosen));
  const [query, setQuery] = useState('');

  const named = (name: string) => {
    const key = name.toLowerCase().trim();
    return cast.find((c) => c.name.toLowerCase() === key) ?? cast.find((c) => c.aliases?.some((a) => a.toLowerCase() === key));
  };
  const groups = arcs
    .map((a) => ({ name: a.name, members: [...new Set(a.characters.flatMap((n) => named(n)?.name ?? []))] }))
    .filter((g) => g.members.length > 1);
  const q = plainLetters(query);
  const shown = q ? cast.filter((c) => [c.name, ...(c.aliases ?? [])].some((n) => plainLetters(n).includes(q))) : cast;

  const toggle = (names: string[]) => setPicked((old) => {
    const next = new Set(old);
    const all = names.every((n) => next.has(n));
    for (const n of names) if (all) next.delete(n); else next.add(n);
    return next;
  });

  return (
    <div className="fixed inset-0 z-50 flex items-end bg-black/50" onClick={onClose}>
      <div role="dialog" aria-label="Choose who to follow" onClick={(e) => e.stopPropagation()} className="flex max-h-[85dvh] w-full flex-col rounded-t-2xl border-t border-border bg-paper-raised" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="flex items-center justify-between pl-4 pr-1 pt-1">
          <h2 className="text-base font-semibold text-ink">Who do you want to follow?</h2>
          <button onClick={onClose} aria-label="Close" className="flex h-11 w-11 items-center justify-center text-ink-soft">✕</button>
        </div>
        <div className="px-4 pb-2">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search characters" className="w-full rounded-lg border border-border bg-paper px-3 text-base text-ink placeholder-ink-dim" />
        </div>
        {groups.length > 0 && !q && (
          <div className="flex flex-shrink-0 gap-2 overflow-x-auto px-4 pb-2" style={{ scrollbarWidth: 'none' }}>
            {groups.map((g) => {
              const on = g.members.every((n) => picked.has(n));
              return (
                <button key={g.name} onClick={() => toggle(g.members)} aria-pressed={on} className={`max-w-[15rem] flex-shrink-0 truncate rounded-full border px-3.5 text-[13px] ${on ? 'border-rust bg-rust/10 text-ink' : 'border-border text-ink-soft'}`}>
                  {g.name} ({g.members.length})
                </button>
              );
            })}
          </div>
        )}
        <ul className="min-h-0 flex-1 overflow-y-auto px-2">
          {shown.map((c) => (
            <li key={c.name}>
              <button onClick={() => toggle([c.name])} role="checkbox" aria-checked={picked.has(c.name)} className="flex w-full items-center gap-3 rounded-lg px-2 py-1 text-left">
                <Face name={c.name} size={34} dead={c.status === 'dead'} />
                <span className="min-w-0 flex-1 truncate text-sm text-ink">{c.name}</span>
                <span className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border text-xs ${picked.has(c.name) ? 'border-rust bg-rust text-white' : 'border-border'}`}>{picked.has(c.name) && '✓'}</span>
              </button>
            </li>
          ))}
          {shown.length === 0 && <li className="py-6 text-center text-sm text-ink-soft">Nobody by that name yet</li>}
        </ul>
        <div className="flex gap-2 border-t border-border p-3">
          <button onClick={() => onDone([])} className="flex-1 rounded-lg border border-border text-sm text-ink-soft">Show everyone</button>
          <button onClick={() => onDone(cast.map((c) => c.name).filter((n) => picked.has(n)))} disabled={picked.size === 0} className="flex-1 rounded-lg bg-rust text-sm font-semibold text-white disabled:opacity-40">
            {picked.size ? `Follow ${picked.size}` : 'Follow'}
          </button>
        </div>
      </div>
    </div>
  );
}
