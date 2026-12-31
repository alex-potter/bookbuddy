const LOWERCASE_WORDS = new Set([
  'a', 'an', 'the', 'and', 'but', 'or', 'for', 'nor',
  'on', 'at', 'to', 'by', 'in', 'of', 'up', 'as', 'vs', 'via',
]);

const ROMAN = /^(?=[ivxlc])(?:c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/;

export function normalizeTitle(raw: string): string {
  const t = raw.trim();
  // A book that only numbers its chapters. "1984" is a title.
  if (/^\d{1,3}$/.test(t)) return `Chapter ${t}`;
  const letters = t.replace(/[^a-zA-Z]/g, '');
  if (letters.length === 0) return t;
  const upperRatio = (letters.match(/[A-Z]/g) ?? []).length / letters.length;
  if (upperRatio < 0.5) return t;
  // \p{L} and not \w, or "KHAZAD-DÛM" would lose its accented letter's place.
  return t.toLowerCase().replace(/[\p{L}\p{N}_]+(?:['’][\p{L}]+)*/gu, (word, offset) => {
    if (ROMAN.test(word)) return word.toUpperCase();
    const opens = offset === 0 || /[:.–—]\s*$/.test(t.slice(0, offset));
    if (!opens && LOWERCASE_WORDS.has(word)) return word;
    return word.charAt(0).toUpperCase() + word.slice(1);
  });
}

/**
 * A short way to refer to a chapter: "Strider" for "Chapter 10: STRIDER". Books
 * restart their numbering and have unnumbered sections, so our own count would
 * disagree with the page.
 */
export function shortTitle(raw: string): string {
  const title = normalizeTitle(raw);
  return title.replace(/^(chapter|ch\.)\s+([\divxlc]+|[a-z]+)\s*[:.–—-]\s*(?=\S)/i, '').replace(/^\d{1,3}\s*[.:)]\s*(?=\S)/, '');
}
