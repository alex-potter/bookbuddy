import { expect, it } from 'vitest';
import { findBooks } from '../find-books';

const books = ['The Expanse James S. A. Corey Leviathan Wakes Caliban’s War', 'The Lord of the Rings J. R. R. Tolkien', 'Les Misérables Victor Hugo', 'The Wheel of Time Robert Jordan'];
const find = (q: string) => findBooks(q, books, (b) => b).map((b) => books.indexOf(b));

it('finds a book by title, author or a book of its series, while it is being typed', () => {
  expect(find('exp')).toEqual([0]);
  expect(find("caliban's war")).toEqual([0]);
  expect(find('calibans war')).toEqual([0]);
  expect(find('the lord')).toEqual([1]);
  expect(find('miserables hugo')).toEqual([2]);
  expect(find('  ')).toEqual([0, 1, 2, 3]);
});
it('forgives a slip, but doesn’t make things up', () => {
  expect(find('tolkein')).toEqual([1]);
  expect(find('calibans wor')).toEqual([0]);
  expect(find('leviathon wakes')).toEqual([0]);
  expect(find('the blade itself')).toEqual([]);
  expect(find('the name of the wind')).toEqual([]);
});
