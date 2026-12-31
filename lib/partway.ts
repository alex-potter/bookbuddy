/**
 * Being in the middle of a chapter. The reader is shown its moments in order until they don't remember one,
 * and from then on the app shows the chapter only up to there.
 *
 * Moments come with the analysis (`lib/moments.ts`). Chapters without at least two, such as those analyzed
 * before there were any, use arrivals instead: each place its main traveller gets to.
 *
 * Only the moments and who is where are known in order. The summary, what people did, deaths, other names and descriptions
 * are about the whole chapter, so none of that is shown until it is finished.
 */

import type { AnalysisResult, Character, ChapterEvent, LocationInfo, Snapshot, StoredBookState } from '@/types';
import { findPlace, isRealPlace, placeKey, placesAround } from './place-tree';
import { lineUp } from './place-layout';

/** Something that happens, or without `what`, people arriving somewhere or being there when the chapter begins. */
export interface Moment { place: string; people: string[]; what?: string }

const key = (s: string) => s.toLowerCase().trim();
const present = (snap: Snapshot) => {
  const names = new Set((snap.events ?? []).flatMap((e) => e.characters.map(key)));
  return snap.result.characters.filter((c) => names.has(key(c.name)));
};

const RANK = { main: 0, secondary: 1, minor: 2 };

/**
 * Where each person of the chapter is at each moment, or null while the reader can't know. The moments are
 * those of whoever goes the furthest. Someone else is only seen once that person gets to them: "Holden at the
 * landing pad" would give away whom Prax meets there in the end.
 */
function paths(snap: Snapshot): Array<{ who: Character; path: Array<string | null> }> {
  const people = present(snap).flatMap((who) => {
    const path = (who.stops?.length ? who.stops : [who.currentLocation]).filter(isRealPlace);
    return path.length ? [{ who, path }] : [];
  }).sort((a, b) => b.path.length - a.path.length || (RANK[a.who.importance] ?? 2) - (RANK[b.who.importance] ?? 2) || (b.who.recentEvents?.length ?? 0) - (a.who.recentEvents?.length ?? 0));
  const [lead, ...others] = lineUp(people.map((p) => p.path));
  if (!lead) return [];
  const together = (path: string[], step: number) => placeKey(path[step]) === placeKey(lead[step]);
  return people.map(({ who }, i) => {
    if (i === 0) return { who, path: lead };
    const path = others[i - 1], met = path.findIndex((_, step) => together(path, step));
    return { who, path: path.map((at, step) => (met >= 0 && step >= met ? at : null)) };
  });
}

/** What happens in the chapter. Names are looked up again, because the reader or a merge may have changed them. */
function eventsOf(snap: Snapshot): Moment[] {
  const { characters, locations = [] } = snap.result;
  const nameOf = (n: string) => (characters.find((c) => key(c.name) === key(n)) ?? characters.find((c) => c.aliases?.some((a) => key(a) === key(n))))?.name;
  const events = (snap.events ?? []).flatMap((e) => e.moments ?? []).map(({ what, place, people }) => ({
    what, place: (place && findPlace(locations, place)?.name) || '', people: [...new Set(people.map(nameOf).filter((n): n is string => !!n))],
  }));
  return events.length > 1 ? events : [];
}

/** The moments of a chapter, in order: what happens, or each place its main traveller gets to and who gets there with them. */
export function momentsOf(snap: Snapshot): Moment[] {
  const events = eventsOf(snap);
  if (events.length) return events;
  const [lead, ...others] = paths(snap);
  if (!lead) return [];
  return lead.path.map((place, step) => {
    const isAt = (path: Array<string | null>, s: number) => !!path[s] && placeKey(path[s]!) === placeKey(lead.path[s]!);
    // Along from the last place, not someone who was already there.
    const along = others.filter(({ path }) => isAt(path, step) && (step === 0 || isAt(path, step - 1)));
    return { place: place!, people: [lead, ...along].map(({ who }) => who.name) };
  });
}

/** The places each person has been to by a moment, for everyone the reader has met. */
function metBy(snap: Snapshot, moment: number): Array<{ who: Character; been: string[] }> {
  const events = eventsOf(snap).slice(0, moment + 1);
  if (!events.length) return paths(snap).map(({ who, path }) => ({ who, been: path.slice(0, moment + 1).filter((p): p is string => !!p) })).filter(({ been }) => been.length);
  return snap.result.characters.flatMap((who) => {
    const there = events.filter((e) => e.people.includes(who.name));
    return there.length ? [{ who, been: there.map((e) => e.place).filter(Boolean) }] : [];
  });
}

/** A chapter up to and including a moment, on top of the chapter before. */
export function upToMoment(before: AnalysisResult | null, snap: Snapshot, moment: number): Snapshot {
  const old = before ?? { characters: [], summary: '' };
  const known = (c: Character) => old.characters.find((k) => key(k.name) === key(c.name)) ?? old.characters.find((k) => [c.name, ...(c.aliases ?? [])].some((n) => key(n) === key(k.name)));
  const here = new Map<string, Character>(), added: Character[] = [];
  const visited = new Set<string>();
  for (const { who, been } of metBy(snap, moment)) {
    const stops = been.filter((p, i, all) => i === 0 || placeKey(p) !== placeKey(all[i - 1]));
    stops.forEach((s) => visited.add(s));
    const k = known(who);
    // Someone new: only that they are there.
    const base: Character = k ?? { name: who.name, aliases: [], importance: who.importance, status: 'alive', lastSeen: '', currentLocation: '', description: '', relationships: [], recentEvents: '' };
    const { stops: _, ...rest } = base;
    const now: Character = { ...rest, currentLocation: stops[stops.length - 1] ?? (base.currentLocation || 'Unknown'), lastSeen: who.lastSeen, recentEvents: '', ...(stops.length > 1 && { stops }) };
    if (k) here.set(k.name, now); else added.push(now);
  }
  const all = snap.result.locations ?? [], places = [...(old.locations ?? [])];
  const add = (p: LocationInfo) => { if (!findPlace(places, p.name)) places.push({ name: p.name, description: '', ...(p.kind && { kind: p.kind }), ...(p.size && { size: p.size }), ...(p.moves && { moves: p.moves }), ...(p.parentLocation && { parentLocation: p.parentLocation }) }); };
  for (const name of visited) { const p = findPlace(all, name); if (p) [p, ...placesAround(p, all)].forEach(add); }
  const characters = [...old.characters.map((c) => { const { stops: _, ...rest } = c; return here.get(c.name) ?? rest; }), ...added];
  const now = [...here.values(), ...added];
  const summary = eventsOf(snap).slice(0, moment + 1).map((e) => e.what).join(' ');
  const event = { summary, characters: now.map((c) => c.name), locations: [...visited], characterSnapshots: now, locationSnapshots: [], chapterProgress: 0 } as unknown as ChapterEvent;
  return { index: snap.index, result: { characters, summary, ...(places.length && { locations: places }), ...(old.arcs && { arcs: old.arcs }) }, events: [event] };
}

/** The chapter the reader is in the middle of, as far as they are, or null. */
export function partialChapter(s: StoredBookState): Snapshot | null {
  const { partway, readingBookmark } = s;
  const snap = partway && readingBookmark !== undefined && partway.index > readingBookmark ? s.snapshots.find((x) => x.index === partway.index) : undefined;
  if (!snap) return null;
  const before = s.snapshots.filter((x) => x.index <= readingBookmark!).sort((a, b) => b.index - a.index)[0];
  return upToMoment(before?.result ?? null, snap, partway!.moment);
}
