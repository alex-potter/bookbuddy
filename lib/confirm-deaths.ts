/**
 * A second look at a death. A model takes "shot in the head" at the end of a chapter for one, and then someone
 * is dead on the map who wakes up two chapters later. It is rare for someone the reader knows to die, so it is
 * worth a request that asks nothing else.
 */

import type { AnalysisResult, Character } from '@/types';
import { findQuote } from './find-quote';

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

export const deathPrompt = (people: Character[], text: string) => `${text}

=== END OF THE CHAPTER ===

By the end of the chapter above, are these people dead?
${people.map((c) => `- ${c.name}${c.aliases?.length ? ` (also ${c.aliases.slice(0, 4).join(', ')})` : ''}`).join('\n')}

- "quote": the words from the chapter that show best what became of them, copied exactly.
- "fate": "dead" if the chapter shows or says that they died. "alive" if they are still living at the end. "unclear" if they are hurt, unconscious or missing, or somebody only thinks or fears that they are dead.
Use only this chapter, not what you know about the book.
Return ONLY JSON: {"fates": [{"name": "...", "quote": "...", "fate": "dead"}]}`;

const DEATH = /\b(dead|die[ds]?|dying|deaths?|deadly|kill\w*|corpses?|slain|murder\w*|lifeless|behead\w*|decapitat\w*|execut\w*|funeral|buried|perished|no pulse|last breath|stopped breathing)\b/i;
/** The end of a chapter, in characters: some 200 words. */
const CLOSE = 1200;

/** A chapter that ends as somebody is struck down is a cliffhanger, whatever the model makes of it. */
function isCliffhanger(quote: string, text: string): boolean {
  if (DEATH.test(quote)) return false;
  const at = text.length - CLOSE, end = [text.slice(Math.max(0, at))];
  return findQuote(end, quote) >= 0;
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
