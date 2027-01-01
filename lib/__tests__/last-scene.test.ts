import { expect, it } from 'vitest';
import type { AnalysisResult } from '@/types';
import { apartAtTheEnd, joinLastScene } from '../last-scene';

const text = `${'They ran from the base. '.repeat(40)}At the airlock, Amos nodded to Prax. “I’m sorry,” Prax said. “It was a metaphor,” Bobbie said, and the door opened. “Cycle’s done, Naomi,” Amos said.`;
const person = (name: string, currentLocation: string) => ({ name, currentLocation, importance: 'main', status: 'alive' });
const story = (...people: Array<ReturnType<typeof person>>) => ({ summary: '', characters: people, locations: [{ name: 'Rocinante' }, { name: 'airlock', parentLocation: 'Rocinante' }, { name: 'cockpit', parentLocation: 'Rocinante' }, { name: 'Io surface' }] }) as unknown as AnalysisResult;
const all = new Set(['Amos', 'Prax', 'Bobbie', 'Alex']);
const left = story(person('Amos', 'airlock'), person('Prax', 'airlock'), person('Bobbie', 'Io surface'), person('Alex', 'cockpit'));
const names = (list: Array<{ name: string }>) => list.map((c) => c.name);

it('asks only when somebody in the last scene is listed apart from the others', () => {
  expect(names(apartAtTheEnd(left, all, text))).toEqual(['Amos', 'Prax', 'Bobbie']);
  expect(apartAtTheEnd(story(person('Amos', 'airlock'), person('Prax', 'Rocinante'), person('Bobbie', 'airlock')), all, text)).toEqual([]);
});

it('joins who is there in person, and leaves those on a radio or alone somewhere', () => {
  const scene = apartAtTheEnd(left, all, text);
  const at = (how: string, place: string, amos = 'airlock') => { const r = joinLastScene(left, scene, [{ name: 'Amos', how: 'in person', place: amos }, { name: 'Bobbie', how, place }]); return [r.characters[2].currentLocation, r.characters[2].stops]; };
  expect(at('in person', 'airlock')).toEqual(['airlock', ['Io surface', 'airlock']]);
  expect(at('from elsewhere', 'airlock')[0]).toBe('Io surface');
  expect(at('in person', 'cockpit')[0]).toBe('Io surface');
  expect(at('in person', 'a place nobody listed')[0]).toBe('Io surface');
  expect(joinLastScene(left, scene, undefined)).toBe(left);
  // Everybody somewhere else than they were listed.
  const moved = joinLastScene(left, scene, ['Amos', 'Prax', 'Bobbie'].map((name) => ({ name, how: 'in person', place: 'cockpit' })));
  expect(moved).toBe(left);
});
