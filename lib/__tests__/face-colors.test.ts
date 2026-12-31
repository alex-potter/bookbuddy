import { expect, it } from 'vitest';
import type { Character, Snapshot } from '@/types';
import { faceColors, MINOR } from '../face-colors';

const chapter = (index: number, ...people: Array<[string, Character['importance'], string[]?]>) => ({ index, result: { summary: '', characters: people.map(([name, importance, aliases = []]) => ({ name, importance, aliases })) } }) as unknown as Snapshot;
const book = [
  chapter(0, ['Ann', 'secondary'], ['Bo', 'main'], ['Cy', 'minor']),
  chapter(1, ['Ann', 'main'], ['Bo', 'main'], ['Cy', 'minor'], ['Di', 'main']),
  chapter(2, ['Ann', 'main'], ['Bo', 'main'], ['Cy', 'secondary'], ['Lady Di', 'main', ['Di']]),
];

it('keeps everyone’s color as the book goes on, even if their name or importance changes', () => {
  const [first, second, third] = [1, 2, 3].map((n) => faceColors(book.slice(0, n)));
  expect([second.get('Ann'), second.get('Bo')]).toEqual([first.get('Ann'), first.get('Bo')]);
  expect([third.get('Ann'), third.get('Bo'), third.get('Lady Di')]).toEqual([second.get('Ann'), second.get('Bo'), second.get('Di')]);
  expect(new Set(third.values()).size).toBe(4);
});

it('shows minor people in gray until they matter', () => {
  expect(faceColors(book.slice(0, 2)).get('Cy')).toBe(MINOR);
  expect(faceColors(book).get('Cy')).not.toBe(MINOR);
  expect(faceColors([])).toEqual(new Map());
});
