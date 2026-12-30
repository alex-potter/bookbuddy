import { describe, expect, it } from 'vitest';
import { checkChapters, longestRun, readHeading, toNumber } from '../chapter-check';
import { chapterCandidates } from '../find-chapters';
import { extractText } from '../epub-parser';

const line = 'The boat drifted past the old stone pier while the gulls cried overhead.';
const story = (words: number) => Array.from({ length: Math.ceil(words / 13) }, () => `<p>${line}</p>`).join('\n');
const chapter = (title: string, words: number) => ({ title, text: extractText(story(words)) });
const doubts = (list: Array<{ title: string; text: string }>) => checkChapters(list).doubts;
const sizes = [2100, 3900, 2800, 5200, 3100, 2400];

describe('reading headings', () => {
  it('understands numbers however they are written', () => {
    expect(['14', 'XIV', 'fourteen', 'the Fourteenth', 'twenty-one', 'Fortieth'].map(toNumber)).toEqual([14, 14, 14, 14, 21, 40]);
    expect(['mix', 'house', '1999', 'iiii'].map(toNumber)).toEqual([undefined, undefined, undefined, undefined]);
    expect(readHeading('CHAPTER IV.—The Well')).toEqual({ word: 'chapter', n: 4, name: 'The Well' });
    expect(readHeading('II. The Red-Headed League')).toMatchObject({ n: 2, name: 'The Red-Headed League' });
    expect(readHeading('I. remember him well.')).toBeUndefined();
    expect(readHeading('One of them laughed')).toBeUndefined();
  });

  it('follows numbers through the book, not down a contents list', () => {
    const list = [1, 2, 3].map((n) => ({ n, at: n }));
    const real = [1, 2, 3].map((n) => ({ n, at: n * 1000 }));
    expect(longestRun([...list, ...real], 5000)).toEqual(real);
  });
});

describe('checkChapters', () => {
  it('accepts ordinary books, also with even chapters or named ones', () => {
    expect(doubts(sizes.map((w, i) => chapter(`Chapter ${i + 1}`, w)))).toEqual([]);
    expect(doubts([2900, 3000, 2800, 3100, 3050].map((w, i) => chapter(`${i + 1}`, w)))).toEqual([]);
    expect(doubts(['Bran I', 'Jon I', 'Bran II'].map((t, i) => chapter(t, sizes[i])))).toEqual([]);
  });

  it('notices what goes wrong', () => {
    expect(doubts([5000, 5010, 4990, 5000, 5005, 900].map((w, i) => chapter(`Section ${i + 1}`, w)))).toContain('cut-by-size');
    expect(doubts([1, 2, 5, 6, 9].map((n, i) => chapter(`Chapter ${n}`, sizes[i])))).toContain('numbers-missing');
    expect(doubts([chapter('Prologue', 2000), chapter('Chapter 1', 60_000), chapter('Chapter 2', 2500), chapter('Chapter 3', 3000)])).toContain('one-huge');
    const joined = [1, 2, 3, 4, 5, 6].map((n) => `Chapter ${n}\n\n${extractText(story(2500))}`).join('\n\n');
    expect(doubts([{ title: 'Start', text: joined }, chapter('Afterthoughts', 2000), chapter('More', 3000)])).toContain('headings-inside');
  });
});

describe('chapterCandidates', () => {
  const page = (html: string) => [{ id: 'p', href: 'p', html: `<html><body>${html}</body></html>` }];
  const found = (html: string, clue: string) => chapterCandidates(page(html)).filter((c) => c.clue === clue).map((c) => c.sections.map((s) => s.title));

  it('finds numbers and names set as ordinary text', () => {
    const names = ['Dawn', 'Noon', 'Dusk'];
    expect(found(names.map((n, i) => `<p>${['I', 'II', 'III'][i]}</p><p>${n}</p>${story(sizes[i])}`).join(''), 'numbers')).toContainEqual(['I: Dawn', 'II: Noon', 'III: Dusk']);
  });

  it('finds headings that share a style', () => {
    expect(found(['Dawn', 'Noon', 'Dusk'].map((n, i) => `<p class="ct">${n}</p>${story(sizes[i])}`).join(''), 'style')).toContainEqual(['Dawn', 'Noon', 'Dusk']);
  });

  it('loses no text', () => {
    const html = `<p>By Ann Lee</p>${['ONE', 'TWO', 'THREE'].map((n, i) => `<p>${n}</p>${story(sizes[i])}`).join('')}`;
    const all = (h: string) => extractText(h).replace(/\s+/g, '');
    for (const c of chapterCandidates(page(html))) expect(all(c.sections.map((s) => s.text).join('')).length).toBeGreaterThanOrEqual(all(html).length - 'By Ann Lee'.length);
  });
});
