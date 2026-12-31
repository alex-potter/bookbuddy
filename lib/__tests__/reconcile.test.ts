import { expect, it } from 'vitest';
import type { Character, AnalysisResult, LocationInfo } from '@/types';
import { findStringDuplicates, reconcileResult } from '../reconcile';

const place = (name: string, size?: LocationInfo['size'], parentLocation?: string) => ({ name, description: '', size, parentLocation }) as LocationInfo;
const person = (name: string) => ({ name, aliases: [], importance: 'main', status: 'alive' }) as unknown as AnalysisResult['characters'][number];
const tidy = (result: AnalysisResult, people: number[][], places: number[][]) => {
  const reply = (groups: number[][]) => ({ mergeGroups: groups.map(([primary, ...absorb]) => ({ primary, absorb, reason: '', combinedAliases: ['none'] })), splits: [] });
  return reconcileResult(result, 'Book', 'Author', undefined, (async (_s: string, _p: string, label: string) => reply(label === 'char-reconcile' ? people : places)) as never);
};

it('never folds a place into the one around it, or into a room of another building', async () => {
  const locations = [place('Arrakis', 'world'), place('Arrakeen', 'settlement', 'Arrakis'), place('great house', 'site', 'Arrakeen'), place('Great Hall', 'room', 'great house'), place('Sietch Tabr', 'site', 'Arrakis'), place('hall', 'room', 'Sietch Tabr'), place('house', undefined, 'great house')];
  const r = await tidy({ characters: [], locations, summary: '' }, [], [[3, 1], [0, 1], [3, 5], [2, 6]]);
  expect(r.locations).toHaveLength(locations.length);
});

it('still joins two names for one place, and adds no made-up nicknames', async () => {
  const r = await tidy({ characters: [], locations: [place('shack on the rock', 'site'), place('hut on the rock', 'site')], summary: '' }, [], [[0, 1]]);
  expect(r.locations?.map((l) => [l.name, l.aliases])).toEqual([['shack on the rock', ['hut on the rock']]]);
});

it('keeps a couple apart', async () => {
  const r = await tidy({ characters: [person('Mr. Dursley'), person('Mrs. Dursley'), person('Hagrid'), person('Rubeus Hagrid')], summary: '' }, [[0, 1], [3, 2]], []);
  expect(r.characters.map((c) => c.name)).toEqual(['Mr. Dursley', 'Mrs. Dursley', 'Rubeus Hagrid']);
});

it('keeps a father and son apart, but not two spellings of one name', async () => {
  const r = await tidy({ characters: [person('Esmar Tuek'), person('Staban Tuek'), person('Tuek'), person('Captain Tuek'), person('Samwell Tarly'), person('Sam Tarly')], summary: '' }, [[0, 1], [2, 3], [4, 5]], []);
  expect(r.characters.map((c) => c.name)).toEqual(['Esmar Tuek', 'Staban Tuek', 'Tuek', 'Samwell Tarly']);
});

it('keeps apart two people who have a relationship with each other', async () => {
  const prax = { ...person('Praxidike Meng'), relationships: [{ character: 'Nicola Mulko', relationship: 'ex-wife' }] };
  const strider = { ...person('Strider'), relationships: [{ character: 'Aragorn', relationship: 'the same person' }] };
  const r = await tidy({ characters: [prax, person('Nicola Mulko'), strider, person('Aragorn')], summary: '' }, [[0, 1], [3, 2]], []);
  expect(r.characters.map((c) => c.name)).toEqual(['Praxidike Meng', 'Nicola Mulko', 'Aragorn']);
});

it('suggests similar names, but not everybody with one title', () => {
  const pairs = (names: string[]) => findStringDuplicates(names.map(person), 'characters').merges.map((m) => [m.primaryName, ...m.absorbedNames]);
  expect(pairs(['Captain McDowell', 'Captain Shaddid', 'Thorsson'])).toEqual([]);
  expect(pairs(['Hagrid', 'Rubeus Hagrid', 'Harry'])).toEqual([['Rubeus Hagrid', 'Hagrid']]);
  expect(pairs(['Mr. Dursley', 'Mrs. Dursley'])).toEqual([]);
});

it('never joins somebody dead with somebody alive, unless they share a name', async () => {
  const of = (name: string, status: string) => ({ ...person(name), status }) as Character;
  const r = await tidy({ characters: [of('Elle McGibbons', 'alive'), of('Mrs. Parsons', 'dead'), of('Jack Tolan', 'dead'), of('Jack', 'alive')], summary: '' }, [[0, 1], [2, 3]], []);
  expect(r.characters.map((c) => c.name)).toEqual(['Elle McGibbons', 'Mrs. Parsons', 'Jack Tolan']);
});
