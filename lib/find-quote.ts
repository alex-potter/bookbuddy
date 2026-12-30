/** Lowercase words only, so quotes match despite punctuation and quote-mark differences. */
export function words(text: string): string {
  return text.toLowerCase().replace(/[’‘']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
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
