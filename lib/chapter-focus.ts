/**
 * The people, places and storylines of a book, seen from one chapter: what it was about first, and then
 * the rest, by how long ago the reader last met them.
 */

import type { Character, LocationInfo, NarrativeArc, Snapshot } from '@/types';
import { findPlace, isRealPlace, placeKey, placesAround } from './place-tree';
import { chapterRecap, type PersonRecap } from './recap';

const RANK = { main: 0, secondary: 1, minor: 2 };
const key = (s: string) => s.toLowerCase().trim();
const byRank = (a: Character, b: Character) => (RANK[a.importance] ?? 2) - (RANK[b.importance] ?? 2);

export interface Elsewhere { character: Character; /** The last chapter they were in, or -1. */ last: number }
export interface PlaceNow { place: LocationInfo; people: Character[]; last: number }
export interface ArcNow { arc: NarrativeArc; last: number }

export interface ChapterFocus {
  /** The chapter these are about: the one asked for, or the last one analyzed before it. */
  index: number;
  /** One paragraph for each part, when a chapter was long enough to be read in parts. */
  summary: string[];
  people: { here: PersonRecap[]; elsewhere: Elsewhere[] };
  /** `here`: where the chapter went, in order. `occupied`: where everybody else is. `empty`: the rest. */
  places: { here: PlaceNow[]; occupied: PlaceNow[]; empty: PlaceNow[] };
  arcs: { here: ArcNow[]; active: ArcNow[]; resolved: ArcNow[] };
}

/** `snapshots`: only chapters the reader has reached. */
export function chapterFocus(snapshots: Snapshot[], wanted: number): ChapterFocus | null {
  const read = snapshots.filter((s) => s.index <= wanted).sort((a, b) => a.index - b.index);
  const now = read[read.length - 1];
  if (!now) return null;
  const { characters, locations = [], arcs = [] } = now.result;

  // When each name last came up. People and places may have had another name then.
  const lastPerson = new Map<string, number>(), lastPlace = new Map<string, number>(), lastArc = new Map<string, number>();
  for (const s of read) for (const e of s.events ?? []) {
    for (const n of e.characters) lastPerson.set(key(n), s.index);
    for (const c of e.characterSnapshots ?? []) for (const at of [...(c.stops ?? []), c.currentLocation]) if (isRealPlace(at)) lastPlace.set(placeKey(at), s.index);
    for (const a of e.arcSnapshots ?? []) lastArc.set(key(a.name), s.index);
  }
  const latest = (map: Map<string, number>, names: string[], by: (n: string) => string) => Math.max(-1, ...names.map((n) => map.get(by(n)) ?? -1));
  const personLast = (c: Character) => latest(lastPerson, [c.name, ...(c.aliases ?? [])], key);
  const placeLast = (p: LocationInfo) => latest(lastPlace, [p.name, ...(p.aliases ?? [])], placeKey);

  const recap = chapterRecap(read, now.index);
  const here = recap?.people ?? [];
  const isHere = new Set(here.map((p) => p.character.name));
  const elsewhere = characters.filter((c) => !isHere.has(c.name)).map((character) => ({ character, last: personLast(character) }))
    // The dead have no more news, however recent.
    .sort((a, b) => Number(a.character.status === 'dead') - Number(b.character.status === 'dead') || b.last - a.last || byRank(a.character, b.character));

  const visited = new Map<string, PlaceNow>();
  const paths = here.map((p) => p.path);
  for (let step = 0; step < Math.max(0, ...paths.map((p) => p.length)); step++) {
    for (const { character, path } of here) {
      const place = findPlace(locations, path[step]);
      if (!place) continue;
      const at = visited.get(place.name) ?? { place, people: [], last: now.index };
      if (!at.people.includes(character)) at.people.push(character);
      visited.set(place.name, at);
    }
  }
  const occupied = new Map<string, PlaceNow>();
  for (const { character } of elsewhere) {
    const place = findPlace(locations, character.currentLocation);
    if (!place || visited.has(place.name)) continue;
    const at = occupied.get(place.name) ?? { place, people: [], last: placeLast(place) };
    at.people.push(character);
    occupied.set(place.name, at);
  }
  const alive = (p: PlaceNow) => p.people.some((c) => c.status !== 'dead');
  const recent = (a: PlaceNow, b: PlaceNow) => b.last - a.last || a.place.name.localeCompare(b.place.name);
  const rest = locations.filter((p) => !visited.has(p.name) && !occupied.has(p.name)).map((place) => ({ place, people: [] as Character[], last: placeLast(place) }));

  const cast = new Set(here.flatMap((p) => [p.character.name, ...(p.character.aliases ?? [])]).map(key));
  const told = new Set((now.events ?? []).flatMap((e) => (e.arcSnapshots ?? []).map((a) => key(a.name))));
  const seen = arcs.map((arc) => ({ arc, last: latest(lastArc, [arc.name], key) })).sort((a, b) => b.last - a.last);
  // Without a record of what moved on, a storyline is in the chapter if two of its people are, or its only one.
  const inChapter = ({ arc }: ArcNow) => (told.size ? told.has(key(arc.name)) : arc.status === 'active' && arc.characters.filter((n) => cast.has(key(n))).length >= Math.min(2, arc.characters.length || 1));

  return {
    index: now.index,
    summary: recap?.summary ?? [],
    people: { here, elsewhere },
    places: { here: [...visited.values()], occupied: [...occupied.values()].filter(alive).sort(recent), empty: [...[...occupied.values()].filter((p) => !alive(p)), ...rest].sort(recent) },
    arcs: { here: seen.filter(inChapter), active: seen.filter((a) => !inChapter(a) && a.arc.status !== 'resolved'), resolved: seen.filter((a) => !inChapter(a) && a.arc.status === 'resolved') },
  };
}

/** The bigger places around one, for a line under its name: "in the Rocinante, Tycho Station". */
export const surroundings = (place: LocationInfo, places: LocationInfo[]) => placesAround(place, places).map((p) => p.name).slice(0, 2).join(', ');
