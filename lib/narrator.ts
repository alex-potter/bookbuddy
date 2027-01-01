/**
 * Books told by someone who says "I". The narrator is in every scene and hardly ever named, so rules that
 * look for names in the text would leave them out. The model marks who it is (`narrator`), chapter by
 * chapter, since some books change narrators.
 */

import type { Character } from '@/types';
import { actors } from './missing-people';
import { countCapitalized, nameParts } from './names';

/** A narrator tells in the past: "I walked", "I was". Characters who think in someone else's story do it in the present: "I must not fear". */
const TELLS = /\bI (?:\p{Ll}{2,}ed|was|wasn['’]t|had|hadn['’]t|did|didn['’]t|could|couldn['’]t|said|told|shook|sat|stood|ran|went|came|took|gave|held|drew|put|felt|saw|heard|found|woke|slept|got|knew|thought|made|left|began|spoke|kept|let|caught|fell|threw|rose|led|met|brought|spent|read)(?![\p{L}])/gu;

/** Or in the present, as many newer books do: "I open my eyes". Without "I think" and "I know", which are thoughts in any book. */
const TELLS_NOW = /\bI (?:(?:just|slowly|quickly|then|finally|still|almost|suddenly|carefully) )?(?:open|close|shut|walk|run|turn|look|glance|stare|watch|see|hear|smell|say|ask|tell|answer|reply|whisper|shout|step|climb|reach|grab|take|pull|push|lift|drop|hold|sit|stand|lean|lie|kneel|nod|shake|shrug|smile|laugh|sigh|swallow|breathe|follow|head|move|cross|enter|leave|stop|start|begin|wake|get|put|set|pick|point|press|slide|slip|wait|listen|notice|check|touch|kiss|eat|drink|drive|stumble|crawl|race|rush|arrive|find|manage|try|feel)\b/g;

/** The text without what people say. A quotation that isn't closed goes on to the end of its paragraph. British books use ‘single’ marks. */
const withoutSpeech = (text: string) => text.split(/\n\s*\n/).map((p) => p.replace(/[“"][^”"]*(?:[”"]|$)/g, ' ').replace(/(^|[\s—–(])‘(?:[^’]|’(?=\p{L}))*(?:’|$)/gu, '$1')).join('\n');

/** How often in 1000 words. In 12 series, chapters told by "I" had 8 to 70 and nearly all others less than 4. */
const LEAST = 7;
/** The same for the present: 14 to 20 in a book told that way, and at most 3 in 2900 chapters of others. */
const LEAST_NOW = 6;

/** Whether the text is told in the first person: the narrator acts, outside of what people say. */
export function isFirstPerson(text: string): boolean {
  const told = withoutSpeech(text);
  const words = told.split(/\s+/).length;
  const tells = told.match(TELLS)?.length ?? 0;
  const now = told.match(TELLS_NOW)?.length ?? 0;
  return (tells >= 4 && (tells * 1000) / words >= LEAST) || (now >= 4 && (now * 1000) / words >= LEAST_NOW);
}

export const NARRATOR = 'Narrator';
const isPlaceholder = (name: string) => /^(the )?(unnamed )?narrator$/i.test(name.trim());

/** Chapter headings, and the odd "said I, Jim Hawkins". */
const RARELY = 2;

/**
 * The narrator of a first-person text, if the reply lists them. Models often forget the mark, and asking
 * costs a request, but one main character whom the telling hardly names and never has do anything can only
 * be the narrator: "Landers nodded", but never "Bob nodded". With any doubt it's better to ask, because
 * whoever is taken for the narrator counts as being in the scene.
 */
export function narratorOf(people: Character[], text = ''): Character | undefined {
  const marked = people.find((c) => c.narrator) ?? people.find((c) => isPlaceholder(c.name));
  if (marked || !text) return marked;
  const told = withoutSpeech(text), acting = actors(told), named = countCapitalized(told);
  const silent = people.filter((c) => {
    const parts = nameParts(c.name);
    return c.importance === 'main' && parts.length > 0 && !parts.some((w) => acting.has(w) || (named.get(w) ?? 0) > RARELY);
  });
  return silent.length === 1 ? silent[0] : undefined;
}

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
