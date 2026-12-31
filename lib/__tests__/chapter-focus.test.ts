import { expect, it } from 'vitest';
import type { Character, ChapterEvent, NarrativeArc, Snapshot } from '@/types';
import { chapterFocus, surroundings } from '../chapter-focus';

const person = (name: string, currentLocation: string, more: Partial<Character> = {}) => ({ name, aliases: [], importance: 'main', status: 'alive', currentLocation, ...more }) as Character;
const arc = (name: string, characters: string[], status: NarrativeArc['status'] = 'active') => ({ name, characters, status, summary: '' }) as NarrativeArc;
const locations = [{ name: 'Io', description: '' }, { name: 'Ship', description: '', parentLocation: 'Io' }, { name: 'Bridge', description: '', parentLocation: 'Ship' }, { name: 'Office', description: '' }, { name: 'Tomb', description: '' }, { name: 'Attic', description: '' }];
const chapter = (index: number, cast: Character[], here: string[], arcs: NarrativeArc[] = [], moved: string[] = []): Snapshot => ({
  index, result: { characters: cast, locations, arcs, summary: `${index}` },
  events: [{ summary: '', characters: here, locations: [], characterSnapshots: cast.filter((c) => here.includes(c.name)), locationSnapshots: [], arcSnapshots: arcs.filter((a) => moved.includes(a.name)), chapterProgress: 0.5 } as unknown as ChapterEvent],
});
const old = person('Old Tom', 'Tomb', { status: 'dead' }), mei = person('Mei', 'Attic', { importance: 'minor' }), prax = person('Prax', 'Office');
const arcs = [arc('Find Mei', ['Prax', 'Mei']), arc('War', ['Avasarala']), arc('Over', ['Old Tom'], 'resolved')];
const book = [
  chapter(1, [old, mei], ['Old Tom', 'Mei']),
  chapter(2, [old, mei, prax], ['Prax'], arcs, ['Find Mei']),
  chapter(3, [old, mei, prax, person('Holden', 'Bridge', { stops: ['Ship', 'Bridge'] }), person('Avasarala', 'Ship')], ['Holden', 'Avasarala'], arcs, ['War']),
];

it('puts the people of the chapter first, then the rest by when they were last seen, with the dead at the end', () => {
  const { people } = chapterFocus(book, 3)!;
  expect(people.here.map((p) => p.character.name).sort()).toEqual(['Avasarala', 'Holden']);
  expect(people.elsewhere.map((p) => [p.character.name, p.last])).toEqual([['Prax', 2], ['Mei', 1], ['Old Tom', 1]]);
});

it('lists where the chapter went, in order, then where the others are', () => {
  const { places } = chapterFocus(book, 3)!;
  expect(places.here.map((p) => [p.place.name, p.people.map((c) => c.name).sort()])).toEqual([['Ship', ['Avasarala', 'Holden']], ['Bridge', ['Holden']]]);
  expect(places.occupied.map((p) => p.place.name)).toEqual(['Office', 'Attic']);
  // Only the dead are left in the tomb.
  expect(places.empty.map((p) => p.place.name)).toEqual(['Tomb', 'Io']);
  expect(surroundings(locations[2], locations)).toBe('Ship, Io');
});

it('sorts storylines by what moved on', () => {
  const { arcs: a } = chapterFocus(book, 3)!;
  expect([a.here, a.active, a.resolved].map((l) => l.map((x) => x.arc.name))).toEqual([['War'], ['Find Mei'], ['Over']]);
});

it('never looks past the chapter asked for, and goes back to the last one that was analyzed', () => {
  expect(chapterFocus(book, 2)!.people.elsewhere.map((p) => p.character.name)).not.toContain('Holden');
  expect(chapterFocus(book, 9)!.index).toBe(3);
  expect(chapterFocus(book, 0)).toBeNull();
});
