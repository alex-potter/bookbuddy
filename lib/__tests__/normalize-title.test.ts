import { describe, expect, it } from 'vitest';
import { numberRepeats } from '../epub-parser';
import { normalizeTitle, shortTitle } from '../normalize-title';

describe('chapter titles', () => {
  it('calms down capitals, keeping numerals, accents and possessives', () => {
    expect(normalizeTitle('Chapter 5: THE BRIDGE OF KHAZAD-DÛM')).toBe('Chapter 5: The Bridge of Khazad-Dûm');
    expect(normalizeTitle('BRAN IV')).toBe('Bran IV');
    expect(['3', '1984'].map(normalizeTitle)).toEqual(['Chapter 3', '1984']);
    expect(normalizeTitle('THE KING’S ROAD')).toBe('The King’s Road');
    expect(shortTitle('Chapter 10: STRIDER')).toBe('Strider');
  });

  it('numbers chapters that share a title, separately in each book', () => {
    const chapters = [['Bran', 0], ['Jon', 0], ['Bran', 0], ['Bran', 1], ['Chapter 1', 0], ['Chapter 1', 0]].map(([title, bookIndex]) => ({ title: title as string, bookIndex: bookIndex as number }));
    numberRepeats(chapters);
    expect(chapters.map((c) => c.title)).toEqual(['Bran I', 'Jon', 'Bran II', 'Bran', 'Chapter 1 (1)', 'Chapter 1 (2)']);
  });
});
