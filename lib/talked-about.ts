/** Tells people who are in a chapter from those its characters only talk about. */

import type { Character } from '@/types';
import { areNamesakes, isSameEntity } from './ai-shared';
import { nameParts, TITLES } from './names';

/** The text without its dialogue. A speech that runs over several paragraphs opens each one and closes only the last. */
export function narration(text: string): string {
  return text.split(/\n+/).map((p) => p
    .replace(/“[^”]*(?:”|$)/g, ' ')
    .replace(/"[^"]*(?:"|$)/g, ' ')
    // In British books ’ also ends a speech, unless a letter follows: "don’t".
    .replace(/(^|[\s(\[—–-])‘(?:[^’]|’(?=\p{L}))*(?:’|$)/gu, '$1 '),
  ).join('\n');
}

/**
 * A test for whether the narrator names someone. False means the chapter only
 * mentions them in conversation, so it can't show where they are.
 */
export function namedByNarrator(text: string): (c: Pick<Character, 'name' | 'aliases'>) => boolean {
  const words = new Set((narration(text).toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}\p{N}][\p{L}\p{N}'-]*/gu) ?? []).flatMap((w) => [w, w.replace(/'s$/, ''), ...w.split('-')]));
  return (c) => [c.name, ...(c.aliases ?? [])].some((n) => {
    const parts = nameParts(n);
    if (parts.length) return parts.some((p) => words.has(p));
    // "The captain", "Jim's mother": known by a description.
    const all = n.toLowerCase().replace(/[’‘]/g, "'").split(/[^\p{L}'-]+/u).filter((w) => w.length > 2 && w !== 'the');
    return all.length > 0 && all.every((w) => words.has(w) || (TITLES.has(w) && all.length > 1));
  });
}

/**
 * Leave known people where they were if the text only talks about them. The rest
 * of what it says, such as news of a death, still counts. Returns who that was.
 */
export function keepTalkedAbout(updated: Character[], known: Character[], text: string): { characters: Character[]; talkedAbout: Set<string> } {
  const isHere = namedByNarrator(text);
  const talkedAbout = new Set<string>();
  const everyone = [...known, ...updated];
  const characters = updated.map((c) => {
    const before = known.find((k) => k.name === c.name) ?? known.find((k) => isSameEntity(k, c) && !areNamesakes(k, c, everyone));
    // Whoever is new has no earlier place to keep.
    if (!before || isHere({ name: c.name, aliases: [...(c.aliases ?? []), before.name, ...(before.aliases ?? [])] })) return c;
    talkedAbout.add(c.name);
    const news = c.status !== before.status;
    return { ...c, currentLocation: before.currentLocation, lastSeen: before.lastSeen, stops: [], recentEvents: news ? c.recentEvents : before.recentEvents };
  });
  return { characters, talkedAbout };
}
