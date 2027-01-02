import { describe, expect, it } from 'vitest';
import type { BookExport, Snapshot } from '@/types';
import { forFile, fromFile, storeOnce, spreadOut } from '../compact-book';
import { readBookFile } from '../library-copy';

const person = (name: string, at: string) => ({ name, aliases: [], currentLocation: at });
const book = (chapters: number) => {
  const snapshots = Array.from({ length: chapters }, (_, index) => ({
    index, model: 'm', result: { characters: [person('Jim', 'Rocinante'), person('Naomi', `deck ${index}`)], locations: [{ name: 'Rocinante' }], summary: `${index}` },
    events: [{ summary: '', characters: ['Jim'], locations: [], characterSnapshots: [person('Jim', 'Rocinante')], locationSnapshots: [], chapterProgress: 1 }],
  })) as unknown as Snapshot[];
  return { version: 3, title: 'T', author: 'A', container: { books: [], unassignedChapters: [] }, bookMeta: { chapters: [], books: [] }, snapshots, result: snapshots[chapters - 1].result } as unknown as BookExport;
};

describe('a long book in a file', () => {
  it('stores everybody once and comes back the same', () => {
    const packed = storeOnce(book(200));
    expect(packed.entries).toHaveLength(202);
    const again = spreadOut(JSON.parse(JSON.stringify(packed)) as typeof packed) as BookExport;
    expect(again).toEqual(book(200));
    expect(again.snapshots[0].result.characters[0]).toBe(again.snapshots[199].result.characters[0]);
  });
  it('is read by the app, and a shorter one stays as it was', () => {
    expect(forFile(book(3))).toEqual(book(3));
    expect(forFile(book(200))).toMatchObject({ version: 4 });
    expect(fromFile(JSON.parse(JSON.stringify(forFile(book(200)))))).toEqual(book(200));
    expect(readBookFile(JSON.stringify(forFile(book(200)))).state.snapshots).toEqual(book(200).snapshots);
  });
  it('says so when it is damaged', () => {
    expect(() => readBookFile(JSON.stringify({ ...(forFile(book(200)) as object), entries: [] }))).toThrow(/damaged/);
  });
});
