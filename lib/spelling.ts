/**
 * A model now and then writes a name slightly wrong: "Rocinante gallery" for the galley, "Amirlyn" for the Amyrlin.
 * It then counts as another place. The chapter knows how it is spelled.
 */

import type { Character, LocationInfo } from '@/types';
import { levenshtein } from './ai-shared';

const WORD = /[\p{L}][\p{L}'’-]{4,}/gu;
const plain = (w: string) => w.toLowerCase().replace(/[’‘]/g, "'").replace(/'s$/, '');
const letters = (w: string) => [...w].sort().join('');
/** One letter more, less or other, or the same letters in another order. "Tower" and "toward" are two words. */
const isSlip = (a: string, b: string) => a[0] === b[0] && (levenshtein(a, b) === 1 || (a.length > 5 && letters(a) === letters(b) && levenshtein(a, b) === 2));
/** As often as this, the chapter means it. */
const OFTEN = 3;

/** Corrects the words of new names that the text never uses, but nearly does. `known` names stay as they are. */
export function spellAsIn(text: string, known: string[]): (name: string) => string {
  const counts = new Map<string, number>();
  for (const [w] of text.matchAll(WORD)) counts.set(plain(w), (counts.get(plain(w)) ?? 0) + 1);
  const isKnown = new Set(known.map(plain)), knownWords = new Set(known.flatMap((n) => [...n.matchAll(WORD)].map(([w]) => plain(w))));
  return (name) => (isKnown.has(plain(name)) ? name : name.replace(WORD, (word) => {
    const w = plain(word);
    // "Hallways" when the text has one hallway isn't a slip.
    if (counts.has(w) || knownWords.has(w) || counts.has(`${w}s`) || counts.has(w.replace(/e?s$/, ''))) return word;
    // Known places say how their words are spelled, too: the chapter may name the galley only once.
    const meant = [...new Set([...[...counts].filter(([, n]) => n >= OFTEN).map(([x]) => x), ...knownWords])].filter((x) => isSlip(w, x));
    if (meant.length !== 1) return word;
    const [right] = meant;
    return (/^\p{Lu}/u.test(word) ? right[0].toUpperCase() + right.slice(1) : right) + (/['’]s$/.exec(word)?.[0] ?? '');
  }));
}

/** The same for the places of a reply, and wherever its people are. */
export function spellPlaces<T extends { updatedLocations?: LocationInfo[]; updatedCharacters?: Character[] }>(reply: T, known: LocationInfo[], text: string): T {
  const fix = spellAsIn(text, known.flatMap((p) => [p.name, ...(p.aliases ?? [])]));
  return {
    ...reply,
    ...(reply.updatedLocations && { updatedLocations: reply.updatedLocations.map((p) => (p?.name ? { ...p, name: fix(p.name), ...(p.parentLocation && { parentLocation: fix(p.parentLocation) }) } : p)) }),
    ...(reply.updatedCharacters && { updatedCharacters: reply.updatedCharacters.map((c) => ({ ...c, ...(c.currentLocation && { currentLocation: fix(c.currentLocation) }), ...(c.stops && { stops: c.stops.map((s) => (typeof s === 'string' ? fix(s) : s)) }) })) }),
  };
}
