import { levenshtein } from './ai-shared';

const wordsOf = (s: string) => s.normalize('NFD').replace(/\p{M}|['’]/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * Books with every word of the search in their text, the last word perhaps still being typed. Without any, a slip
 * per word is allowed ("calibans wor", "tolkein"), since people type this on a phone with one hand.
 */
export function findBooks<T>(query: string, books: T[], textOf: (book: T) => string): T[] {
  const asked = wordsOf(query).filter((w, _, all) => all.length === 1 || !['the', 'a', 'an', 'of', 'by'].includes(w));
  if (!asked.length) return books;
  const texts = books.map((b) => wordsOf(textOf(b)));
  const matching = (fits: (asked: string, word: string) => boolean) => books.filter((_, i) => asked.every((a) => texts[i].some((w) => fits(a, w))));
  const exact = matching((a, w) => w.startsWith(a));
  // Two swapped letters count as two changes.
  return exact.length ? exact : matching((a, w) => w.startsWith(a) || (a.length > 2 && a[0] === w[0] && levenshtein(a, w) <= (a.length > 5 ? 2 : 1)));
}
