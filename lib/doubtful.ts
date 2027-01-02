/**
 * Finds people and places the analysis may have mixed up, to ask the reader about. Code can't
 * know the answer, but a mix-up usually leaves a trace: someone turns up in a place the chapter
 * never mentions, or two people share a nickname. Only looks at the chapters it is given.
 */

import type { Character, LocationInfo, Snapshot } from '@/types';
import { nameParts, remembered } from './names';
import { findPlace, isRealPlace, placeKey, placesAround } from './place-tree';

export type Doubtful =
  /** These people went to `at` in a chapter that never names it or anything around it. */
  | { kind: 'place'; id: string; chapter: number; people: string[]; at: string; before: string }
  /** Two people answer to one nickname. */
  | { kind: 'nickname'; id: string; chapter: number; nickname: string; people: [string, string] }
  /** Two people listed apart until this chapter, with nothing in common in their names, are now one. */
  | { kind: 'joined'; id: string; chapter: number; person: string; other: string }
  /** Dead in an earlier chapter, and alive again. */
  | { kind: 'alive'; id: string; chapter: number; person: string };

const lower = remembered((s) => s.toLowerCase().trim());
const bare = remembered((s) => lower(s).replace(/^the /, ''));

/** Every word of a text, with 's taken off, for looking up names. */
function wordsIn(text: string): Set<string> {
  return new Set((text.toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? []).flatMap((w) => [w, w.replace(/'s$/, ''), ...w.split('-')]));
}

export function findDoubtful(snapshots: Snapshot[], textOf: (chapter: number) => string | undefined): Doubtful[] {
  const sorted = [...snapshots].sort((a, b) => a.index - b.index);
  const found = new Map<string, Doubtful>();
  const add = (d: Doubtful) => { if (!found.has(d.id)) found.set(d.id, d); };
  const died = new Set<string>();

  sorted.forEach((s, i) => {
    const places = s.result.locations ?? [];
    const before = sorted[i - 1]?.result;
    const here = new Set((s.events ?? []).flatMap((e) => e.characters.map(lower)));
    const isHere = (c: Character) => [c.name, ...(c.aliases ?? [])].some((n) => here.has(lower(n)));

    const byName = (r: typeof before) => { const m = new Map<string, Character>(); for (const c of r?.characters ?? []) if (!m.has(lower(c.name))) m.set(lower(c.name), c); return m; };
    const [earlier, now] = [byName(before), byName(s.result)];
    const text = before && textOf(s.index);
    if (before && text) {
      let known: Set<string> | undefined;
      const words = { has: (w: string) => (known ??= wordsIn(text)).has(w) };
      const around = (l: LocationInfo, all: LocationInfo[]) => [l, ...placesAround(l, all)];
      const isNamed = (l: LocationInfo) => [l.name, ...(l.aliases ?? [])].some((n) => { const parts = nameParts(n); return parts.length ? parts.some((w) => words.has(w)) : text.toLowerCase().includes(placeKey(n)); });
      for (const c of s.result.characters) {
        const was = earlier.get(lower(c.name));
        if (!was || was === c || !isRealPlace(c.currentLocation) || !isRealPlace(was.currentLocation) || placeKey(c.currentLocation) === placeKey(was.currentLocation)) continue;
        const at = findPlace(places, c.currentLocation), from = findPlace(places, was.currentLocation);
        // A place that is new in this chapter was found in its text.
        if (!at || !from || at === from || !findPlace(before.locations ?? [], c.currentLocation)) continue;
        const [there, then] = [around(at, places), around(from, places)];
        if (there.some((p) => then.includes(p))) continue;
        // A room that nobody has placed yet could be anywhere, also right here.
        if (['room', 'site', undefined].includes(then[then.length - 1].size) && !nameParts(then[then.length - 1].name).length) continue;
        if (there.some(isNamed) && isHere(c)) continue;
        const id = `place:${s.index}:${placeKey(at.name)}`;
        const same = found.get(id);
        if (same?.kind === 'place') same.people.push(c.name);
        else add({ kind: 'place', id, chapter: s.index, people: [c.name], at: at.name, before: from.name });
      }
    }

    const owners = new Map<string, Character>();
    for (const c of s.result.characters) {
      for (const n of new Set([c.name, ...(c.aliases ?? [])].map(bare))) {
        const other = owners.get(n);
        if (other && other !== c) add({ kind: 'nickname', id: `nickname:${n}`, chapter: s.index, nickname: [c.name, ...(c.aliases ?? [])]
          .find((x) => bare(x) === n)!, people: [other.name, c.name] });
        else owners.set(n, c);
      }
      const own = nameParts(c.name);
      for (const a of c.aliases ?? []) {
        const other = earlier.get(lower(a));
        const known = earlier.get(lower(c.name));
        // Not listed before means it was renamed to this, as when "Gildor" turns into "Galdor".
        if (other && other !== known && own.length && nameParts(a).length && !nameParts(a).some((w) => own.includes(w)) && !now.has(lower(a))) {
          add({ kind: 'joined', id: `joined:${lower(c.name)}:${lower(a)}`, chapter: s.index, person: c.name, other: other.name });
        }
      }
      if (c.status === 'dead') died.add(lower(c.name));
      else if (c.status === 'alive' && died.has(lower(c.name))) add({ kind: 'alive', id: `alive:${lower(c.name)}`, chapter: s.index, person: c.name });
    }
  });
  return [...found.values()];
}
