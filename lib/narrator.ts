/**
 * Books told by someone who says "I". The narrator is in every scene and hardly ever named, so rules that
 * look for names in the text would leave them out. The model marks who it is (`narrator`), chapter by
 * chapter, since some books change narrators.
 */

import type { Character } from '@/types';
import { nameParts } from './names';

/** Things a narrator does. Characters who think "I must not fear" in someone else's story don't "nod" or "walk". */
const DOES = /\bI (?:said|asked|answered|replied|told|nodded|shook|looked|turned|smiled|laughed|frowned|shrugged|glanced|stared|sat|stood|walked|ran|stepped|went|came|took|gave|held|pulled|pushed|lifted|raised|reached|grabbed|drew|put|felt|saw|heard|watched|leaned|followed|opened|closed|found|waited|woke|slept|got)\b/g;

/** Whether the text is told in the first person: the narrator acts, outside of what people say. */
export function isFirstPerson(text: string): boolean {
  // A quotation that isn't closed goes on to the end of its paragraph.
  const told = text.split(/\n\s*\n/).map((p) => p.replace(/[“"][^”"]*(?:[”"]|$)/g, ' ')).join('\n');
  const words = told.split(/\s+/).length;
  const does = told.match(DOES)?.length ?? 0;
  return does >= 4 && (does * 1000) / words >= 2.5;
}

export const NARRATOR = 'Narrator';
const isPlaceholder = (name: string) => /^(the )?(unnamed )?narrator$/i.test(name.trim());

/** The marked narrator of a first-person text, if the reply has one. A mark in any other text is a mistake. */
export const narratorOf = (people: Character[]): Character | undefined => people.find((c) => c.narrator) ?? people.find((c) => isPlaceholder(c.name));

/** Once a narrator gets a name, use it for the "Narrator" of earlier chapters, unless that was someone else. */
export function nameNarrator<T extends { characters: Character[]; arcs?: Array<{ characters: string[] }> }>(known: T, narrator: Character | undefined): T {
  if (!narrator || isPlaceholder(narrator.name) || !nameParts(narrator.name).length) return known;
  const same = (a: string) => a.toLowerCase() === narrator.name.toLowerCase();
  if (!known.characters.some((c) => isPlaceholder(c.name)) || known.characters.some((c) => same(c.name))) return known;
  const rename = (n: string) => (isPlaceholder(n) ? narrator.name : n);
  return {
    ...known,
    characters: known.characters.map((c) => ({ ...c, name: rename(c.name), relationships: c.relationships?.map((r) => ({ ...r, character: rename(r.character) })) })),
    ...(known.arcs && { arcs: known.arcs.map((a) => ({ ...a, characters: a.characters.map(rename) })) }),
  };
}
