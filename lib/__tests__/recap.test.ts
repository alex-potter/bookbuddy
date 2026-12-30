import { describe, expect, it } from 'vitest';
import type { Character, ChapterEvent, Snapshot } from '@/types';
import { chapterRecap } from '../recap';

const person = (name: string, more: Partial<Character> = {}): Character => ({
  name, aliases: [], importance: 'minor', status: 'alive', lastSeen: '', currentLocation: 'Unknown', description: '', relationships: [], recentEvents: '', ...more,
});
const part = (summary: string, characterSnapshots: Character[]): ChapterEvent =>
  ({ summary, characterSnapshots, characters: characterSnapshots.map((c) => c.name), locations: [], locationSnapshots: [], chapterProgress: 0.5 });
const snap = (index: number, characters: Character[], events?: ChapterEvent[]): Snapshot => ({ index, result: { characters, summary: `end of ${index}` }, events });

describe('chapterRecap', () => {
  const boromir = person('Boromir', { importance: 'secondary', status: 'dead', currentLocation: 'Amon Hen' });
  const snapshots = [
    snap(1, [person('Boromir'), person('Bilbo'), person('Strider')]),
    snap(2, [
      person('Bilbo', { recentEvents: 'An old party.' }),
      person('Aragorn', { aliases: ['Strider'], importance: 'main', stops: ['Parth Galen', 'Amon Hen'], recentEvents: 'Second half.' }),
      boromir, person('Uglúk'),
    ], [
      part('They look for Frodo.', [person('Strider', { recentEvents: 'Climbs the hill.' })]),
      part('Orcs attack.', [person('Aragorn', { recentEvents: 'Finds Boromir.' }), boromir, person('Uglúk')]),
    ]),
  ];

  it('tells what each person did in every part, and leaves out those who only carry over', () => {
    const { summary, people } = chapterRecap(snapshots, 2)!;
    expect(summary).toEqual(['They look for Frodo.', 'Orcs attack.']);
    expect(people.map((p) => p.character.name)).toEqual(['Boromir', 'Aragorn', 'Uglúk']);
    expect(people[0].died).toBe(true);
    expect(people[1]).toMatchObject({ events: 'Climbs the hill. Finds Boromir.', path: ['Parth Galen', 'Amon Hen'], isNew: false });
    expect(people[2]).toMatchObject({ isNew: true, died: false, path: [] });
  });

  it('works without events, and gives nothing for a chapter not read yet', () => {
    expect(chapterRecap([snap(1, [person('A')]), snap(2, [person('A'), person('B')])], 2)).toMatchObject({ summary: ['end of 2'], people: [{ character: { name: 'B' } }] });
    expect(chapterRecap(snapshots, 9)).toBeNull();
  });
});
