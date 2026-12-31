import { expect, it } from 'vitest';
import type { AnalysisResult, Character, ChapterEvent, Snapshot } from '@/types';
import { momentsOf, partialChapter, upToMoment } from '../partway';

const person = (name: string, stops: string[], more: Partial<Character> = {}) => ({ name, aliases: [], importance: 'main', status: 'alive', lastSeen: 'Ch 2', stops, currentLocation: stops[stops.length - 1], recentEvents: `${name} did it`, ...more }) as Character;
const chapter = (...characters: Character[]): Snapshot => ({
  index: 2, result: { characters, summary: 'The whole secret', locations: ['Hut', 'Pier', 'Boat', 'Island'].map((name) => ({ name, description: `${name} burns down`, ...(name === 'Boat' && { parentLocation: 'Pier' }) })), arcs: [{ name: 'Mara dies', status: 'resolved', characters: [], summary: 'x' }] },
  events: [{ characters: characters.map((c) => c.name) } as unknown as ChapterEvent],
});
const before: AnalysisResult = { summary: 'Earlier', characters: [person('Mara', ['Town'], { recentEvents: 'Left town', description: 'A rower' }), person('Old Tom', ['Attic'], { recentEvents: '' })], locations: [{ name: 'Town', description: '' }, { name: 'Attic', description: '' }] };
const now = chapter(person('Mara', ['Hut', 'Pier', 'Boat', 'Island'], { status: 'dead', aliases: ['The Queen'], description: 'Secretly the queen' }), person('Tobin', ['Hut', 'Island'], { importance: 'secondary', aliases: ['The spy'] }), { ...person('Old Tom', []), currentLocation: 'Unknown' });

it('lists the moments of a chapter in order', () => {
  const moments = momentsOf(now);
  expect(moments.map((m) => m.place)).toEqual(['Hut', 'Pier', 'Boat', 'Island']);
  expect(moments[0].people).toEqual(['Mara', 'Tobin']);
  expect(moments[1].people).toEqual(['Mara']);
  expect(momentsOf(chapter(person('Mara', ['Hut'])))).toHaveLength(1);
});

it('gives away nothing after the last moment remembered', () => {
  const half = upToMoment(before, now, 1);
  const mara = half.result.characters.find((c) => c.name === 'Mara')!;
  expect(mara).toMatchObject({ currentLocation: 'Pier', stops: ['Hut', 'Pier'], status: 'alive', aliases: [], description: 'A rower' });
  expect(half.result.characters.find((c) => c.name === 'Old Tom')?.currentLocation).toBe('Attic');
  expect(half.result.locations?.map((l) => l.name)).toEqual(['Town', 'Attic', 'Hut', 'Pier']);
  expect(JSON.stringify(half)).not.toMatch(/Boat|Island|secret|queen|Queen|spy|dead|dies|burns|did it/);
});

it('works for the first chapter of a book', () => {
  const half = upToMoment(null, now, 0);
  expect(half.result.characters.map((c) => [c.name, c.currentLocation])).toEqual([['Mara', 'Hut'], ['Tobin', 'Hut']]);
});

it('is only partway through a chapter that was analyzed and lies after the bookmark', () => {
  const book = { lastAnalyzedIndex: 2, result: now.result, snapshots: [{ index: 1, result: before }, now], container: { books: [], unassignedChapters: [] }, readingBookmark: 1 };
  expect(partialChapter({ ...book, partway: { index: 2, moment: 0 } })?.result.characters[0].currentLocation).toBe('Hut');
  expect(partialChapter(book)).toBeNull();
  expect(partialChapter({ ...book, readingBookmark: 2, partway: { index: 2, moment: 0 } })).toBeNull();
  expect(partialChapter({ ...book, partway: { index: 3, moment: 0 } })).toBeNull();
});

it('follows whoever goes the furthest, and does not say whom they will meet', () => {
  const prax = person('Prax', ['Hut', 'Pier', 'Boat']), holden = person('Holden', ['Boat']), avasarala = person('Avasarala', ['Island']);
  const snap = chapter(holden, avasarala, prax);
  expect(momentsOf(snap)).toEqual([{ place: 'Hut', people: ['Prax'] }, { place: 'Pier', people: ['Prax'] }, { place: 'Boat', people: ['Prax'] }]);
  const names = (moment: number) => upToMoment(null, snap, moment).result.characters.map((c) => c.name).sort();
  expect([names(0), names(1), names(2)]).toEqual([['Prax'], ['Prax'], ['Holden', 'Prax']]);
});
