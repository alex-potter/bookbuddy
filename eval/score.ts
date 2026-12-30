/** Compares an analysis with a hand-labelled answer key. */
import type { AnalysisResult } from '../types';

export interface CharacterLabel {
  status: string[];            // any of these is correct
  evidence: string;            // quote supporting the status
  location?: string[];         // correct if the location contains any of these; omitted = not graded
  notLocation?: string[];      // wrong if the location contains any of these
  locationEvidence?: string;
  optional?: boolean;          // unnamed or background: graded if listed, not penalised if absent
}

export interface ChapterLabel {
  title: string;
  text: string;                // fixture file name
  characters: Record<string, CharacterLabel>;
  places: string[];
  nested?: Array<{ place: string; in: string; evidence: string }>; // containment it should record; `a|b` accepts either place
  inside?: Record<string, string[]>;                               // replaces the book's entry, for places that moved
  stops?: Record<string, string[][]>; // where each person goes, in order; any listed word is right
  notStops?: string[];                // places only talked about
  relations: Array<{ between: [string, string]; any: string[]; not?: string[] }>; // `not` = words that make it wrong
  forbidden: string[];         // names the reader can't know yet
}

export interface BookLabels {
  title: string;
  author: string;
  names: Record<string, string[]>;   // in place lists, "~" starts a pattern: rooms and houses have no fixed name
  ignoredCharacters: string[];
  placeNames: Record<string, string[]>;
  ignoredPlaces: string[];
  inside?: Record<string, string[]>; // every labelled place each place really is inside, however far up
  chapters: ChapterLabel[];
}

export type Category = 'character' | 'identity' | 'status' | 'location' | 'place' | 'relationship' | 'outside-knowledge' | 'inside' | 'linked' | 'stops';

/** Scored apart from the rest, so totals stay comparable with runs made before places had parents. */
export const TREE_CATEGORIES: Category[] = ['inside', 'linked', 'stops'];
export type Outcome = 'right' | 'wrong' | 'missed';
export interface Finding { category: Category; outcome: Outcome; detail: string }

export function normalize(name: string): string {
  return name.toLowerCase().replace(/[’‘]/g, "'").replace(/[.,"“”]/g, '').replace(/\s+/g, ' ').trim()
    .replace(/^(the|a|an) /, '');
}

function lookup(names: Record<string, string[]>): Map<string, string> {
  return new Map(Object.entries(names).flatMap(([id, list]) => list.map((n) => [normalize(n), id] as const)));
}

/** Match each entry by its main name, falling back to its aliases. */
function identify<T extends { name: string; aliases?: string[] }>(items: T[], ids: { get(name: string): string | undefined }) {
  return items.map((item) => ({
    item,
    id: ids.get(normalize(item.name)) ?? (item.aliases ?? []).map((a) => ids.get(normalize(a))).find(Boolean),
  }));
}

/** Like `lookup`, but tries the patterns when no name matches exactly. */
function placeLookup(names: Record<string, string[]>) {
  const isPattern = (n: string) => n.startsWith('~');
  const exact = lookup(Object.fromEntries(Object.entries(names).map(([id, list]) => [id, list.filter((n) => !isPattern(n))])));
  const patterns = Object.entries(names).flatMap(([id, list]) => list.filter(isPattern).map((n) => [new RegExp(n.slice(1)), id] as const));
  return { get: (name: string) => exact.get(name) ?? patterns.find(([re]) => re.test(name))?.[1] };
}

type Place = NonNullable<AnalysisResult['locations']>[number];

/** The place with this name, then everything it is inside, smallest first. */
function chainOf(name: string | undefined, places: Place[]): Place[] {
  const chain: Place[] = [];
  for (let next = name; next;) {
    const target = normalize(next);
    const found = places.find((p) => normalize(p.name) === target) ?? places.find((p) => p.aliases?.some((a) => normalize(a) === target));
    if (!found || chain.includes(found)) break;
    chain.push(found);
    next = found.parentLocation;
  }
  return chain;
}

export function scoreChapter(result: AnalysisResult, book: BookLabels, index: number): Finding[] {
  const label = book.chapters[index];
  const findings: Finding[] = [];
  const add = (category: Category, outcome: Outcome, detail: string) => findings.push({ category, outcome, detail });

  // Characters stay on the list after they appear, so earlier chapters count too.
  const known = new Set(book.chapters.slice(0, index + 1).flatMap((c) => Object.keys(c.characters)));
  const ids = lookup(book.names);
  const ignored = new Set(book.ignoredCharacters.map(normalize));
  const matched = identify(result.characters, ids);
  const byId = new Map<string, AnalysisResult['characters'][number]>();
  const places = result.locations ?? [];

  for (const { item, id } of matched) {
    if (!id || !known.has(id)) {
      if (!ignored.has(normalize(item.name))) add('character', 'wrong', `unexpected "${item.name}"`);
      continue;
    }
    if (byId.has(id)) { add('identity', 'wrong', `"${item.name}" duplicates "${byId.get(id)!.name}"`); continue; }
    byId.set(id, item);
    const others = new Set((item.aliases ?? []).map((a) => ids.get(normalize(a))).filter((o) => o && o !== id));
    for (const other of others) add('identity', 'wrong', `"${item.name}" has an alias belonging to ${other}`);
  }

  for (const [id, expected] of Object.entries(label.characters)) {
    const found = byId.get(id);
    if (!found) {
      if (!expected.optional) add('character', 'missed', id);
      continue;
    }
    add('character', 'right', id);

    const status = found.status ?? 'unknown';
    if (expected.status.includes(status)) add('status', 'right', id);
    else add('status', status === 'unknown' || status === 'uncertain' ? 'missed' : 'wrong', `${id}: ${status}, expected ${expected.status.join('/')}`);

    if (expected.location) {
      // "Parlour" is a right answer for the inn if the parlour is recorded as inside it.
      const location = [...new Set([normalize(found.currentLocation ?? ''), ...chainOf(found.currentLocation, places).map((p) => normalize(p.name))])].join(' < ');
      if (!location || location.startsWith('unknown')) add('location', 'missed', id);
      else if (expected.location.some((l) => new RegExp(`\\b${l}`).test(location)) && !expected.notLocation?.some((l) => location.includes(l))) add('location', 'right', id);
      else add('location', 'wrong', `${id}: "${location}", expected ${expected.location.join('/')}`);
    }
  }

  const placeIds = placeLookup(book.placeNames);
  const ignoredPlaces = placeLookup({ ignored: book.ignoredPlaces });
  const seenPlaces = new Set<string>();
  for (const { item, id } of identify(places, placeIds)) {
    // The club's "reading-room" goes by the club's name in the labels, but is inside it.
    if (id && seenPlaces.has(id) && identify(chainOf(item.parentLocation, places), placeIds).some((p) => p.id === id)) continue;
    if (id && seenPlaces.has(id)) add('identity', 'wrong', `place "${item.name}" is a duplicate`);
    else if (id) seenPlaces.add(id);
    else if (!ignoredPlaces.get(normalize(item.name))) add('place', 'wrong', `unexpected "${item.name}"`);
  }
  for (const id of label.places) add('place', seenPlaces.has(id) ? 'right' : 'missed', id);

  const truth = { ...book.inside, ...label.inside };
  const ancestors = new Map<string, Set<string>>();
  for (const { item, id } of identify(places, placeIds)) {
    if (!id) continue;
    const above = identify(chainOf(item.parentLocation, places), placeIds).map((p) => p.id).filter((p): p is string => !!p && p !== id);
    ancestors.set(id, new Set([...(ancestors.get(id) ?? []), ...above]));
    // Only the direct parent, so one mistake isn't counted again for everything beneath it.
    const parent = identify(chainOf(item.parentLocation, places).slice(0, 1), placeIds)[0]?.id;
    if (parent && parent !== id && truth[id] && !truth[id].includes(parent)) add('inside', 'wrong', `"${item.name}" in "${item.parentLocation}"`);
  }
  for (const { place, in: outer } of label.nested ?? []) {
    const found = place.split('|').some((p) => outer.split('|').some((o) => ancestors.get(p)?.has(o)));
    add('inside', found ? 'right' : 'missed', `${place} in ${outer}`);
  }
  for (const c of result.characters) {
    const at = c.currentLocation?.trim();
    if (!at || /^unknown/i.test(at)) continue;
    if (chainOf(at, places).length) add('linked', 'right', c.name);
    else add('linked', 'wrong', `${c.name} is at "${at}", which isn't on the place list`);
  }

  for (const [id, expected] of Object.entries(label.stops ?? {})) {
    const c = byId.get(id);
    if (!c) continue;
    const names = c.stops?.length ? c.stops : [c.currentLocation ?? ''];
    const path = names.map((n) => [...new Set([normalize(n), ...chainOf(n, places).map((p) => normalize(p.name))])].join(' < '));
    const found = inOrder(expected, path);
    expected.forEach((words, i) => add('stops', found.has(i) ? 'right' : 'missed', `${id} at ${words[0]} (${names.join(' > ')})`));
    for (const n of names) if (label.notStops?.some((w) => new RegExp(`\\b${w}`).test(normalize(n)))) add('stops', 'wrong', `${id} never went to "${n}"`);
  }

  for (const { between: [a, b], any, not } of label.relations) {
    const described = [[a, b], [b, a]].flatMap(([from, to]) =>
      (byId.get(from)?.relationships ?? [])
        .filter((r) => ids.get(normalize(r.character)) === to)
        .map((r) => r.relationship.toLowerCase()));
    const detail = `${a}–${b}${described.length ? `: "${described.join('; ')}"` : ''}`;
    if (not?.some((k) => described.some((d) => d.includes(k)))) add('relationship', 'wrong', detail);
    else add('relationship', described.some((d) => any.some((k) => d.includes(k))) ? 'right' : 'missed', detail);
  }

  const everything = JSON.stringify(result);
  for (const name of label.forbidden) {
    if (new RegExp(`\\b${name}\\b`).test(everything)) add('outside-knowledge', 'wrong', `mentions "${name}"`);
  }
  return findings;
}

/** Most of `expected` that can be found in `path` in the same order, as positions in `expected`. */
function inOrder(expected: string[][], path: string[]): Set<number> {
  const best: number[][][] = Array.from({ length: expected.length + 1 }, () => Array.from({ length: path.length + 1 }, () => []));
  for (let i = 1; i <= expected.length; i++) for (let j = 1; j <= path.length; j++) {
    const skip = best[i - 1][j].length >= best[i][j - 1].length ? best[i - 1][j] : best[i][j - 1];
    const both = expected[i - 1].some((w) => new RegExp(`\\b${w}`).test(path[j - 1])) ? [...best[i - 1][j - 1], i - 1] : [];
    best[i][j] = both.length > skip.length ? both : skip;
  }
  return new Set(best[expected.length][path.length]);
}

export interface Summary { right: number; wrong: number; missed: number; precision: number; recall: number }

/** Precision: share of what it said that was right. Recall: share of what it should have said that it got right. */
export function summarize(findings: Finding[]): Summary {
  const count = (o: Outcome) => findings.filter((f) => f.outcome === o).length;
  const [right, wrong, missed] = [count('right'), count('wrong'), count('missed')];
  // Misstating a fact also means the right answer wasn't given.
  const misstated = findings.filter((f) => f.outcome === 'wrong' && ['status', 'location', 'relationship'].includes(f.category)).length;
  return {
    right, wrong, missed,
    precision: right / (right + wrong || 1),
    recall: right / (right + missed + misstated || 1),
  };
}
