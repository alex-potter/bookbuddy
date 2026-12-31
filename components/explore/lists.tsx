'use client';

import { useState, type ReactNode } from 'react';

export type Kind = 'character' | 'location' | 'arc';
export type OnOpen = (kind: Kind, name: string) => void;

export const row = 'flex min-h-[56px] w-full items-center gap-3 px-1 py-2.5 text-left';

export function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="mb-7">
      <h2 className="px-1 text-base font-semibold leading-snug text-ink">{title}</h2>
      {note && <p className="px-1 text-[13px] text-ink-soft">{note}</p>}
      <div className="mt-1.5">{children}</div>
    </section>
  );
}

/** A long list, folded. */
export function Rows<T>({ items, few = 8, children }: { items: T[]; few?: number; children: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  const shown = all || items.length <= few + 2 ? items : items.slice(0, few);
  return (
    <>
      <ul className="divide-y divide-border">{shown.map(children)}</ul>
      {shown.length < items.length && <button onClick={() => setAll(true)} className="mt-1 min-h-12 w-full rounded-xl border border-border text-sm text-ink-soft">Show {items.length - shown.length} more</button>}
    </>
  );
}
