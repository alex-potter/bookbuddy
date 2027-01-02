/**
 * A second look at a death. A model takes "shot in the head" at the end of a chapter for one, and then someone
 * is dead on the map who wakes up two chapters later. It is rare for someone the reader knows to die, so it is
 * worth a request that asks nothing else.
 */

import type { AnalysisResult, Character } from '@/types';
import { findQuote } from './find-quote';
import { actors } from './missing-people';
import { nameParts } from './names';

export type Fate = 'dead' | 'alive' | 'unclear';

/**
 * The same person before this chapter. By name: father and son are both "my Lord", and through that a duke
 * long dead was taken for his living son, and asked about until an answer brought him back.
 */
function asKnown(c: Character, known: Character[]): Character | undefined {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  return known.find((k) => same(k.name, c.name)) ?? known.find((k) => c.aliases?.some((a) => same(a, k.name)) || k.aliases?.some((a) => same(a, c.name)));
}

/** People the reader knew alive, who are dead after this chapter. Minor ones aren't worth asking about. */
export function newlyDead(before: AnalysisResult | null, after: AnalysisResult): Character[] {
  return after.characters.filter((c) => {
    const was = c.status === 'dead' && c.importance !== 'minor' ? asKnown(c, before?.characters ?? []) : undefined;
    return !!was && was.status !== 'dead';
  });
}

const GONE = '(?:dead|slain|killed|murdered|assassinated)';
/** "Rabban, too, is dead", "the body of the old Baron", "I've killed our grandfather, the old Baron". */
const reports = (name: string) => [
  new RegExp(`(?<![\\p{L}])${name},?(?: too,)? (?:is|was|lay|had been|has been) (?:\\p{L}+ )?${GONE}(?![\\p{L}])`, 'u'),
  new RegExp(`(?<![\\p{L}])${name} (?:died|has died|had died|has fallen)(?![\\p{L}])`, 'u'),
  new RegExp(`(?<![\\p{L}])(?:body|corpse) of (?:the |our |old |late |Lord |Lady |Duke |Captain |Dr\\.? )*${name}(?![\\p{L}])`, 'u'),
  new RegExp(`(?<![\\p{L}])${name}['’]s (?:dead body|corpse|death)(?![\\p{L}])`, 'u'),
  new RegExp(`(?<![\\p{L}])(?:killed|murdered|slew|assassinated) (?:[\\p{L}]+,? ){0,5}${name}(?![\\p{L}])`, 'u'),
];

/**
 * People still listed as living although the chapter speaks of their death. A model forgets those who die out of
 * sight: the Baron was "stabbed and poisoned" in one chapter and his body found in the next, and he stayed alive.
 * Words like these are also said in threats and in fear, so it takes the second look to tell.
 */
export function reportedDead(after: AnalysisResult, text: string): Character[] {
  const owners = new Map<string, number>();
  const partsOf = (c: Character) => new Set([c.name, ...(c.aliases ?? [])].flatMap((n) => nameParts(n)).concat(c.aliases?.filter((a) => /^\p{Lu}\p{L}{3,}$/u.test(a)) ?? []).map((w) => w.toLowerCase()));
  for (const c of after.characters) for (const w of partsOf(c)) owners.set(w, (owners.get(w) ?? 0) + 1);
  return after.characters.filter((c) => {
    if (c.status === 'dead' || c.importance === 'minor') return false;
    // A surname that several share says nothing about which of them it was.
    const own = [...partsOf(c)].filter((w) => owners.get(w) === 1).map((w) => w.replace(/[^\p{L}\p{N}'’-]/gu, ''));
    return own.some((w) => { const name = `${w[0]?.toUpperCase()}${w.slice(1)}`; return w.length > 1 && text.includes(name) && reports(name).some((r) => r.test(text)); });
  });
}

/** Doing and saying this much isn't a mention or a memory. */
const LIVELY = 8;

/**
 * The chapter after a cliffhanger tells by what people do, and seldom says "she was alive". The model then copies
 * "uncertain" from chapter to chapter, for somebody who gives orders on every page.
 */
export function wokenUp(before: AnalysisResult | null, after: AnalysisResult, text: string): AnalysisResult {
  const unsure = after.characters.filter((c) => c.status === 'uncertain' && asKnown(c, before?.characters ?? [])?.status === 'uncertain');
  if (!unsure.length) return after;
  const acting = actors(text), owners = new Map<string, number>();
  for (const c of after.characters) for (const w of new Set([c.name, ...(c.aliases ?? [])].flatMap(nameParts))) owners.set(w, (owners.get(w) ?? 0) + 1);
  const awake = new Set(unsure.filter((c) => [...new Set([c.name, ...(c.aliases ?? [])].flatMap(nameParts))].reduce((n, w) => n + (owners.get(w) === 1 ? acting.get(w)?.acts ?? 0 : 0), 0) >= LIVELY).map((c) => c.name));
  return awake.size ? { ...after, characters: after.characters.map((c) => (awake.has(c.name) ? { ...c, status: 'alive' as const } : c)) } : after;
}

/** `reported`: some are only said to have died, and in a vision of another life everybody can. */
export const deathPrompt = (people: Character[], text: string, reported = false) => `${text}

=== END OF THE CHAPTER ===

By the end of the chapter above, are these people dead?
${people.map((c) => `- ${c.name}${c.aliases?.length ? ` (also ${c.aliases.slice(0, 4).join(', ')})` : ''}`).join('\n')}

- "quote": the words from the chapter that show best what became of them, copied exactly.
- "fate": "dead" if the chapter shows or says that they died. "alive" if they are still living at the end. "unclear" if they are hurt, unconscious or missing, or somebody only thinks or fears that they are dead.${reported ? ' Also "unclear" if it happens in a dream, a vision, a test or another possible life, and not in the real world of the story.' : ''}
Use only this chapter, not what you know about the book.
Return ONLY JSON: {"fates": [{"name": "...", "quote": "...", "fate": "dead"}]}`;

const DEATH = /\b(dead|die[ds]?|dying|deaths?|deadly|kill\w*|corpses?|slain|murder\w*|lifeless|behead\w*|decapitat\w*|execut\w*|funeral|buried|perished|no pulse|last breath|stopped breathing)\b/i;
/** As above, and what is left of them. */
const DEATH_WORDS = new RegExp(`${DEATH.source}|\\b(body|fallen)\\b`, 'i');
/** The end of a chapter, in characters: some 200 words. */
const CLOSE = 1200;

/** A chapter that ends as somebody is struck down is a cliffhanger, whatever the model makes of it. */
function isCliffhanger(quote: string, text: string): boolean {
  if (DEATH.test(quote)) return false;
  const at = text.length - CLOSE, end = [text.slice(Math.max(0, at))];
  return findQuote(end, quote) >= 0;
}

/** People who are dead after all. Takes a plain "dead", with words from the chapter that say so. */
export function applyReports(result: AnalysisResult, asked: Character[], fates: Array<{ name?: string; fate?: string; quote?: string }> | undefined, text: string): AnalysisResult {
  if (!Array.isArray(fates)) return result;
  const dead = new Set(asked.filter((c) => fates.some((f) => typeof f?.name === 'string' && typeof f.quote === 'string' && f.fate === 'dead' && DEATH_WORDS.test(f.quote) && findQuote([text], f.quote) >= 0
    && [c.name, ...(c.aliases ?? [])].some((n) => n.toLowerCase() === f.name!.toLowerCase()))).map((c) => c.name));
  return dead.size ? { ...result, characters: result.characters.map((c) => (dead.has(c.name) ? { ...c, status: 'dead' as const } : c)) } : result;
}

/** Corrected statuses. Without an answer about someone, what the chapter's analysis said stands. */
export function applyFates(result: AnalysisResult, asked: Character[], fates: Array<{ name?: string; fate?: string; quote?: string }> | undefined, before: AnalysisResult | null, text = ''): AnalysisResult {
  if (!Array.isArray(fates)) return result;
  const names = (c: Character) => [c.name, ...(c.aliases ?? [])].map((n) => n.toLowerCase());
  const fateOf = (c: Character) => fates.find((f) => typeof f?.name === 'string' && names(c).includes(f.name.toLowerCase()));
  const wrong = new Map(asked.flatMap((c) => {
    const answer = fateOf(c), fate = answer?.fate === 'dead' && answer.quote && isCliffhanger(answer.quote, text) ? 'unclear' : answer?.fate;
    if (fate !== 'alive' && fate !== 'unclear') return [];
    const was = asKnown(c, before?.characters ?? [])?.status;
    return [[c.name, fate === 'alive' ? 'alive' : was === 'unknown' ? 'unknown' : 'uncertain'] as const];
  }));
  return wrong.size ? { ...result, characters: result.characters.map((c) => (wrong.has(c.name) ? { ...c, status: wrong.get(c.name)! } : c)) } : result;
}
