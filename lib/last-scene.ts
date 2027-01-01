/**
 * A second look at who is where when a chapter ends. A model follows the main character through a long chapter
 * and leaves others where they were first seen: Bobbie outside on Io, though she has the last word in the airlock.
 * Code can tell that somebody in the last scene is listed apart from the rest. Most of them really are, on a radio
 * or in the next room, so it takes a question to know.
 */

import type { AnalysisResult, Character, LocationInfo } from '@/types';
import { actors } from './missing-people';
import { nameParts } from './names';
import { findPlace, isRealPlace, placeKey, placesAround, stopsOf } from './place-tree';

export type Seen = { name?: string; quote?: string; how?: string; place?: string };

const around = (name: string | undefined, places: LocationInfo[]) => { const at = findPlace(places, name); return at ? [at, ...placesAround(at, places)] : []; };
/** In one place, or one of them in a room of it. */
const isTogether = (a: Character, b: Character, places: LocationInfo[]) => {
  const [x, y] = [around(a.currentLocation, places), around(b.currentLocation, places)];
  return x.length && y.length ? x.includes(y[0]) || y.includes(x[0]) : placeKey(a.currentLocation ?? '') === placeKey(b.currentLocation ?? '');
};

/** Who speaks or acts in the last scene, if any of them is listed in a place of their own. `present`: who is in the chapter. */
export function apartAtTheEnd(after: AnalysisResult, present: Set<string>, text: string): Character[] {
  const acting = actors(text.slice(-Math.max(1500, Math.min(3500, Math.round(text.length * 0.12)))));
  const people = after.characters.filter((c) => present.has(c.name) && c.status !== 'dead');
  const partsOf = (c: Character) => new Set([c.name, ...(c.aliases ?? [])].flatMap(nameParts));
  const owners = new Map<string, number>();
  for (const c of people) for (const w of partsOf(c)) owners.set(w, (owners.get(w) ?? 0) + 1);
  const scene = people.filter((c) => [...partsOf(c)].some((w) => owners.get(w) === 1 && acting.has(w)));
  if (scene.length < 2) return [];
  const places = after.locations ?? [];
  const isApart = (c: Character) => isRealPlace(c.currentLocation) && !scene.some((o) => o !== c && isTogether(c, o, places));
  return scene.some(isApart) ? scene : [];
}

export function lastScenePrompt(scene: Character[], after: AnalysisResult, present: Set<string>, text: string): string {
  const places = [...new Set(after.characters.filter((c) => present.has(c.name)).flatMap((c) => stopsOf(c)))];
  return `${text}

=== END OF THE CHAPTER ===

Where is each of these people when the chapter above ends?
${scene.map((c) => `- ${c.name}`).join('\n')}

Places in this chapter:
${places.map((p) => `- ${p}`).join('\n')}

- "quote": the last words of the chapter that show where they are, copied exactly.
- "how": "in person" if they are there in the last scene, "from elsewhere" if they are only heard over a radio, a screen or a message, or "mentioned" if they are only talked about.
- "place": where they are themselves at the end, from the list above. Someone on a radio is where they speak from. Write "Unknown" if the chapter doesn't say.
Use only this chapter, not what you know about the book.
Return ONLY JSON: {"people": [{"name": "...", "quote": "...", "how": "in person", "place": "..."}]}`;
}

/** Put people with the others of the last scene, where the answer has them together in person. */
export function joinLastScene(after: AnalysisResult, scene: Character[], answers: Seen[] | undefined): AnalysisResult {
  if (!Array.isArray(answers)) return after;
  const places = after.locations ?? [];
  const inPerson = scene.flatMap((c) => {
    const a = answers.find((x) => x?.name?.toLowerCase() === c.name.toLowerCase() && x.how === 'in person');
    const at = a && findPlace(places, a.place);
    return at ? [{ c, at }] : [];
  });
  const moved = new Map(inPerson.flatMap(({ c, at }) => {
    const now = around(c.currentLocation, places);
    // "In the house" says less than "in its garden". And they join somebody who was there all along: an answer
    // that moves the whole group somewhere else is one guess against another.
    const isNews = isRealPlace(c.currentLocation) && !now.includes(at), hasCompany = inPerson.some((o) => o.c !== c && o.at === at && around(o.c.currentLocation, places).includes(at));
    return isNews && hasCompany ? [[c.name, at.name] as const] : [];
  }));
  if (!moved.size) return after;
  return { ...after, characters: after.characters.map((c) => (moved.has(c.name) ? { ...c, stops: [...stopsOf(c), moved.get(c.name)!], currentLocation: moved.get(c.name)! } : c)) };
}
