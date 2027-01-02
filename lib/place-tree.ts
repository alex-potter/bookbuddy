/**
 * Places as a tree: every place can be inside a bigger one.
 *
 * The model proposes a parent with a quote. Code checks the quote, refuses
 * impossible parents, and leaves a place unplaced rather than guess.
 */

import type { AnalysisResult, Character, LocationInfo, PlaceSize } from '@/types';
import { findQuote, hasPassageLike } from './find-quote';
import { narration } from './narration';
import { capitalizedWords, capitalsFrom, countCapitalized, haveOtherNumbers, isLevel, levelNumber, nameParts, namesLevel, numberedKey, remembered } from './names';

/** Biggest first. A place can only be inside one of the same size or bigger. */
export const PLACE_SIZES: PlaceSize[] = ['cosmos', 'world', 'region', 'settlement', 'district', 'site', 'room'];

/** How places that aren't inside one another can be related. */
export const PLACE_LINKS = ['next to', 'route to', 'visible from', 'north of', 'south of', 'east of', 'west of', 'above', 'below'];

/** Capitals a navy puts before a ship's name: "HMS Victory" is the Victory. The word after them has small letters, so "UN HQ" stays whole. */
const SHIP_PREFIX = /^(?:the )?(?![IVX]+ )[A-Z]{2,5} (?=\p{Lu}[\p{L}’']*\p{Ll})/u;
const key = remembered((name) => name.trim().replace(SHIP_PREFIX, '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim().replace(/^the /, ''));
export { key as placeKey };
/** Whether it is one certain place, and not just "a hall". */
const hasName = (name: string) => nameParts(name).length > 0 || isLevel(name) || startsWithLevel(name);
/** "dungeon floor 4 platform" has its floor's name already. */
const startsWithLevel = (name: string) => { const words = name.trim().split(/\s+/); return [2, 3, 4].some((n) => words.length > n && isLevel(words.slice(0, n).join(' '))); };
const namesOf = (l: LocationInfo) => [l.name, ...(l.aliases ?? [])];

/** Find a place by name, then by an alias that belongs to only one of them. */
export function findPlace(places: LocationInfo[], name: string | undefined): LocationInfo | undefined {
  if (!name?.trim()) return undefined;
  const target = key(name);
  const byName = places.find((p) => key(p.name) === target);
  if (byName) return byName;
  // "Floor 3" is the "third floor".
  const numbered = numberedKey(name), byNumber = numbered ? places.filter((p) => numberedKey(p.name) === numbered) : [];
  if (byNumber.length === 1) return byNumber[0];
  const byAlias = places.filter((p) => p.aliases?.some((a) => key(a) === target));
  return byAlias.length === 1 ? byAlias[0] : undefined;
}

/**
 * A place's name without the words its surroundings already have, for showing it inside them:
 * "Hogwarts castle trophy room" in the castle's box is the "trophy room". Names stay whole:
 * "London Bridge" isn't "Bridge".
 */
export function nameInside(name: string, around: string[]): string {
  const words = name.trim().split(/\s+/);
  let cut = 0;
  for (const outer of around) {
    const theirs = new Set(key(outer).split(/[\s,]+/));
    let n = 0;
    while (n < words.length && theirs.has(key(words[n]).replace(/,$/, ''))) n++;
    if (n < words.length && /^\p{Ll}/u.test(words[n])) cut = Math.max(cut, n);
  }
  return words.slice(cut).join(' ');
}

/** That name as a label: "Hogwarts grounds" is "Grounds" in Hogwarts, and "Great Hall of Winterfell" the "Great Hall" in Winterfell. */
export function placeLabel(name: string, around: string[] = []): string {
  let label = nameInside(name, around);
  for (const outer of around) {
    const [, rest, end] = /^(.+?),? (?:of|in|at|on|aboard) (?:the )?(.+)$/i.exec(label) ?? [];
    // "Bay of Eldamar" isn't just a "Bay".
    if (end && key(end) === key(outer) && rest.includes(' ')) label = rest;
  }
  return label.charAt(0).toUpperCase() + label.slice(1);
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
/** "Io surface" is named for Io. */
const isNamedFor = (name: string, other: string) => ` ${key(name)} `.includes(` ${key(other)} `);
/** Two planets. A quote that names both once put Caladan on Arrakis. The levels of a dungeon do lie in something. */
const areWorlds = (a: LocationInfo, b: LocationInfo) => a.size === 'world' && b.size === 'world' && !isLevel(a.name) && !isLevel(b.name) && !isNamedFor(a.name, b.name) && !isNamedFor(b.name, a.name);

function canContain(outer: LocationInfo, inner: LocationInfo, places: LocationInfo[]): boolean {
  return outer !== inner && !isSmaller(outer, inner) && !areWorlds(outer, inner) && !placesAround(outer, places).includes(inner);
}

/**
 * Whether two entries are the same place. Sharing words is weaker evidence than
 * for people: "Gont" and "Gont Port", or an inn and its parlour, are different places.
 */
export function isSamePlace(a: LocationInfo, b: LocationInfo, similarNames: (a: LocationInfo, b: LocationInfo) => boolean): boolean {
  if (key(a.name) === key(b.name)) return true;
  if (haveOtherNumbers(a.name, b.name)) return false;
  const isInside = (x: LocationInfo, y: LocationInfo) => !!x.parentLocation && namesOf(y).some((n) => key(n) === key(x.parentLocation!));
  if (isInside(a, b) || isInside(b, a)) return false;
  if (isSameStation(a, b)) return true;
  if (a.size && b.size && a.size !== b.size) return false;
  // "Canterbury bridge" and "Donnager bridge" both answer to "bridge".
  const [ownA, ownB] = [nameParts(a.name), nameParts(b.name)];
  // A bare "bridge" from an earlier chapter was some other ship's, or it would have come with this one's name.
  // "A village near Caemlyn" isn't Caemlyn.
  if (ELSEWHERE.test(a.name) !== ELSEWHERE.test(b.name)) return false;
  if ((a.size === 'room' || b.size === 'room') && (ownA.length || ownB.length) && !ownA.some((w) => ownB.includes(w))) return false;
  // The "garden" of a house in Arafel isn't the "White Tower garden".
  if (a.size === 'site' && b.size === 'site' && !ownA.length !== !ownB.length && a.parentLocation && b.parentLocation && key(a.parentLocation) !== key(b.parentLocation)) return false;
  // Both have names, and all they share is "garden".
  const isBare = (n: string) => !hasName(n), shared = namesOf(a).filter((n) => namesOf(b).some((m) => key(n) === key(m)));
  if (ownA.length && ownB.length && !ownA.some((w) => ownB.includes(w)) && shared.length > 0 && shared.every(isBare)) return false;
  // Ships go by the end of their name: "the King" is the "Agatha King". Just "the ship" could be any.
  const isNamed = [a, b].every((l) => /\p{Lu}/u.test(l.name.replace(/^the /i, '')));
  if ((a.moves || b.moves) && isNamed && a.size !== 'room' && b.size !== 'room' && [[a, b], [b, a]].some(([x, y]) => key(x.name).endsWith(` ${key(y.name)}`))) return true;
  // Sharing "castle" doesn't make the castle by the Trident into Castle Black, but an alias would.
  const sameName = () => namesOf(a).some((n) => namesOf(b).some((m) => key(n) === key(m)));
  if (!ownA.length !== !ownB.length) return sameName();
  // "Hogwarts" can be short for "Hogwarts castle", but not for the "Hogwarts Express" or the "Hogwarts grounds".
  const [short, long] = [key(a.name).split(' '), key(b.name).split(' ')].sort((x, y) => x.length - y.length);
  if (short.length < long.length && short.every((w) => long.includes(w)) && !long.every((w) => short.includes(w) || KIND_WORD.test(w))) return sameName();
  return similarNames(a, b);
}

/** "Ceres" and "Ceres Station": one is a world to the model and the other a town. Paddington and its station are two places. */
function isSameStation(a: LocationInfo, b: LocationInfo): boolean {
  const bare = (l: LocationInfo) => key(l.name).replace(/ (station|asteroid)$/, '');
  const isBig = (l: LocationInfo) => !l.size || PLACE_SIZES.indexOf(l.size) <= PLACE_SIZES.indexOf('settlement');
  return bare(a) === bare(b) && isBig(a) && isBig(b);
}

/**
 * Other names for a place, without its own name or the place around it: "Ceres Station" isn't
 * another name for the "Ceres Station port level".
 */
export function placeAliases(name: string, aliases: string[] | undefined): string[] {
  const own = key(name), seen = new Set([own]);
  return (aliases ?? []).filter((a) => {
    const k = key(a);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return !own.startsWith(`${k} `) || own.slice(k.length + 1).split(' ').every((w) => KIND_WORD.test(w));
  });
}

/**
 * Name rooms after what their ship or building is called now: "Tachi galley" becomes the "Rocinante
 * galley" when the Tachi becomes the Rocinante. The old name stays as an alias, and a room listed
 * under both becomes one.
 */
export function renameRooms(places: LocationInfo[]): LocationInfo[] {
  const result: LocationInfo[] = [];
  for (const p of places) {
    const owner = p.size === 'room' ? findPlace(places, p.parentLocation) : undefined;
    const used = owner && namesOf(owner).filter((n) => nameParts(n).length || n === owner.name || /\b(ship|shuttle|station)\b/i.test(n)).sort((x, y) => y.length - x.length)
      .find((n) => key(p.name).startsWith(`${key(n)} `));
    const name = used && (key(used) !== key(owner!.name) || hasName(owner!.name)) ? `${owner!.name.replace(/^the /i, '')} ${p.name.trim().split(/\s+/).slice(-key(p.name).slice(key(used).length + 1).split(' ').length).join(' ')}` : p.name;
    const same = result.find((r) => r !== p && r.size === 'room' && key(r.name) === key(name) && key(r.parentLocation ?? '') === key(p.parentLocation ?? ''));
    const names = [...(p.aliases ?? []), ...(key(name) !== key(p.name) ? [p.name] : [])];
    if (same) same.aliases = placeAliases(same.name, [...(same.aliases ?? []), ...names]);
    else result.push(name === p.name ? p : { ...p, name, aliases: placeAliases(name, names) });
  }
  return result;
}

/** Words that say what kind of place it is, and are often left out: "the Prancing Pony" is the "Prancing Pony inn". */
const KIND_WORD = /^(of|the|castle|city|town|village|inn|tavern|pub|house|station|ship|island|isle|mountains?|mount|river|lake|forest|woods?|planet|moon|world|kingdom|land|lands|school|manor|keep|fortress|fort|palace|abbey|hotel|farm|valley|vale|desert|hills?|system|empire|country|realm|asteroid|shuttle|freighter|frigate|destroyer|cruiser|battleship|yacht)$/;

/** Words for a part of a building or ship. "Hall" and "chamber" need no owner to be a place someone can be in. */
const ROOM_WORD = /\b(rooms?|halls?|hallways?|corridors?|passage(?:way)?s?|dungeons?|cellars?|basement|attic|kitchens?|library|wing|office|study|bathrooms?|toilets?|staircase|stairs|stairwell|classrooms?|chambers?|bar|cells?|decks?|bridge|cockpit|hold|galley|infirmary|bay|balcony|gallery|vault|crypt|chapel|tower|courtyard|yard|stables?|garden|greenhouses?|laboratory|lab|dormitory|dormitories|common room|gym|pantry|parlou?r|lounge|foyer|lobby)\b/i;

/** Places without rooms of their own. A corridor mentioned after a scene on the field is in the building next to it. */
const OUTDOORS = /\b(fields?|pitch|grounds?|lawns?|gardens?|forest|woods?|lake|river|shore|beach|desert|plains?|hills?|mountains?|street|road|path|square|courtyard|bridge)\b/i;

/** A region this many words from any mention of its parent wasn't placed there by the text. */
const NEARBY = 100;

/** Where a text mentions a place, counted in words. */
function mentionsIn(text: string): (name: string) => number[] {
  const words = (text.toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? []).map((w) => w.replace(/'s$/, ''));
  return (name) => {
    // "A new course" isn't about New Terra.
    const named = nameParts(name), parts = named.length > 1 ? named.filter((w) => w !== 'new') : named;
    const has = (i: number, x: string) => words[i] === x || (words[i]?.includes('-') && words[i].split('-').includes(x));
    // In "Red Line" and "Castle Black" the color says which: a chapter about the Vermillion line isn't on the Red one.
    const color = (name.match(/\b(Black|White|Red|Gr[ae]y|Green|Blue|Brown|Yellow)\b/g) ?? []).map((w) => w.toLowerCase());
    const isThatOne = (i: number) => color.length === 0 || parts.length > 1 || color.some((c) => [1, 2, 3].some((d) => has(i - d, c) || has(i + d, c)));
    if (parts.length) return words.flatMap((_, i) => (parts.some((x) => has(i, x)) && isThatOne(i) ? [i] : []));
    // A place without a name of its own needs all its words together, or "flat and empty land" would match any "and".
    const all = key(name).split(/[^\p{L}\p{N}'-]+/u).filter(Boolean).map((w) => w.replace(/'s$/, ''));
    const telling = all.filter((w) => w.length > 3);
    const [first, ...rest] = telling.length ? telling : all;
    return words.flatMap((_, i) => (first && has(i, first) && rest.every((x) => Array.from({ length: 13 }, (_, d) => i + d - 6).some((j) => has(j, x))) ? [i] : []));
  };
}

/** "Jarra, not far north of the border with Amadicia" and "three miles from Utica" say that a place is not in there. */
function isOnlyNear(parent: string, quote: string): boolean {
  const near = quote.toLowerCase().replace(/[’‘]/g, "'").match(/\b(?:borders? (?:with|of)|(?:miles?|leagues?) (?:from|outside(?: of)?)) (?:the )?(.*)/)?.[1];
  return near !== undefined && near.startsWith(key(parent));
}

/** Clean the model's place entries, dropping parents that the text doesn't support. */
export function checkPlaces(places: LocationInfo[], text: string): LocationInfo[] {
  const paragraphs = text.split(/\n\s*\n/);
  const mentions = mentionsIn(text);
  // A scene can spend pages in a city's streets without naming the city again, but
  // for a whole region the quote alone proves little: it is often just about the region.
  // So it is for a town, if the quote doesn't name what it is in: Fal Dara was once in the Blight.
  // A parent with a name needs that name in the chapter: "system" alone once put three ships in the "New Terra system".
  const isSupported = (name: string, parent: string, size?: PlaceSize, quote = '') => {
    // "You are on the ninth floor" is about "dungeon floor 9".
    if (isLevel(parent) && namesLevel(text, parent)) return true;
    const at = mentions(parent);
    if (size === 'region') return mentions(name).some((i) => at.some((j) => i !== j && Math.abs(i - j) <= NEARBY));
    if (size === 'settlement' && mentions(name).length && !mentionsIn(quote)(parent).length) return mentions(name).some((i) => at.some((j) => i !== j && Math.abs(i - j) <= NEARBY));
    return at.length > 0 || size === 'room' || (size === 'site' && !nameParts(parent).length && isListed(parent));
  };
  /** "Side hallway" is what the model calls it. The text may only say "this hall" and "to the side". */
  const isListed = (parent: string) => places.some((p) => key(p.name) === key(parent)) && key(parent).split(' ').some((w) => w.length > 3 && mentions(w).length > 0);
  /**
   * Proof that the text puts a place there. A quote that isn't in the text still counts for a room or a
   * building when the chapter names what it is in: those were nearly always right, and refusing them left
   * a quarter of Dune's places loose. Bigger places are where a model's own knowledge slips in.
   */
  const isProven = (parent: string, quote: string | undefined, size?: PlaceSize) => {
    if (!quote || isOnlyNear(parent, quote)) return false;
    if (findQuote(paragraphs, quote) >= 0 || hasPassageLike(text, quote)) return true;
    return (size === 'room' || size === 'site') && (nameParts(parent).length > 0 ? mentions(parent).length > 0 : isListed(parent));
  };
  return places.map(({ parentLocation, parentQuote, size, moves, aliases, ...place }) => ({
    ...place,
    ...(aliases?.length ? { aliases: placeAliases(place.name, aliases) } : {}),
    ...(size && PLACE_SIZES.includes(size) ? { size } : {}),
    ...(moves && size !== 'room' ? { moves } : {}), // a cabin goes where its ship goes
    ...(parentLocation?.trim() && key(parentLocation) !== key(place.name) && isProven(parentLocation, parentQuote, size)
      && isSupported(place.name, parentLocation, size, parentQuote)
      ? { parentLocation: parentLocation.trim(), parentQuote }
      : {}),
  }));
}

/** "Las Vegas hotel" and "hotel lobby" make "Las Vegas hotel lobby", without saying "hotel" twice. */
function joinNames(owner: string, room: string): string {
  const theirs = owner.split(/\s+/), words = room.split(/\s+/);
  let n = Math.min(theirs.length, words.length - 1);
  while (n > 0 && key(theirs.slice(-n).join(' ')) !== key(words.slice(0, n).join(' '))) n--;
  return [...theirs, ...words.slice(n)].join(' ');
}

/** The capitals of the book for new places, and those we already use for known ones. */
export function fixCapitals(places: LocationInfo[], known: LocationInfo[], text: string): LocationInfo[] {
  const fromText = capitalsFrom(text);
  const fixed = (name: string) => known.find((k) => key(k.name) === key(name))?.name ?? fromText(name);
  // "First Landing" is a name although "first" and "landing" are words, and keeps its capitals in "First Landing streets".
  const names = [...new Set([...known.map((k) => k.name), ...places.flatMap((p) => [p.name, p.parentLocation ?? '']).map(fixed)])]
    .filter((n) => /^\p{Lu}\S*(\s\p{Lu}\S*)+$/u.test(n)).map((n) => [` ${n.toLowerCase()} `, n] as const);
  const fix = (name: string) => names.reduce((now, [plain, as]) => {
    const at = ` ${now.toLowerCase()} `.indexOf(plain);
    return at < 0 || now.length === as.length ? now : now.slice(0, at) + as + now.slice(at + as.length);
  }, fixed(name));
  return places.map((p) => ({ ...p, name: fix(p.name), ...(p.parentLocation && { parentLocation: fix(p.parentLocation) }) }));
}

/** A level as big as a world: a floor of a dungeon, not one of a building. */
const isWorldLevel = (p: LocationInfo) => isLevel(p.name) && rank(p) < PLACE_SIZES.indexOf('site');

/** The floor of a dungeon a place is on, if it is one as big as a world. The third floor of a school isn't. */
const levelOf = (p: LocationInfo | undefined, places: LocationInfo[]) => p && [p, ...placesAround(p, places)].find(isWorldLevel);

/**
 * The level where the story is now, if it has levels. Every floor of a dungeon has a boss room, and with the last
 * one in sight a model takes the next for the same. Main characters with a fair share of the chapter's mentions
 * count. Someone in a place that isn't known to be on any level is on the one the story got to last.
 */
function levelNow(r: Pick<AnalysisResult, 'characters' | 'locations'>, text: string): LocationInfo | undefined {
  const places = r.locations ?? [], mentions = new Map<LocationInfo, number>();
  const latest = places.filter((p) => levelOf(p, places) === p).pop();
  if (!latest) return undefined;
  const count = countCapitalized(text);
  for (const c of r.characters) {
    const level = c.importance !== 'main' ? undefined : levelOf(findPlace(places, c.currentLocation), places) ?? latest;
    const said = Math.max(0, ...[c.name, ...(c.aliases ?? [])].flatMap(nameParts).map((w) => count.get(w) ?? 0));
    if (level && said) mentions.set(level, (mentions.get(level) ?? 0) + said);
  }
  // On a visit to an old friend, the floor they were last seen on comes up the most. Stories seldom go back up.
  const most = Math.max(0, ...mentions.values()), fair = [...mentions].filter(([, n]) => n >= most / 3).map(([l]) => l);
  return fair.sort((x, y) => places.indexOf(y) - places.indexOf(x))[0];
}

/** Whether a place is on a level the story has left, or is such a level itself. */
function leftBehind(r: Pick<AnalysisResult, 'characters' | 'locations'>, text: string): (p: LocationInfo) => boolean {
  const places = r.locations ?? [], now = levelNow(r, text);
  if (!now) return () => false;
  return (p) => { const level = levelOf(p, places); return !!level && level !== now && !placesAround(now, places).includes(level); };
}

/** What the model is told: whoever stayed on another level is met on this one, if at all. Told where they were, it would take everyone back there. */
export function hideLeftBehind(r: AnalysisResult, text: string): AnalysisResult {
  const isLeft = leftBehind(r, text);
  return { ...r, characters: r.characters.map((c) => { const at = findPlace(r.locations ?? [], c.currentLocation); return at && isLeft(at) ? { ...c, currentLocation: 'Unknown' } : c; }) };
}

/**
 * A new place goes on the level where the story is, and not on one it has left, unless the quote is about that one.
 * One without any place around it goes there too: the city of the third floor was once still around on the fifth.
 */
export function onThisLevel(places: LocationInfo[], before: AnalysisResult, text: string): LocationInfo[] {
  const known = before.locations ?? [], isLeft = leftBehind(before, text), now = levelNow(before, text);
  if (!now) return places;
  // The story gets to a new level when the reply puts something there. Otherwise people may only be talking about it.
  const used = new Set(places.flatMap((o) => (o.parentLocation && isLevel(o.parentLocation) ? [numberedKey(o.parentLocation)!] : [])));
  // Not far on: the second floor of an inn isn't one.
  const isNew = (name: string) => isLevel(name) && !findPlace(known, name) && levelNumber(name) > levelNumber(now.name) && levelNumber(name) <= levelNumber(now.name) + 3;
  const next = places.find((p) => isWorldLevel(p) && isNew(p.name) && used.has(numberedKey(p.name)!))?.name ?? places.find((p) => p.parentLocation && p.size !== 'room' && isNew(p.parentLocation))?.parentLocation
    ?? places.find((p) => p.parentLocation && isNew(p.parentLocation))?.parentLocation;
  const here = next ?? now.name;
  return places.filter((p) => !(isWorldLevel(p) && isNew(p.name) && !used.has(numberedKey(p.name)!))).map((p) => {
    if (findPlace(known, p.name) || isWorldLevel(p)) return p;
    if (!p.parentLocation) return p.moves || p.size === 'cosmos' || p.size === 'world' ? p : { ...p, parentLocation: here };
    const parent = findPlace(known, p.parentLocation);
    if (!parent || !isLeft(parent)) return p;
    return namesLevel(p.parentQuote ?? '', levelOf(parent, known)!.name) ? p : { ...p, parentLocation: here };
  });
}

/**
 * Levels go one way. If someone on the latest one steps into a place from an earlier one, it has come along: the
 * team's own rooms and the club in Dungeon Crawler Carl have doors on every floor. Pinned to their first floor,
 * they took everyone back there. Whoever hasn't left the earlier level moves nothing. Call before `finishStops`.
 */
export function comeAlong(r: AnalysisResult, before: AnalysisResult | null, present: Set<string>): AnalysisResult {
  const places = (r.locations ?? []).map((p) => ({ ...p })), latest = places.filter(isWorldLevel).pop();
  if (!before || !latest) return r;
  let moved = false;
  for (const c of r.characters) {
    if (c.importance !== 'main' || !present.has(c.name)) continue;
    const was = before.characters.find((k) => key(k.name) === key(c.name) || k.aliases?.some((a) => key(a) === key(c.name)));
    let isHere = levelOf(findPlace(places, was?.currentLocation), places) === latest;
    for (const stop of stopsOf(c)) {
      let place = findPlace(places, stop);
      const level = levelOf(place, places);
      if (!place || !level || place === level) continue;
      if (level === latest) { isHere = true; continue; }
      if (!isHere) continue;
      // The whole club, not only its main room, but not the restaurant that had a door to it.
      for (let around = findPlace(places, place.parentLocation); around && around !== level && key(place.name).includes(key(around.name)); around = findPlace(places, place.parentLocation)) place = around;
      // A town stays where it is, and so does what is named after its floor.
      if ((rank(place) >= 0 && rank(place) < PLACE_SIZES.indexOf('site')) || startsWithLevel(place.name)) continue;
      place.parentLocation = latest.name;
      delete place.parentQuote;
      moved = true;
    }
  }
  return moved ? { ...r, locations: places } : r;
}

/** For the prompt, only in stories with levels: models seldom list the one they are on. */
export function levelNote(r: AnalysisResult, text: string): string {
  const now = levelNow(r, text);
  return now ? `This story has numbered levels, the last known one being "${now.name}". Always list the level where this chapter happens, named in the same way with its own number. Each new place there is on that level, or in a place that is.` : '';
}

/** Rooms, and buildings and camps that stay where they are: every village has a "house", and every journey a "camp". */
const takesOwnersName = (p: LocationInfo) => p.size === 'room' || (p.size === 'site' && !p.moves);

/** "Baron’s keep" says whose it is, and "village near Caemlyn inn" would only confuse. */
const keepsItsName = (p: LocationInfo, plain: string, owner: string) =>
  (p.size === 'site' && (/['’]s\b|\s\p{Lu}/u.test(plain) || ELSEWHERE.test(owner) || / (on|in|at) /.test(owner)))
  || key(plain).includes(key(owner)) || key(owner).endsWith(` ${key(plain)}`);

/**
 * A clearing in a hollow that only later turns out to be one of Kinslayer's Dagger gets its name then.
 * Without one it was still "the clearing" thirty chapters on, at the other end of the world.
 */
export function nameLate(places: LocationInfo[]): LocationInfo[] {
  return places.map((p) => {
    const owner = takesOwnersName(p) && !hasName(p.name) ? findPlace(places, p.parentLocation) : undefined;
    const plain = p.name.replace(/^the /i, ''), around = owner?.name.replace(/^the /i, '') ?? '';
    if (!owner || !hasName(owner.name) || keepsItsName(p, plain, around)) return p;
    const name = joinNames(around, plain);
    return places.some((o) => o !== p && key(o.name) === key(name)) ? p : { ...p, name, aliases: placeAliases(name, [...(p.aliases ?? []), plain]) };
  });
}

/**
 * Many ships have a bridge, and many castles a great hall. A place without a name of
 * its own takes that of what it is in: "Donnager bridge", "Tifan’s Well house". Returns the new name for each old
 * one, unless two rooms in this chapter shared it.
 */
export function nameRooms(places: LocationInfo[]): { places: LocationInfo[]; renamed: Map<string, string> } {
  const renamed = new Map<string, string>();
  const shared = new Set<string>();
  const result = places.map((p) => {
    const owner = p.parentLocation?.replace(/^the /i, '');
    if (!takesOwnersName(p) || !isRealPlace(owner) || hasName(p.name) || !hasName(owner)) return p;
    const plain = p.name.replace(/^the /i, '');
    if (keepsItsName(p, plain, owner)) return p;
    const name = joinNames(owner, plain);
    if (renamed.has(key(p.name)) && renamed.get(key(p.name)) !== name) shared.add(key(p.name));
    renamed.set(key(p.name), name);
    return { ...p, name, aliases: [...new Set([...(p.aliases ?? []), plain])] };
  });
  shared.forEach((k) => renamed.delete(k));
  // What is inside a renamed place follows it.
  return { places: result.map((p) => { const parent = p.parentLocation && renamed.get(key(p.parentLocation)); return parent && key(parent) !== key(p.name) ? { ...p, parentLocation: parent } : p; }), renamed };
}

/**
 * Rooms are in a building, not on its grounds: a trophy room listed in "Hogwarts castle grounds",
 * because that was the only place known, goes in "Hogwarts castle", and so do the grounds.
 */
export function roomsIndoors(places: LocationInfo[]): LocationInfo[] {
  const outside = new Map<string, LocationInfo>();
  const moved = places.map((p) => {
    const building = p.size === 'room' ? p.parentLocation?.match(/^(?:the )?(.+) grounds$/i)?.[1] : undefined;
    if (!building || !nameParts(building).length) return p;
    outside.set(key(p.parentLocation!), { name: p.parentLocation!, description: '', parentLocation: building });
    return { ...p, parentLocation: building };
  });
  const listed = moved.map((p) => { const o = outside.get(key(p.name)); outside.delete(key(p.name)); return o && !p.parentLocation ? { ...p, parentLocation: o.parentLocation } : p; });
  return [...listed, ...outside.values()];
}

/** Named after a place, but not in it. */
const LEADS_THERE = / (roads?|highway|route|path|railway|train|carriage|coach|ship|shuttle|express|border|orbit|outskirts)$/;
const HOME = /^(?:the )?(.+['’]s (?:house|home|apartment|flat|cottage|mansion|villa|farm|hut|cabin|ship|shop|palace))\s+(\S.*)$/i;

const OUTER = /^(.*\p{L}.*?)[’']?s? (?:exterior|outside|fa[cç]ade|front (?:steps|door|gate)|doorstep|(?:landing |front |main )?entrance)$/iu;
/**
 * The outside of a building isn't what its rooms are in. Whoever arrives first sees "Hogwarts castle exterior",
 * and then the Great Hall was in that. The building gets an entry of its own, around both.
 */
export function buildingsNotOutsides(places: LocationInfo[], known: LocationInfo[]): LocationInfo[] {
  const all = [...places, ...known], added = new Map<string, LocationInfo>();
  const inside = (name: string | undefined): string | undefined => {
    const building = name && OUTER.exec(name.trim())?.[1]?.replace(/^the /i, '').trim();
    return building && (nameParts(building).length || / /.test(building)) ? building : undefined;
  };
  const result = places.map((p) => {
    const building = p.size === 'room' || ROOM_WORD.test(p.name) ? inside(p.parentLocation) : undefined;
    if (!building || key(p.name) === key(building)) return p;
    const outer = findPlace(all, p.parentLocation), entry = findPlace(all, building);
    if (!entry) {
      const around = outer?.parentLocation;
      added.set(key(building), { name: building, description: '', size: 'site', ...(around && { parentLocation: around, ...(outer?.parentQuote && { parentQuote: outer.parentQuote }) }) });
    }
    if (outer && !outer.placedByReader) added.set(key(outer.name), { ...outer, parentLocation: entry?.name ?? building, parentQuote: p.parentQuote });
    return { ...p, parentLocation: entry?.name ?? building };
  });
  return added.size ? [...result.filter((p) => !added.has(key(p.name))), ...added.values()] : result;
}

/**
 * Some names say where a place is: "Avasarala's house kitchen", or "Somnambulist galley" and "Ganymede
 * hospital" when that ship or moon is known. "London Bridge" has a name of its own, and a "Caemlyn road"
 * only leads there. For places the model left without a parent. The house is added if it isn't listed.
 */
export function placeByName(places: LocationInfo[], known: LocationInfo[]): LocationInfo[] {
  const all = [...places, ...known];
  const result = places.map((p) => {
    if (p.parentLocation || findPlace(known, p.name)?.parentLocation) return p;
    const home = HOME.exec(p.name.trim())?.[1];
    const own = key(p.name);
    const owner = home ?? (!LEADS_THERE.test(own)
      ? all.filter((o) => o.size !== 'room' && nameParts(o.name).length && own.startsWith(`${key(o.name)} `) && /^\p{Ll}/u.test(p.name.trim().split(/\s+/).slice(-own.slice(key(o.name).length + 1).split(' ').length)[0]))
        .sort((a, b) => b.name.length - a.name.length)[0]?.name
      : undefined);
    if (!owner) return p;
    // A ship's hallways aren't a district, or they wouldn't fit in it.
    const outer = findPlace(all, owner);
    const isRoom = ROOM_WORD.test(p.name) && (!p.size || (!!outer && isSmaller(outer, p)));
    return { ...p, ...(isRoom && { size: 'room' as const }), parentLocation: owner };
  });
  for (const p of [...result]) {
    const home = p.parentLocation && HOME.exec(p.name.trim())?.[1];
    if (home && key(home) === key(p.parentLocation!) && !findPlace([...result, ...known], home)) result.push({ name: home, description: '', size: 'site', kind: 'home' });
  }
  return result;
}

/** Places named as a parent but left off the list. Only proper names: "the ship" could be any. */
export function addParents(places: LocationInfo[], known: LocationInfo[]): LocationInfo[] {
  const result = [...places];
  for (const p of places) {
    const parent = p.parentLocation;
    const isNamed = isRealPlace(parent) && (nameParts(parent).length > 0 || (isLevel(parent) && known.some(isWorldLevel)));
    if (isNamed && !findPlace(result, parent) && !findPlace(known, parent)) result.push({ name: parent, description: '' });
  }
  return result;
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
  /** "Castle kitchens" are the kitchens of that castle, but a "portal hallway" isn't the hallway of a guild. */
  const isWhole = (p: LocationInfo, n: string, at: string) => {
    if (hasName(namesOf(p).find((x) => key(x).replace(/[^\p{L}\p{N}']+/gu, ' ').trim() === n) ?? n)) return true;
    const part = at.split(/[,;(]/).map((x) => ` ${key(x).replace(/[^\p{L}\p{N}']+/gu, ' ').trim()} `).find((x) => x.includes(` ${n} `)) ?? '';
    const before = part.slice(0, part.indexOf(` ${n} `)).split(' ').filter(Boolean);
    const around = new Set([p, ...placesAround(p, places)].flatMap(namesOf).flatMap((x) => key(x).split(/\s+/)));
    return before.every((w) => around.has(w));
  };
  const placeOf = (name: string | undefined) => {
    const at = name?.trim();
    if (!at || /^unknown/i.test(at)) return undefined;
    let place = findPlace(places, at);
    if (!place) {
      // "Admiral Benbow inn, upstairs": the first place named, unless a direction comes before it.
      const text = ` ${key(at).replace(/[^\p{L}\p{N}']+/gu, ' ')} `;
      const hits = places
        .flatMap((p) => namesOf(p).map((n) => ({ p, n: key(n).replace(/[^\p{L}\p{N}']+/gu, ' ').trim() })))
        .map(({ p, n }) => ({ p, n, i: n.length > 2 ? text.indexOf(` ${n} `) : -1 }))
        .filter(({ p, n, i }) => i >= 0 && !ELSEWHERE.test(text.slice(0, i)) && isWhole(p, n, at))
        .sort((a, b) => a.i - b.i || b.n.length - a.n.length);
      place = hits[0]?.p;
    }
    return place?.name;
  };
  return characters.map((c) => {
    const at = placeOf(c.currentLocation) ?? c.currentLocation;
    const stops = c.stops?.map(placeOf).filter((s): s is string => !!s);
    return at !== c.currentLocation || stops ? { ...c, currentLocation: at, ...(stops && { stops }) } : c;
  });
}

/** Where someone was in this part of the text: the model's list, or just where they ended up. */
export function stopsOf(c: Character): string[] {
  const stops = Array.isArray(c.stops) ? c.stops.filter((s) => typeof s === 'string') : [];
  return stops.length ? stops : [c.currentLocation].filter(isRealPlace);
}

/**
 * "Hotel room" means the one on Eros only while the story is there. Before a chapter that neither names
 * the building nor has someone who was in it, its rooms lose such short names, or the next hotel would be it.
 * The same goes for "house" once the story leaves its village.
 */
export function forgetShortNames(r: AnalysisResult, text: string, recent?: string[]): AnalysisResult {
  const places = r.locations ?? [];
  const inText = capitalizedWords(text);
  const isNamed = (names: string[]) => names.flatMap(nameParts).some((w) => inText.has(w));
  // "River" doesn't name the River Queen, nor "Queen": all of it has to be there.
  const isPlaceNamed = (p: LocationInfo) => namesOf(p).some((n) => { const w = (n.match(/\p{Lu}[\p{L}'’-]{2,}/gu) ?? []).map((x) => x.toLowerCase().replace(/[’‘]/g, "'").replace(/'s$/, '')).filter((x) => x !== 'the'); return w.length > 0 && w.every((x) => inText.has(x)); });
  const isLeft = leftBehind(r, text);
  // Someone last seen there thirty chapters ago may be anywhere by now.
  const occupied = new Set(r.characters.filter((c) => isNamed([c.name, ...(c.aliases ?? [])]) && (!recent || recent.includes(c.lastSeen))).flatMap((c) => {
    const at = findPlace(places, c.currentLocation);
    return at ? [at, ...placesAround(at, places)] : [];
  }));
  return {
    ...r,
    locations: r.locations?.map((p) => {
      const short = takesOwnersName(p) && hasName(p.name) ? (p.aliases ?? []).filter((a) => !nameParts(a).length) : [];
      if (!short.length) return p;
      if (isLeft(p)) return { ...p, aliases: p.aliases!.filter((a) => !short.includes(a)) };
      if (p.size === 'site') {
        const town = placesAround(p, places).find((o) => hasName(o.name));
        // A story set on Arrakis names it in every chapter, which says nothing about one house there.
        if (!town || occupied.has(p) || (isPlaceNamed(town) && rank(town) >= PLACE_SIZES.indexOf('settlement'))) return p;
        return { ...p, aliases: p.aliases!.filter((a) => !short.includes(a)) };
      }
      const building = placesAround(p, places).find((o) => o.size !== 'room');
      if (!building || occupied.has(p)) return p;
      // There are many safe rooms on one floor of a dungeon.
      if (!isLevel(building.name) && (occupied.has(building) || isPlaceNamed(building))) return p;
      return { ...p, aliases: p.aliases!.filter((a) => !short.includes(a)) };
    }),
  };
}

const TOOK_OFF = '(?:(?:had |slowly |finally )?(?:blasted|lifted|took|rocketed|pushed|cast) off|launched|undocked|set sail|(?:pulled|sailed|slid|moved) (?:away|out)|rose into|got under way|left (?:the )?(?:dock|port|harbou?r|station|orbit|ground))';
/**
 * Take ships that have left out of port. The text says when one arrives, but seldom that it isn't there
 * any more. When people are aboard, nobody is ashore, and the chapter (`placed`) doesn't put the ship
 * there again, it is under way. Call before `finishStops`, with everyone in the chapter.
 */
export function setSail(r: AnalysisResult, present: Set<string>, placed: Set<string>, text = ''): AnalysisResult {
  const places = (r.locations ?? []).map((p) => ({ ...p }));
  const visited = r.characters.filter((c) => present.has(c.name))
    .flatMap((c) => [...(c.stops ?? []), c.currentLocation])
    .flatMap((at) => findPlace(places, at) ?? []);
  let left = false;
  const told = text && narration(text);
  /** "The Roci blasted off of Ganymede": said of this ship, and everybody who was ashore has come aboard. */
  const tookOff = (ship: LocationInfo, port: LocationInfo) => {
    const names = namesOf(ship).flatMap((n) => nameParts(n)).filter((w) => w.length > 3).map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, '')).map((w) => `${w[0].toUpperCase()}${w.slice(1, 4)}\\p{L}*`); // "the Roci" for the Rocinante
    if (!told || !names.length || !new RegExp(`(?<!\\p{L})(?:${names.join('|')})(?:['’]s \\p{L}+)? ${TOOK_OFF}`, 'u').test(told)) return false;
    const ends = r.characters.filter((c) => present.has(c.name)).flatMap((c) => { const at = findPlace(places, c.currentLocation); return at ? [[at, ...placesAround(at, places)]] : []; });
    return ends.some((a) => a.includes(ship)) && !ends.some((a) => a.includes(port) && !a.includes(ship));
  };
  for (let again = true; again;) {
    again = false;
    for (const ship of places) {
      const port = ship.moves && !ship.placedByReader ? findPlace(places, ship.parentLocation) : undefined;
      if (!port || (placed.has(key(ship.name)) && !tookOff(ship, port))) continue;
      const around = visited.map((at) => [at, ...placesAround(at, places)]);
      if (!around.some((a) => a.includes(ship)) || (around.some((a) => a.includes(port) && !a.includes(ship)) && !tookOff(ship, port))) continue;
      delete ship.parentLocation;
      delete ship.parentQuote;
      // A ship aboard a station that also leaves is looked at again.
      left = again = true;
    }
  }
  return left ? { ...r, locations: places } : r;
}

/** Forget last chapter's stops before a new one is analyzed. */
export const clearStops = (r: AnalysisResult): AnalysisResult => ({ ...r, characters: r.characters.map(({ stops: _, ...c }) => c) });

/** End each list of stops at the person's current place, without repeats, and drop it if they stayed put. */
export function finishStops(r: AnalysisResult): AnalysisResult {
  return {
    ...r,
    characters: r.characters.map(({ stops, ...c }) => {
      const path = [...(stops ?? []), ...(stops?.length && isRealPlace(c.currentLocation) ? [c.currentLocation] : [])]
        .filter((s, i, all) => i === 0 || key(s) !== key(all[i - 1]));
      return path.length > 1 ? { ...c, stops: path } : c;
    }),
  };
}

/** Change a place's name wherever a character is recorded there; `undefined` removes it. */
export function renameWhereabouts(c: Character, rename: (name: string) => string | undefined): Character {
  const stops = c.stops?.map(rename).filter((s): s is string => !!s).filter((s, i, all) => i === 0 || s !== all[i - 1]);
  const { stops: _, ...rest } = c;
  return {
    ...rest,
    currentLocation: c.currentLocation ? rename(c.currentLocation) ?? 'Unknown' : c.currentLocation,
    ...(stops && stops.length > 1 && { stops }),
  };
}

/** The biggest building a place is in: the ship of a cabin, or the place itself. */
const buildingOf = (p: LocationInfo, places: LocationInfo[]) => [p, ...placesAround(p, places)].filter((o) => o.size === 'room' || o.size === 'site').pop() ?? p;

const wordsOf = (name: string) => key(name).replace(/['’]s\b/g, '').split(/[^\p{L}\p{N}']+/u).filter(Boolean);
/** Says what sort of place it is, not which. */
const PLAIN_ROOM = /^(?:rooms?|areas?|sections?|sector|spaces?|places?|sites?|main|near|outside|inside|above|below|behind|beneath|unnamed|small|large|with|from)$/;
/**
 * The places a chapter can be about: those it names, and those its people were in when it began, with
 * what they are inside and the rooms of those buildings. Someone not seen in the `recent` chapters may
 * be anywhere by now, so their last place doesn't count.
 */
export function relevantPlaces(r: Pick<AnalysisResult, 'characters' | 'locations'>, text: string, recent?: string[]): Set<LocationInfo> {
  const places = r.locations ?? [];
  const haystack = ` ${key(text).replace(/[^\p{L}\p{N}']+/gu, ' ')} `;
  const inText = capitalizedWords(text);
  const initials = (name: string) => (name.match(/\p{Lu}[\p{L}'’]*(?:\s+\p{Lu}[\p{L}'’]*)+/gu) ?? []).map((run) => run.split(/\s+/).map((w) => w[0]).join('').toLowerCase());
  const says = (name: string) => {
    const n = key(name).replace(/[^\p{L}\p{N}']+/gu, ' ').trim();
    if (n.length > 2 && haystack.includes(` ${n}`)) return true;
    // By part of its name, or its initials: "the Hague" and "the UN" for the "United Nations complex in the Hague".
    return nameParts(name).some((w) => inText.has(w)) || initials(name).some((w) => inText.has(w));
  };
  const isHere = (c: Character) => [c.name, ...(c.aliases ?? [])].some((n) => nameParts(n).some((w) => inText.has(w)));
  const isLeft = leftBehind(r, text);
  /**
   * Whether the chapter has the words that set a place apart from what it is in. Names of rooms begin with their
   * planet's, so "Ganymede" alone once offered every place there, and a hospital became the lab two chapters before.
   */
  const isMeant = (name: string, p: LocationInfo) => {
    const theirs = new Set(placesAround(p, places).flatMap((o) => wordsOf(o.name)));
    // A name of its own is enough: "the UN" for the United Nations complex.
    if (nameParts(name).some((w) => !theirs.has(w) && inText.has(w)) || initials(name).some((w) => inText.has(w))) return true;
    return wordsOf(name).filter((w) => w.length > 3 && !theirs.has(w) && !PLAIN_ROOM.test(w)).every((w) => haystack.includes(` ${w.replace(/(?:ies|es|s|y)$/, '')}`));
  };
  const start = [
    ...places.filter((p) => namesOf(p).some((n) => says(n) && isMeant(n, p))),
    ...r.characters.filter((c) => isHere(c) && (!recent || recent.includes(c.lastSeen))).flatMap((c) => findPlace(places, c.currentLocation) ?? []),
  ].filter((p) => !isLeft(p) || levelOf(p, places) === p);
  const buildings = new Set(start.map((p) => buildingOf(p, places)).filter((b) => b.size === 'site' || b.size === 'room'));
  const rooms = places.filter((p) => p.size === 'room' && buildings.has(buildingOf(p, places)));
  return new Set([...start, ...start.flatMap((p) => placesAround(p, places)), ...rooms]);
}

/**
 * Known places for the prompt, one a line. Only those the chapter can be about: offered every place of a
 * series, a model puts "a chamber" in a cave from the book before.
 */
export function formatPlaces(known: Pick<AnalysisResult, 'characters' | 'locations'>, text: string, charBudget: number, recent?: string[]): string {
  const lines: string[] = [];
  let used = 0;
  for (const p of relevantPlaces(known, text, recent)) {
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

/** "With Frodo" or "near the inn" says who or what is close, not which place it is. */
const VAGUE = /^(with|in|on|at|inside|aboard|under|among|somewhere|between)\b/i;

/**
 * Places where people are but that the model left off its list, as it often does with
 * someone's house or the rooms of a castle. Once listed, a later chapter can say more.
 */
export function addWhereabouts(places: LocationInfo[], known: LocationInfo[], people: Character[], text: string): { places: LocationInfo[]; people: Character[] } {
  const result = [...places];
  const inText = capitalizedWords(text);
  const plainText = ` ${key(text).replace(/[^\p{L}\p{N}']+/gu, ' ')} `;
  const says = (name: string) => plainText.includes(` ${key(name).replace(/[^\p{L}\p{N}']+/gu, ' ').trim()} `);
  /** The listed place a name stands for, or nothing. */
  const listed = (name: string | undefined) => { const all = [...result, ...known]; return findPlace(all, linkCharacters([{ currentLocation: name } as Character], all)[0].currentLocation); };
  const isUsable = (at: string | undefined): at is string => isRealPlace(at) && !VAGUE.test(at) && !ELSEWHERE.test(at) && !/[,;(]/.test(at) && at.split(/\s+/).length <= 5;

  const moved = people.map((c) => {
    const renamed = new Map<string, string>();
    // The building they were last known to be in, for the rooms that follow.
    let around: LocationInfo | undefined;
    for (const at of [...(c.stops ?? []), c.currentLocation].map((s) => s?.trim())) {
      const place = listed(at);
      // "The dungeons" are those of the castle they are in, not of another one.
      const isElsewhere = place?.size === 'room' && !!at && !nameParts(at).length && !!around && !!place.parentLocation && key(place.parentLocation) !== key(around.name)
        && !placesAround(place, [...result, ...known]).includes(around);
      if (place && !isElsewhere) { if (place.size !== 'room') around = place; continue; }
      if (!isUsable(at)) continue;
      const parts = nameParts(at);
      if (parts.length ? parts.every((w) => inText.has(w)) : ROOM_WORD.test(at) && says(at) && around) {
        // A room without a name of its own is only a place as part of its building.
        let building = around;
        for (const seen = new Set<LocationInfo>(); building && OUTDOORS.test(`${building.name} ${building.kind ?? ''}`) && !seen.has(building);) { seen.add(building); building = findPlace([...result, ...known], building.parentLocation); }
        const isRoom = ROOM_WORD.test(at) && !!building && ['site', 'settlement'].includes(building.size ?? '');
        if (!parts.length && !isRoom) continue;
        const plain = at.replace(/^the /i, '');
        const name = parts.length ? at : `${building!.name.replace(/^the /i, '')} ${plain}`;
        if (!parts.length) renamed.set(key(at), name);
        if (!findPlace(result, name)) result.push({ name, description: '', ...(!parts.length && { aliases: [plain] }), ...(isRoom && { size: 'room' as const, parentLocation: building!.name }) });
      }
    }
    return renamed.size ? renameWhereabouts(c, (at) => renamed.get(key(at)) ?? at) : c;
  });
  return { places: result, people: moved };
}

/**
 * Models sometimes take a chapter's title for a place: "5 Winternight". Only numbered ones
 * are certain to be a mistake, since many chapters are named after a real place. Returns the
 * place around each one, for the people in it.
 */
export function dropTitles(places: LocationInfo[], title: string): { places: LocationInfo[]; around: Map<string, string | undefined> } {
  const around = new Map<string, string | undefined>();
  if (/^\s*(\d|chapter\b)/i.test(title)) around.set(key(title), places.find((p) => key(p.name) === key(title))?.parentLocation);
  if (!around.size) return { places, around };
  return {
    places: places.filter((p) => !around.has(key(p.name)))
      .map((p) => (p.parentLocation && around.has(key(p.parentLocation)) ? { ...p, parentLocation: around.get(key(p.parentLocation)) } : p)),
    around,
  };
}
