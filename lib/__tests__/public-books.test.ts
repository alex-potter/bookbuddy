import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseBook } from '../book-parser';
import { isFinished } from '../next-chapter';
import { downloadPublicBook, fromDescription, searchPublicBooks } from '../public-books';
import { isShared, sharedBooks } from '../shared-library';

const about = (rest: string) => `Epub source for the Standard Ebooks edition of ${rest}`;
afterEach(() => vi.unstubAllGlobals());

describe('public books', () => {
  it('reads title and author from a description', () => {
    expect(fromDescription('x', about('Emma, by Jane Austen'))).toMatchObject({ title: 'Emma', author: 'Jane Austen' });
    expect(fromDescription('x', about('War and Peace, by Leo Tolstoy. Translated by Louise Maude and Aylmer Maude'))).toMatchObject({ title: 'War and Peace', author: 'Leo Tolstoy' });
    expect(fromDescription('x', about('Oz, by L. Frank Baum'))?.author).toBe('L. Frank Baum');
    expect(fromDescription('tools', 'The Standard Ebooks toolset')).toBeNull();
  });

  it('explains when searches run out', async () => {
    await expect(searchPublicBooks('emma', (async () => new Response('', { status: 403 })) as typeof fetch)).rejects.toThrow('in a minute');
    expect(await searchPublicBooks(' :: ')).toEqual([]);
  });

  it('downloads the pages into a book that opens, retrying a lost one', async () => {
    const page = (n: number) => `<html><body><h2>Chapter ${n}</h2><p>${'sea '.repeat(900)}</p></body></html>`;
    const files: Record<string, string> = {
      'content.opf': `<dc:title id="title">Tides</dc:title><dc:creator>Ann Lee</dc:creator><item href="css/a.css" id="css"/><item href="text/1.xhtml" id="a"/><item href="text/2.xhtml" id="b"/><itemref idref="a"/><itemref idref="b"/>`,
      'text/1.xhtml': page(1), 'text/2.xhtml': page(2),
    };
    const asked: string[] = [];
    let lost = false;
    const get = (async (url: string) => {
      const path = url.split('/src/epub/')[1];
      asked.push(path);
      if (path === 'text/2.xhtml' && !lost) { lost = true; throw new Error('offline'); }
      return files[path] ? new Response(files[path]) : new Response('', { status: 404 });
    }) as unknown as typeof fetch;
    const steps: number[] = [];
    const book = await parseBook(await downloadPublicBook({ repo: 'x', title: 'Tides', author: 'Ann Lee' }, (done) => steps.push(done), get));
    expect([book.title, book.author, book.chapters.length]).toEqual(['Tides', 'Ann Lee', 2]);
    expect(steps).toEqual([0, 1, 2]);
    expect(asked).not.toContain('css/a.css');
  });
});

it('knows which books the library has', async () => {
  vi.stubGlobal('fetch', async () => Response.json({ tree: [
    { type: 'blob', path: 'books/README.md' }, { type: 'blob', path: 'books/J. R. R. Tolkien/The Lord of the Rings — J. R. R. Tolkien.bookbuddy' },
  ] }));
  const books = await sharedBooks();
  expect(books).toHaveLength(1);
  expect(books[0]).toMatchObject({ title: 'The Lord of the Rings', author: 'J. R. R. Tolkien' });
  expect(isShared('Lord of the Rings', books)).toBe(true);
  expect(isShared('The Lord of the Flies', books)).toBe(false);
});

it('calls a book finished only when the reader is at the end and it was all analyzed', () => {
  const chapters = [1, 2, 3, 4];
  expect(isFinished({ lastAnalyzed: 4, bookmark: 4, chapters, analyzed: chapters })).toBe(true);
  expect(isFinished({ lastAnalyzed: 4, bookmark: 2, chapters, analyzed: chapters })).toBe(false);
  expect(isFinished({ lastAnalyzed: 3, chapters, analyzed: [1, 2, 3] })).toBe(false);
  expect(isFinished({ lastAnalyzed: 4, chapters, analyzed: [4] })).toBe(false); // started halfway
});
