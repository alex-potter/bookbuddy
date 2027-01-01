'use client';

import { useState } from 'react';
import { useBackToClose } from '@/lib/use-back-to-close';
import type { BookDefinition } from '@/types';

interface Props {
  /** Every book of the series, in order. */
  books: BookDefinition[];
  /** The ones the reader has begun. Only those can be chosen. */
  begun: number[];
  /** Empty = all of them. */
  chosen: number[];
  onDone: (books: number[]) => void;
  onClose: () => void;
}

/** Choose which books of a series to look at: one, some or all. */
export default function BookPicker({ books, begun, chosen, onDone, onClose }: Props) {
  useBackToClose(onClose);
  const [picked, setPicked] = useState(() => new Set(chosen));
  const toggle = (i: number) => setPicked((old) => { const next = new Set(old); if (!next.delete(i)) next.add(i); return next; });
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Choose books" onClick={(e) => e.stopPropagation()} className="flex max-h-[85dvh] w-full max-w-2xl flex-col rounded-t-2xl border-t border-border bg-paper-raised" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="flex items-start justify-between pl-4 pr-1 pt-1">
          <div className="min-w-0 pt-2">
            <h2 className="text-base font-semibold text-ink">Which books do you want to see?</h2>
            <p className="text-[13px] text-ink-soft">Your bookmark stays where it is.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="h-11 w-11 flex-shrink-0 text-ink-soft">✕</button>
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {books.map((b) => {
            const open = begun.includes(b.index), on = open && picked.has(b.index);
            return (
              <li key={b.index}>
                <button onClick={() => toggle(b.index)} disabled={!open} role="checkbox" aria-checked={on} className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2 text-left disabled:opacity-50">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] leading-snug text-ink">{b.title}</span>
                    {!open && <span className="block text-[13px] text-ink-soft">Not read yet</span>}
                  </span>
                  {open && <span className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border text-xs ${on ? 'border-rust bg-rust text-white' : 'border-border'}`}>{on && '✓'}</span>}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="flex gap-2 border-t border-border p-3">
          <button onClick={() => onDone([])} className="min-h-12 flex-1 rounded-lg border border-border text-sm text-ink-soft">Show all books</button>
          <button onClick={() => onDone([...picked])} disabled={picked.size === 0} className="min-h-12 flex-1 rounded-lg bg-rust text-sm font-semibold text-white disabled:opacity-40">
            {picked.size > 1 ? `Show these ${picked.size}` : 'Show this one'}
          </button>
        </div>
      </div>
    </div>
  );
}
