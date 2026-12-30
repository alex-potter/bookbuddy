/**
 * Places as a tree: every place can be inside a bigger one.
 *
 * The model proposes a parent with a quote. Code checks the quote, refuses
 * impossible parents, and leaves a place unplaced rather than guess.
 */

import type { AnalysisResult, Character, LocationInfo, PlaceSize } from '@/types';
import { findQuote } from './find-quote';

/** Biggest first. A place can only be inside one of the same size or bigger. */
export const PLACE_SIZES: PlaceSize[] = ['cosmos', 'world', 'region', 'settlement', 'district', 'site', 'room'];

/** How places that aren't inside one another can be related. */
export const PLACE_LINKS = ['next to', 'route to', 'visible from', 'north of', 'south of', 'east of', 'west of', 'above', 'below'];

const key = (name: string) => name.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().replace(/^the /, '');
const namesOf = (l: LocationInfo) => [l.name, ...(l.aliases ?? [])];

/** Find a place by name, then by an alias that belongs to only one of them. */
export function findPlace(places: LocationInfo[], name: string | undefined): LocationInfo | undefined {
  if (!name?.trim()) return undefined;
  const target = key(name);
  const byName = places.find((p) => key(p.name) === target);
  if (byName) return byName;
  const byAlias = places.filter((p) => p.aliases?.some((a) => key(a) === target));
  return byAlias.length === 1 ? byAlias[0] : undefined;
}

/** Everything a place is inside, smallest first. */
export function placesAround(place: LocationInfo, places: LocationInfo[]): LocationInfo[] {
  const around: LocationInfo[] = [];
  for (let p = findPlace(places, place.parentLocation); p && p !== place && !around.includes(p); p = findPlace(places, p.parentLocation)) around.push(p);
  return around;
}

const rank = (p: LocationInfo) => (p.size ? PLACE_SIZES.indexOf(p.size) : -1);
/** True only when both sizes are known. */
const isSmaller = (a: LocationInfo, b: LocationInfo) => rank(a) >= 0 && rank(b) >= 0 && rank(a) > rank(b);

function canContain(outer: LocationInfo, inner: LocationInfo, places: LocationInfo[]): boolean {
  return outer !== inner && !isSmaller(outer, inner) && !placesAround(outer, places).includes(inner);
}

/**
 * Whether two entries are the same place. Sharing words is weaker evidence than
 * for people: "Gont" and "Gont Port", or an inn and its parlour, are different places.
 */
export function isSamePlace(a: LocationInfo, b: LocationInfo, similarNames: (a: LocationInfo, b: LocationInfo) => boolean): boolean {
  if (key(a.name) === key(b.name)) return true;
  const isInside = (x: LocationInfo, y: LocationInfo) => !!x.parentLocation && namesOf(y).some((n) => key(n) === key(x.parentLocation!));
  if (isInside(a, b) || isInside(b, a)) return false;
  if (a.size && b.size && a.size !== b.size) return false;
  return similarNames(a, b);
}

/** Clean the model's place entries, dropping parents that no quote in the text supports. */
export function checkPlaces(places: LocationInfo[], text: string): LocationInfo[] {
  const paragraphs = text.split(/\n\s*\n/);
  return places.map(({ parentLocation, parentQuote, size, moves, ...place }) => ({
    ...place,
    ...(size && PLACE_SIZES.includes(size) ? { size } : {}),
    ...(moves ? { moves } : {}),
    ...(parentLocation?.trim() && key(parentLocation) !== key(place.name) && parentQuote && findQuote(paragraphs, parentQuote) >= 0
      ? { parentLocation: parentLocation.trim(), parentQuote }
      : {}),
  }));
}

/**
 * Record that `inner` is inside `outer`, keeping the tree valid. Edits the entries in place.
 *
 * Something that moves, like a ship, takes the latest answer. Anywhere else stays
 * where it is, but its position can get more exact: a club in London turns out to
 * be in Pall Mall, which must then be in London too.
 */
export function placeInside(inner: LocationInfo, outer: LocationInfo, places: LocationInfo[], quote?: string): void {
  if (inner.placedByReader || !canContain(outer, inner, places)) return;
  const current = findPlace(places, inner.parentLocation);
  const put = (p: LocationInfo, into: LocationInfo) => { p.parentLocation = into.name; p.parentQuote = quote; };

  if (!current || inner.moves) return put(inner, outer);
  if (current === outer) return;
  if (placesAround(outer, places).includes(current)) return put(inner, outer);
  if (isSmaller(outer, current) && !findPlace(places, outer.parentLocation) && canContain(current, outer, places)) {
    outer.parentLocation = current.name;
    outer.parentQuote = inner.parentQuote;
    return put(inner, outer);
  }
  if (isSmaller(current, outer) && !findPlace(places, current.parentLocation) && canContain(outer, current, places)) put(current, outer);
}

/** Use each parent's current name, and drop links to places that are gone or would form a loop. */
export function relinkPlaces(places: LocationInfo[]): LocationInfo[] {
  const linked = places.map((p) => ({ ...p }));
  for (const p of linked) {
    if (!p.parentLocation) continue;
    const parent = findPlace(linked, p.parentLocation);
    if (parent && parent !== p && !placesAround(parent, linked).includes(p)) p.parentLocation = parent.name;
    else { delete p.parentLocation; delete p.parentQuote; }
  }
  return linked;
}

// Words that make a place name a direction rather than a position: "on the way to the Emerald City".
const ELSEWHERE = /\b(to|towards?|for|from|near|outside|beyond|leaving|left|bound|opposite|behind|above|below|route)\b/i;

/** Point each character's location at a place on the list, when the text of it names one. */
export function linkCharacters(characters: Character[], places: LocationInfo[]): Character[] {
  return characters.map((c) => {
    const at = c.currentLocation?.trim();
    if (!at || /^unknown/i.test(at)) return c;
    let place = findPlace(places, at);
    if (!place) {
      // "Admiral Benbow inn, upstairs": the first place named, unless a direction comes before it.
      const text = ` ${key(at).replace(/[^\p{L}\p{N}']+/gu, ' ')} `;
      const hits = places
        .flatMap((p) => namesOf(p).map((n) => ({ p, n: key(n).replace(/[^\p{L}\p{N}']+/gu, ' ').trim() })))
        .map(({ p, n }) => ({ p, n, i: n.length > 2 ? text.indexOf(` ${n} `) : -1 }))
        .filter(({ i }) => i >= 0 && !ELSEWHERE.test(text.slice(0, i)))
        .sort((a, b) => a.i - b.i || b.n.length - a.n.length);
      place = hits[0]?.p;
    }
    return place && place.name !== c.currentLocation ? { ...c, currentLocation: place.name } : c;
  });
}

/** Known places for the prompt, one a line: those the text names (and what they are inside) first. */
export function formatPlaces(places: NonNullable<AnalysisResult['locations']>, text: string, charBudget: number): string {
  const haystack = key(text);
  const named = places.filter((p) => namesOf(p).some((n) => key(n).length > 2 && haystack.includes(key(n))));
  const ordered = new Set([...named, ...named.flatMap((p) => placesAround(p, places)), ...[...places].reverse()]);
  const lines: string[] = [];
  let used = 0;
  for (const p of ordered) {
    const about = [p.kind, p.size, p.moves && 'moves'].filter(Boolean).join(', ');
    const line = `- ${p.name}${about ? ` (${about})` : ''}${p.parentLocation ? `, in ${p.parentLocation}` : ', not placed'}`;
    if (used + line.length + 1 > charBudget) break;
    lines.push(line);
    used += line.length + 1;
  }
  return lines.join('\n');
}

// Returns true only for real, concrete place names.
// Filters out placeholder values the LLM emits when a location is uncertain.
const FAKE_LOC_RE = /^(unknown|not specified|unspecified|unclear|n\/a|none|various|en route|in transit|travelling|traveling|returning|heading|journeying|fleeing|marching|riding|sailing|making (his|her|their|its|the) way|dead|killed|deceased|slain|captured|imprisoned|on the road|on the move|on (his|her|their|its) way|on the run|whereabouts)/i;
export function isRealPlace(loc: string | undefined): loc is string {
  if (!loc) return false;
  const t = loc.trim();
  return t.length > 0 && !FAKE_LOC_RE.test(t);
}
