import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { BookBuddyExport } from '@/types';
import { parseBook } from '../book-parser';
import { unpackPalmDoc } from '../mobi';
import { withoutBookText } from '../share-book';

const words = (n: number, w = 'sea') => `${`${w} `.repeat(n - 1)}end.`;
const file = (data: BlobPart, name = 'book') => new File([data], name);
const titles = async (data: BlobPart, name?: string) => (await parseBook(file(data, name))).chapters.map((c) => c.title);

describe('FB2', () => {
  const section = (title: string, inside: string) => `<section><title><p>${title}</p></title>${inside}</section>`;
  const fb2 = (body: string, encoding = 'utf-8') => `<?xml version="1.0" encoding="${encoding}"?><FictionBook><description><title-info><author><first-name>Ann</first-name><last-name>Lee</last-name></author><book-title>Tides &amp; Tales</book-title></title-info></description><body>${body}</body><body name="notes">${section('1', `<p>${words(200, 'note')}</p>`)}</body></FictionBook>`;

  it('reads chapters, keeps scenes in them, and leaves out footnotes', async () => {
    const xml = fb2(section('One', `<section><p>${words(300)}</p></section><section><p>${words(300, 'moon')}</p></section>`) + section('Two', `<p>${words(300)}</p>`));
    const book = await parseBook(file(xml));
    expect([book.title, book.author]).toEqual(['Tides & Tales', 'Ann Lee']);
    expect(book.chapters.map((c) => c.title)).toEqual(['One', 'Two']);
    expect(book.chapters[0].text).toContain('moon');
    expect(book.chapters.some((c) => c.text.includes('note'))).toBe(false);
  });

  it('sees the books of a series, also inside a zip', async () => {
    const novel = (name: string) => section(name, [1, 2, 3].map((n) => section(`Chapter ${n}`, `<p>${words(1500)}</p>`)).join(''));
    const zip = new JSZip().file('series.fb2', fb2(novel('Ebb') + novel('Flow')));
    const book = await parseBook(file(await zip.generateAsync({ type: 'arraybuffer' }), 'series.fb2.zip'));
    expect(book.books).toEqual(['Ebb', 'Flow']);
    expect(book.chapters.map((c) => c.bookIndex)).toEqual([0, 0, 0, 1, 1, 1]);
  });

  it('reads the regional encoding the file declares', async () => {
    const [before, after] = fb2(section('One', `<p>${words(200)} @</p>`), 'windows-1251').split('@');
    const book = await parseBook(file(new Blob([before, Uint8Array.from([0xcc, 0xe8, 0xf0]), after])));
    expect(book.chapters[0].text).toContain('Мир');
  });
});

describe('plain text', () => {
  const page = (n: number) => Array.from({ length: n / 50 }, () => words(50)).join('\n\n');

  it('finds numbered chapters, ignoring the contents list and numbered parts inside one', async () => {
    const names = ['I. A RED HOUSE', 'II. THE WELL', 'III. HOME'];
    const text = `Title: Three Tales\nAuthor: Ann Lee\n\n*** START OF THE PROJECT GUTENBERG EBOOK THREE TALES ***\n\n${names.join('\n\n')}\n\n${names.map((n) => `${n}\n\nI.\n\n${page(400)}\n\nII.\n\n${page(400)}`).join('\n\n')}\n\n*** END OF THE PROJECT GUTENBERG EBOOK THREE TALES ***\n\n${words(500, 'license')}`;
    const book = await parseBook(file(text));
    expect([book.title, book.author]).toEqual(['Three Tales', 'Ann Lee']);
    expect(book.chapters.map((c) => c.title)).toEqual(names);
    expect(book.chapters[2].text).not.toContain('license');
  });

  it('takes the name from the next line, and gets past a misprinted number', async () => {
    const text = [['I', 'Dawn'], ['II', 'Noon'], ['XXIII', 'Dusk'], ['IV', 'Night']].map(([n, name]) => `${n}\n${name}\n\n${page(700)}`).join('\n\n');
    expect(await titles(text, 'Days - Ann Lee.txt')).toEqual(['I Dawn', 'II Noon', 'XXIII Dusk', 'IV Night']);
    expect((await parseBook(file(text, 'Days - Ann Lee.txt'))).author).toBe('Ann Lee');
  });

  it('finds "Chapter 1" and keeps < and & as they are', async () => {
    const text = [1, 2].map((n) => `CHAPTER ${n}\n\nSalt & <pepper> ${page(700)}`).join('\n\n');
    const { chapters } = await parseBook(file(text));
    expect(chapters.map((c) => c.title)).toEqual(['Chapter 1', 'Chapter 2']);
    expect(chapters[0].text).toContain('Salt & <pepper>');
  });
});

it('cuts a single HTML page at the places its contents list links to', async () => {
  const html = `<!DOCTYPE html><html><head><title>Tides, by Ann Lee</title></head><body><a href="#a">The Red House</a> <a href="#b">The Well</a><h2 id="a">The Red House</h2><p>${words(1500)}</p><h2 id="b">The Well</h2><p>caf&eacute; &#8220;${words(1500)}</p></body></html>`;
  const book = await parseBook(file(html));
  expect([book.title, book.author]).toEqual(['Tides', 'Ann Lee']);
  expect(book.chapters.map((c) => c.title)).toEqual(['The Red House', 'The Well']);
  expect(book.chapters[1].text).toContain('café “');
});

describe('Kindle files', () => {
  /** A minimal Palm database: header record, then the text uncompressed. */
  const mobi = (html: string, { version = 6, locked = 0 } = {}) => {
    const enc = new TextEncoder(), text = enc.encode(html), size = 4096, name = enc.encode('Tides');
    const chunks = Array.from({ length: Math.ceil(text.length / size) }, (_, i) => text.slice(i * size, (i + 1) * size));
    const head = new Uint8Array(16 + 232 + 5), h = new DataView(head.buffer);
    h.setUint16(0, 1); h.setUint16(8, chunks.length); h.setUint16(12, locked);
    head.set(enc.encode('MOBI'), 16); h.setUint32(20, 232); h.setUint32(28, 65001); h.setUint32(36, version);
    h.setUint32(84, 248); h.setUint32(88, 5); head.set(name, 248);
    const records = [head, ...chunks], start = 78 + records.length * 8;
    const db = new Uint8Array(start + records.reduce((n, r) => n + r.length, 0)), d = new DataView(db.buffer);
    db.set(enc.encode('BOOKMOBI'), 60); d.setUint16(76, records.length);
    let at = start;
    records.forEach((r, i) => { d.setUint32(78 + i * 8, at); db.set(r, at); at += r.length; });
    return db;
  };

  it('reads both formats, across records that cut a letter in half', async () => {
    const story = `é${words(900, 'é')}`;
    const old = `<html><body><h2>Ebb</h2><p>${story}</p><mbp:pagebreak/><h2>Flow</h2><p>${story}</p></body></html>`;
    const newer = ['Ebb', 'Flow'].map((t) => `<html><head></head><body></body></html><h2>${t}</h2><p>${story}</p>`).join('');
    for (const data of [mobi(old), mobi(newer, { version: 8 })]) {
      const book = await parseBook(file(data));
      expect(book.title).toBe('Tides');
      expect(book.chapters.map((c) => c.title)).toEqual(['Ebb', 'Flow']);
      expect(book.chapters[0].text).not.toContain('\ufffd');
    }
  });

  it('unpacks Palm compression', () => {
    // "banana" is "ban", then 3 letters copied from 2 back. 0xe1 is a space and "a".
    expect(new TextDecoder().decode(unpackPalmDoc(Uint8Array.from([98, 97, 110, 0x80, (2 << 3) | 0, 0xe1])))).toBe('banana a');
  });

  it('says when a book is copy-protected', async () => {
    await expect(parseBook(file(mobi('<p>x</p>', { locked: 2 })))).rejects.toThrow('copy-protected');
  });
});

it('explains files that are not books', async () => {
  await expect(parseBook(file('%PDF-1.7 ...'))).rejects.toThrow('PDF');
  await expect(parseBook(file(new Uint8Array(200)))).rejects.toThrow('can’t read that file');
  await expect(parseBook(file('hello'))).rejects.toThrow('can’t read that file');
});

it('shares a book without any passages from it', () => {
  const place = { name: 'Inn', description: '', parentLocation: 'Bree', parentQuote: 'SECRET' };
  const result = { characters: [], summary: '', locations: [place] };
  const shared = withoutBookText({
    version: 3, title: 'T', author: 'A', container: { books: [], unassignedChapters: [] }, result,
    bookMeta: { books: [], chapters: [{ id: 'a', title: 'One', order: 0, preview: 'SECRET' }] },
    snapshots: [0, 1].map((index) => ({ index, result, events: [{ summary: '', characters: [], locations: [], textAnchor: 'SECRET', locationSnapshots: [place] }] })),
  } as unknown as BookBuddyExport);
  expect(JSON.stringify(shared)).not.toContain('SECRET');
  expect(shared.snapshots[1].result.locations![0]).toMatchObject({ name: 'Inn', parentLocation: 'Bree' });
  expect(shared.snapshots[0].result.locations![0]).toBe(shared.snapshots[1].result.locations![0]);
  expect(place.parentQuote).toBe('SECRET');
});
