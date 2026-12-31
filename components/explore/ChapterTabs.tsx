'use client';

import { useMemo, useState, type ReactNode } from 'react';
import Face, { FaceRow } from '@/components/ui/Face';
import StatusBadge from '@/components/ui/StatusBadge';
import { chapterFocus, surroundings, type ArcNow, type PlaceNow } from '@/lib/chapter-focus';
import { nameInside, placesAround } from '@/lib/place-tree';
import { normalizeTitle, shortTitle } from '@/lib/normalize-title';
import type { Snapshot } from '@/types';

type Kind = 'character' | 'location' | 'arc';

interface Props {
  tab: 'characters' | 'locations' | 'arcs';
  /** Only chapters the reader has reached. */
  snapshots: Snapshot[];
  chapterIndex: number;
  chapterTitles: string[];
  onOpen: (kind: Kind, name: string) => void;
}

/** Rows shown before "Show more". */
const FEW = 8;

function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="mb-7">
      <h2 className="px-1 text-base font-semibold leading-snug text-ink">{title}</h2>
      {note && <p className="px-1 text-[13px] text-ink-soft">{note}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** A long list, folded. */
function Rows<T>({ items, few = FEW, children }: { items: T[]; few?: number; children: (item: T) => ReactNode }) {
  const [all, setAll] = useState(false);
  const shown = all || items.length <= few + 2 ? items : items.slice(0, few);
  return (
    <>
      <ul className="divide-y divide-border">{shown.map(children)}</ul>
      {shown.length < items.length && <button onClick={() => setAll(true)} className="mt-1 min-h-12 w-full rounded-xl border border-border text-sm text-ink-soft">Show {items.length - shown.length} more</button>}
    </>
  );
}

const row = 'flex min-h-[56px] w-full items-center gap-3 px-1 py-2.5 text-left';

/** People, places and storylines, for someone who just read a chapter: what it was about comes first. */
export default function ChapterTabs({ tab, snapshots, chapterIndex, chapterTitles, onOpen }: Props) {
  const focus = useMemo(() => chapterFocus(snapshots, chapterIndex), [snapshots, chapterIndex]);
  if (!focus) return null;
  const locations = snapshots.find((s) => s.index === focus.index)?.result.locations ?? [];
  const title = normalizeTitle(chapterTitles[focus.index] ?? '');
  const lastIn = (index: number) => (index < 0 ? '' : `last in “${shortTitle(chapterTitles[index] ?? '')}”`);
  // Keyed by chapter, so another chapter starts folded again.
  const id = `${tab}-${focus.index}`;

  if (tab === 'characters') {
    const { here, elsewhere } = focus.people;
    return (
      <div key={id}>
        <Section title={title} note={here.length ? undefined : 'Nobody was recognized in this chapter.'}>
          <Rows items={here} few={10}>
            {({ character: c, path, events, isNew, died }) => (
              <li key={c.name}>
                <button onClick={() => onOpen('character', c.name)} className={`${row} items-start`}>
                  <Face name={c.name} size={40} dead={c.status === 'dead'} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-snug text-ink">
                      {c.name}
                      {died ? <span className="ml-2 text-xs font-medium text-danger">Dies</span> : isNew && <span className="ml-2 text-xs font-medium text-rust">New</span>}
                    </span>
                    {path.length > 0 && <span className="line-clamp-2 text-[13px] leading-snug text-ink-soft">{path.join(' → ')}</span>}
                    {events && <span className="mt-0.5 line-clamp-3 text-sm leading-snug text-ink">{events}</span>}
                  </span>
                </button>
              </li>
            )}
          </Rows>
        </Section>
        {elsewhere.length > 0 && (
          <Section title="Not in this chapter" note="Whoever you met last comes first.">
            <Rows items={elsewhere}>
              {({ character: c, last }) => (
                <li key={c.name}>
                  <button onClick={() => onOpen('character', c.name)} className={row}>
                    <Face name={c.name} size={36} dead={c.status === 'dead'} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] text-ink">{c.name}</span>
                      <span className="block truncate text-[13px] text-ink-soft">{[c.status === 'dead' ? 'dead' : c.currentLocation && !/^unknown/i.test(c.currentLocation) ? c.currentLocation : '', lastIn(last)].filter(Boolean).join(' · ')}</span>
                    </span>
                  </button>
                </li>
              )}
            </Rows>
          </Section>
        )}
      </div>
    );
  }

  if (tab === 'locations') {
    const { here, occupied, empty } = focus.places;
    const place = ({ place: p, people, last }: PlaceNow, isHere: boolean) => (
      <li key={p.name}>
        <button onClick={() => onOpen('location', p.name)} className={row}>
          <span className="min-w-0 flex-1">
            <span className={`block text-[15px] leading-snug text-ink ${isHere ? 'font-semibold' : ''}`}>{nameInside(p.name, placesAround(p, locations).map((o) => o.name))}</span>
            <span className="block truncate text-[13px] text-ink-soft">{[surroundings(p, locations) ? `in ${surroundings(p, locations)}` : p.kind, isHere ? '' : lastIn(last)].filter(Boolean).join(' · ')}</span>
          </span>
          <FaceRow names={people.map((c) => c.name)} max={4} />
        </button>
      </li>
    );
    return (
      <div key={id}>
        <Section title={title} note={here.length > 1 ? 'In the order the chapter goes there.' : here.length ? undefined : 'No places were recognized in this chapter.'}>
          <Rows items={here} few={12}>{(p) => place(p, true)}</Rows>
        </Section>
        {occupied.length > 0 && <Section title="Where the others are" note="As far as you have read."><Rows items={occupied}>{(p) => place(p, false)}</Rows></Section>}
        {empty.length > 0 && <Section title="Other places"><Rows items={empty} few={5}>{(p) => place(p, false)}</Rows></Section>}
      </div>
    );
  }

  const arc = ({ arc: a, last }: ArcNow, isHere: boolean) => (
    <li key={a.name}>
      <button onClick={() => onOpen('arc', a.name)} className="w-full px-1 py-3 text-left">
        <span className="flex items-start justify-between gap-3">
          <span className={`text-[15px] leading-snug text-ink ${isHere ? 'font-semibold' : ''}`}>{a.name}</span>
          {isHere && a.status !== 'active' && <StatusBadge status={a.status} />}
        </span>
        {a.summary && <span className={`mt-0.5 block text-sm leading-snug ${isHere ? 'text-ink' : 'line-clamp-2 text-ink-soft'}`}>{a.summary}</span>}
        <span className="mt-1.5 flex items-center justify-between gap-3">
          <FaceRow names={a.characters} />
          {!isHere && last >= 0 && <span className="min-w-0 truncate text-xs text-ink-soft">{lastIn(last)}</span>}
        </span>
      </button>
    </li>
  );
  const { here, active, resolved } = focus.arcs;
  return (
    <div key={id}>
      <Section title={title} note={here.length ? undefined : 'No storyline moved on in this chapter.'}><Rows items={here}>{(a) => arc(a, true)}</Rows></Section>
      {active.length > 0 && <Section title="Still open"><Rows items={active}>{(a) => arc(a, false)}</Rows></Section>}
      {resolved.length > 0 && <Section title="Finished"><Rows items={resolved} few={3}>{(a) => arc(a, false)}</Rows></Section>}
    </div>
  );
}
