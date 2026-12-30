import { describe, expect, it } from 'vitest';
import type { Character, LocationInfo, Snapshot, StoredBookState } from '@/types';
import { answerDoubt, otherPlaces } from '../answer-doubt';
import { findDoubtful, type Doubtful } from '../doubtful';
import { buildReport, reportUrl } from '../report';

const person = (name: string, currentLocation: string, extra: Partial<Character> = {}) => ({ name, aliases: [], currentLocation, status: 'alive', importance: 'main', ...extra }) as Character;
const places: LocationInfo[] = [
  { name: 'Pentos', description: '', size: 'settlement' }, { name: 'field outside Pentos', description: '', size: 'site', parentLocation: 'Pentos' },
  { name: "King's Landing", description: '', size: 'settlement' }, { name: 'Red Keep', description: '', size: 'site', parentLocation: "King's Landing" },
];
const snap = (index: number, characters: Character[], here = characters.map((c) => c.name)): Snapshot => ({
  index, result: { characters, locations: places, summary: '' },
  events: [{ summary: '', characters: here, locations: [], characterSnapshots: characters.filter((c) => here.includes(c.name)), locationSnapshots: [], chapterProgress: 1 }],
});
const state = (...snapshots: Snapshot[]) => ({ lastAnalyzedIndex: snapshots.length - 1, snapshots, result: snapshots[snapshots.length - 1].result, container: { books: [], unassignedChapters: [] } }) as StoredBookState;
const kinds = (list: Doubtful[]) => list.map((d) => d.kind);
const where = (s: StoredBookState, name: string) => s.snapshots.map((x) => x.result.characters.find((c) => c.name === name)?.currentLocation);

describe('people in a place the chapter never mentions', () => {
  const book = state(
    snap(0, [person('Sansa', 'Red Keep'), person('Renly', 'Red Keep')]),
    snap(1, [person('Sansa', 'field outside Pentos', { stops: ['Red Keep', 'field outside Pentos'] }), person('Renly', 'field outside Pentos')]),
    snap(2, [person('Sansa', 'field outside Pentos'), person('Renly', 'Red Keep')], ['Renly']),
  );
  const find = (text: string) => findDoubtful(book.snapshots, (i) => (i === 1 ? text : 'The Red Keep in King’s Landing.'));

  it('asks once for everyone, and not when the chapter names the place or what is around it', () => {
    expect(find('Knights rode on the field.')).toEqual([{ kind: 'place', id: 'place:1:field outside pentos', chapter: 1, people: ['Sansa', 'Renly'], at: 'field outside Pentos', before: 'Red Keep' }]);
    expect(find('They came to Pentos’s gates.')).toEqual([]);
    expect(findDoubtful(book.snapshots, () => undefined)).toEqual([]); // a shared book has no text to compare
  });

  it('puts them elsewhere until the story moves them', () => {
    const [d] = find('Knights rode.') as Array<Extract<Doubtful, { kind: 'place' }>>;
    expect(otherPlaces(book, d)).toEqual(['Red Keep']);
    const fixed = answerDoubt(book, d, { place: 'Red Keep' });
    expect(where(fixed, 'Sansa')).toEqual(['Red Keep', 'Red Keep', 'Red Keep']);
    expect(where(fixed, 'Renly')).toEqual(['Red Keep', 'Red Keep', 'Red Keep']);
    expect(fixed.snapshots[1].result.characters[0].stops).toBeUndefined();
    expect(fixed.result.characters[0].currentLocation).toBe('Red Keep');
    expect(where(answerDoubt(book, d, { place: null }), 'Sansa')).toEqual(['Red Keep', 'Unknown', 'Unknown']);
    expect(where(book, 'Sansa')[1]).toBe('field outside Pentos'); // the original is untouched
  });

  it('remembers that it was right, and changes nothing', () => {
    const [d] = find('Knights rode.');
    const done = answerDoubt(book, d, { right: true });
    expect(done.snapshots).toBe(book.snapshots);
    expect(done.answered).toEqual([d.id]);
  });
});

it('gives a shared nickname to one of them', () => {
  const book = state(snap(0, [person('Sandor', 'Red Keep', { aliases: ['the Hound'] }), person('Gregor', 'Red Keep', { aliases: ['Hound', 'the Mountain'] })]));
  const found = findDoubtful(book.snapshots, () => '');
  expect(found).toHaveLength(1);
  const fixed = answerDoubt(book, found[0], { person: 'Sandor' });
  expect(fixed.result.characters.map((c) => c.aliases)).toEqual([['the Hound'], ['the Mountain']]);
  expect(findDoubtful(fixed.snapshots, () => '')).toEqual([]);
});

it('separates two people who were joined', () => {
  const gildor = person('Gildor', 'Woody End', { aliases: ['Gildor Inglorion'] });
  for (const joined of [[person('Galdor', 'Red Keep', { aliases: ['Gildor Inglorion', 'Gildor'] })], [person('Tommen', 'Red Keep', { aliases: ['Gildor'] })]]) {
    const book = state(snap(0, joined[0].name === 'Tommen' ? [gildor, person('Tommen', 'Red Keep')] : [gildor]), snap(1, joined));
    const found = findDoubtful(book.snapshots, () => '');
    expect(kinds(found)).toEqual(['joined']);
    const fixed = answerDoubt(book, found[0], { wrong: true });
    expect(fixed.result.characters.map((c) => [c.name, c.aliases])).toEqual([[joined[0].name, []], ['Gildor', ['Gildor Inglorion']]]);
  }
});

it('asks about someone who died and is alive again, but not about names that belong together', () => {
  const book = state(snap(0, [person('Julie', 'Red Keep', { status: 'dead' }), person('Robb', 'Red Keep')]), snap(1, [person('Julie', 'Red Keep'), person('Robb Stark', 'Red Keep', { aliases: ['Robb'] })]));
  const found = findDoubtful(book.snapshots, () => '');
  expect(kinds(found)).toEqual(['alive']);
  expect(answerDoubt(book, found[0], { wrong: true }).result.characters[0].status).toBe('dead');
});

it('reports chapter names and lengths but no text, in an address browsers accept', () => {
  const chapters = Array.from({ length: 700 }, (_, i) => ({ title: `Chapter ${i + 1}: Something Long Enough`, text: 'SECRET words here' }));
  const report = buildReport({ title: 'T & Co', author: 'A', chapters, doubts: ['tiny'] }, 'They are joined');
  expect(report.body).toContain('Chapter 700: Something Long Enough (3 words)');
  expect(report.body).not.toContain('SECRET');
  const url = reportUrl(report);
  expect(url.length).toBeLessThan(7600);
  expect(new URL(url).searchParams.get('body')).toMatch(/They are joined[\s\S]*1\. Chapter 1:[\s\S]*…[\s\S]*Chapter 700/);
});
