/** Lowercase words only, so quotes match despite punctuation and quote-mark differences. */
export function words(text: string): string {
  return text.toLowerCase().replace(/[’‘']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const COMMON = new Set('the and that this with from into onto then than they them their there were was had has have his her him she for you your are not but its out all one who which when where what been would could said'.split(' '));

/**
 * Whether the text has a passage much like the quote: most of its telling words, close together.
 * Models quote from memory, and run sentences together.
 */
export function hasPassageLike(text: string, quote: string): boolean {
  const telling = (s: string) => words(s).split(' ').filter((w) => w.length > 2 && !COMMON.has(w));
  const wanted = new Set(telling(quote));
  if (wanted.size < 3) return false;
  const all = telling(text), reach = wanted.size * 2 + 4, need = Math.ceil(wanted.size * 0.7);
  const inReach = new Map<string, number>();
  for (let i = 0; i < all.length; i++) {
    if (wanted.has(all[i])) inReach.set(all[i], (inReach.get(all[i]) ?? 0) + 1);
    const old = all[i - reach];
    if (old && wanted.has(old)) { const n = inReach.get(old)! - 1; if (n) inReach.set(old, n); else inReach.delete(old); }
    if (inReach.size >= need) return true;
  }
  return false;
}

/** Index of the paragraph containing the quote, or -1. A quote may skip text with "...". */
export function findQuote(paragraphs: string[], quote: string): number {
  const parts = quote.split(/\.\.\.|…/).map(words).filter((p) => p.split(' ').length >= 2);
  if (parts.length === 0) return -1;
  return paragraphs.findIndex((p) => {
    const text = ` ${words(p)} `;
    return parts.every((part) => text.includes(` ${part} `));
  });
}
