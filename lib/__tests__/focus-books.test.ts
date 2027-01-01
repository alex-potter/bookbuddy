import { expect, it } from 'vitest';
import { booksBegun, focusBooks, focusOf, followTo, titlesInSeries } from '@/lib/focus-books';
import type { BookContainer, Snapshot } from '@/types';

const book = (index: number, title: string, chapterStart: number, chapterEnd: number) => ({ index, title, chapterStart, chapterEnd, excludedChapters: [], confirmed: true });
const series: BookContainer = { books: [book(0, 'Dune', 0, 1), book(1, 'Dune Messiah', 2, 3), book(2, 'Children of Dune', 4, 5)], unassignedChapters: [] };
const person = (name: string, currentLocation: string, aliases?: string[]) => ({ name, currentLocation, importance: 'main', status: 'alive', ...(aliases && { aliases }) });
const place = (name: string, parentLocation?: string) => ({ name, description: '', ...(parentLocation && { parentLocation }) });
const chapter = (index: number, here: string[], characters: unknown[], arcs: string[] = []) => ({
  index, title: '', events: [{ characters: here, arcSnapshots: arcs.map((name) => ({ name })) }],
  result: { summary: '', characters, locations: [place('Arrakis'), place('Arrakeen', 'Arrakis'), place('Caladan'), place('Castle Caladan', 'Caladan')], arcs: ['The duel', 'The plot'].map((name) => ({ name, characters: [] })) },
}) as unknown as Snapshot;
const duke = person('Leto', 'Castle Caladan'), paul = person('Paul', 'Arrakeen'), hayt = person('Duncan Idaho', 'Arrakeen', ['Hayt']);
const read = [
  chapter(0, ['Leto', 'Paul'], [duke, person('Paul', 'Castle Caladan')], ['The duel']),
  chapter(1, ['Paul'], [duke, paul]),
  chapter(2, ['Hayt'], [duke, paul, person('Hayt', 'Arrakeen')], ['The plot']),
  chapter(3, ['Paul'], [duke, paul, hayt]),
];
const names = (s: Snapshot) => s.result.characters.map((c) => c.name);

it('leaves out people, places and storylines that only the other books tell about', () => {
  const shown = focusBooks(read, series, [1]);
  expect(shown.map((s) => s.index)).toEqual([2, 3]);
  expect(names(shown[0])).toEqual(['Hayt']);
  // Renamed since, and still the same person. Paul is there once the book gets to him.
  expect(names(shown[1])).toEqual(['Paul', 'Duncan Idaho']);
  expect(shown[1].result.locations?.map((l) => l.name)).toEqual(['Arrakis', 'Arrakeen']);
  expect(shown[1].result.arcs?.map((a) => a.name)).toEqual(['The plot']);
});

it('shows several books together, and never changes the story itself', () => {
  const before = JSON.stringify(read);
  expect(names(focusBooks(read, series, [0, 1])[3])).toEqual(['Leto', 'Paul', 'Duncan Idaho']);
  expect(focusBooks(read, series, undefined)).toBe(read);
  expect(JSON.stringify(read)).toBe(before);
});

it('only offers books the reader has begun, and calls all of them no choice', () => {
  const begun = booksBegun(series, read);
  expect(begun.map((b) => b.title)).toEqual(['Dune', 'Dune Messiah']);
  expect(focusOf([1], begun)).toEqual([1]);
  expect(focusOf([0, 1], begun)).toBeUndefined();
  expect(focusOf([2], begun)).toBeUndefined();
});

it('goes along when the reader goes on to the next book', () => {
  expect(followTo([1], series, 4)).toEqual([2]);
  expect(followTo([0, 1], series, 4)).toEqual([0, 1, 2]);
  expect(followTo([1], series, 3)).toEqual([1]);
  expect(followTo(undefined, series, 4)).toBeUndefined();
});

it('says which book a chapter is in when another has one of that name', () => {
  const chapters = ['Chapter 1', 'The Duel', 'CHAPTER 1', 'Hayt'].map((title) => ({ title }));
  expect(titlesInSeries(chapters, series)).toEqual(['Chapter 1 · Dune', 'The Duel', 'Chapter 1 · Dune Messiah', 'Hayt']);
  expect(titlesInSeries(chapters, { books: [series.books[0]], unassignedChapters: [] })[0]).toBe('Chapter 1');
});
