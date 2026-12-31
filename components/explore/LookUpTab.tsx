'use client';

import { useMemo, useState } from 'react';
import Face, { FaceRow } from '@/components/ui/Face';
import { chapterFocus, surroundings, type ArcNow, type Elsewhere, type PlaceNow } from '@/lib/chapter-focus';
import { otherNames, plainLetters, shareParts } from '@/lib/names';
import { shortTitle } from '@/lib/normalize-title';
import { isRealPlace, nameInside, placesAround } from '@/lib/place-tree';
import type { Character, Snapshot } from '@/types';
import { row, Rows, Section, type OnOpen } from './lists';

/** "Bobbie" for Roberta Draper. "Captain Martens" says no more than Martens. */
const nickname = (c: Character) => otherNames(c.name, c.aliases).find((n) => !shareParts(n, c.name));

const KINDS = { people: 'People', places: 'Places', arcs: 'Storylines' } as const;
type Shown = keyof typeof KINDS;

interface Props {
  /** Only chapters the reader has reached. */
  snapshots: Snapshot[];
  chapterIndex: number;
  chapterTitles: string[];
  onOpen: OnOpen;
  /** Opened to search, from the map. */
  searching?: boolean;
}

/** Who or what was that? Everyone, every place and every storyline so far, the latest first. */
export default function LookUpTab({ snapshots, chapterIndex, chapterTitles, onOpen, searching }: Props) {
  const focus = useMemo(() => chapterFocus(snapshots, chapterIndex), [snapshots, chapterIndex]);
  const [shown, setShown] = useState<Shown>('people');
  const [query, setQuery] = useState('');
  if (!focus) return <p className="p-8 text-center text-ink-soft">When you have read a chapter, everyone in it is listed here.</p>;

  const locations = snapshots.find((s) => s.index === focus.index)?.result.locations ?? [];
  const lastIn = (index: number) => (index < 0 ? '' : index === focus.index ? 'in this chapter' : `last in “${shortTitle(chapterTitles[index] ?? '')}”`);
  const q = plainLetters(query);
  const matches = (...names: Array<string | undefined>) => !q || names.some((n) => !!n && plainLetters(n).includes(q));

  const people: Elsewhere[] = [...focus.people.here.map(({ character }) => ({ character, last: focus.index })), ...focus.people.elsewhere].filter(({ character: c }) => matches(c.name, ...(c.aliases ?? [])));
  const places: PlaceNow[] = [...focus.places.here, ...focus.places.occupied, ...focus.places.empty].filter(({ place: p }) => matches(p.name, ...(p.aliases ?? [])));
  const arcs: ArcNow[] = [...focus.arcs.here, ...focus.arcs.active, ...focus.arcs.resolved].filter(({ arc: a }) => matches(a.name));

  const person = ({ character: c, last }: Elsewhere) => (
    <li key={c.name}>
      <button onClick={() => onOpen('character', c.name)} className={row}>
        <Face name={c.name} size={40} dead={c.status === 'dead'} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] text-ink">{c.name}{nickname(c) && <span className="text-ink-soft"> · {nickname(c)}</span>}</span>
          <span className="block truncate text-[13px] text-ink-soft">{[c.status === 'dead' ? 'dead' : isRealPlace(c.currentLocation) ? c.currentLocation : '', lastIn(last)].filter(Boolean).join(' · ')}</span>
        </span>
      </button>
    </li>
  );
  const place = ({ place: p, people: here, last }: PlaceNow) => (
    <li key={p.name}>
      <button onClick={() => onOpen('location', p.name)} className={row}>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] leading-snug text-ink">{nameInside(p.name, placesAround(p, locations).map((o) => o.name))}</span>
          <span className="block truncate text-[13px] text-ink-soft">{[surroundings(p, locations) ? `in ${surroundings(p, locations)}` : p.kind, lastIn(last)].filter(Boolean).join(' · ')}</span>
        </span>
        <FaceRow names={here.map((c) => c.name)} max={4} />
      </button>
    </li>
  );
  const arc = ({ arc: a, last }: ArcNow) => (
    <li key={a.name}>
      <button onClick={() => onOpen('arc', a.name)} className="min-h-[56px] w-full px-1 py-3 text-left">
        <span className="block text-[15px] leading-snug text-ink">{a.name}</span>
        {a.summary && <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink-soft">{a.summary}</span>}
        <span className="mt-1.5 flex items-center justify-between gap-3"><FaceRow names={a.characters} />{last >= 0 && <span className="min-w-0 truncate text-xs text-ink-soft">{lastIn(last)}</span>}</span>
      </button>
    </li>
  );
  const isOver = (a: ArcNow) => a.arc.status === 'resolved';

  return (
    <div className="mx-auto max-w-2xl">
      <input
        type="search" autoFocus={searching} value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search people, places and storylines" placeholder="Search people, places, storylines"
        className="mb-3 h-12 w-full rounded-xl border border-border bg-paper-raised px-4 text-base text-ink placeholder:text-ink-dim"
      />
      {q ? (
        <div key={q}>
          {people.length > 0 && <Section title="People"><Rows items={people}>{person}</Rows></Section>}
          {places.length > 0 && <Section title="Places"><Rows items={places}>{place}</Rows></Section>}
          {arcs.length > 0 && <Section title="Storylines"><Rows items={arcs}>{arc}</Rows></Section>}
          {!people.length && !places.length && !arcs.length && <p className="p-8 text-center text-sm text-ink-soft">Nothing by that name, as far as you have read.</p>}
        </div>
      ) : (
        <>
          <div role="tablist" className="mb-3 flex rounded-xl border border-border p-1">
            {(Object.keys(KINDS) as Shown[]).map((k) => (
              <button key={k} role="tab" aria-selected={shown === k} onClick={() => setShown(k)} className={`min-h-11 flex-1 rounded-lg text-sm ${shown === k ? 'bg-paper-dark font-semibold text-ink' : 'text-ink-soft'}`}>
                {KINDS[k]} <span className="text-xs font-normal text-ink-soft">{{ people, places, arcs }[k].length}</span>
              </button>
            ))}
          </div>
          {shown === 'people' && <Rows items={people} few={20}>{person}</Rows>}
          {shown === 'places' && <Rows items={places} few={20}>{place}</Rows>}
          {shown === 'arcs' && (
            <>
              {arcs.some((a) => !isOver(a)) && <Section title="Still open"><Rows items={arcs.filter((a) => !isOver(a))}>{arc}</Rows></Section>}
              {arcs.some(isOver) && <Section title="Finished"><Rows items={arcs.filter(isOver)} few={5}>{arc}</Rows></Section>}
            </>
          )}
        </>
      )}
    </div>
  );
}
