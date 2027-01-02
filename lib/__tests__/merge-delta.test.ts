import { describe, expect, it } from 'vitest';
import type { AnalysisResult } from '@/types';
import { mergeDelta, knownNames } from '../ai-shared';

type Character = AnalysisResult['characters'][number];
const person = (name: string, aliases: string[] = []) => ({ name, aliases, importance: 'minor', status: 'alive' }) as unknown as Character;
const merge = (...people: Character[]) =>
  mergeDelta({ characters: [], summary: '' }, { updatedCharacters: people }).characters.map((c) => c.name);

describe('mergeDelta', () => {
  it.each([
    ["Jim's mother", "Jim's father"],
    ['Witch of the North', 'Wicked Witch of the East'],
    ['Elizabeth Bennet', 'Mrs. Bennet'],
    ['Jon Snow', 'Jon Arryn'],
    ['Jim', "Jim's mother"],
    ['Mr. Dursley', 'Mrs. Dursley'],
    ['Leto', 'Leto II'],
    ['Hugh Tolland', 'Hugh Tolland Jr.'],
  ])('keeps %s and %s apart', (a, b) => {
    expect(merge(person(a), person(b))).toEqual([a, b]);
  });

  it('keeps a couple apart even when one is given the other’s name', () => {
    expect(merge(person('Mrs. Dursley', ['Petunia Dursley', 'Mr. Dursley']), person('Mr. Dursley', ['Vernon Dursley']))).toHaveLength(2);
    expect(merge(person('Mr. Dursley'), person('Uncle Vernon', ['Mr. Dursley']))).toHaveLength(1);
  });

  it('takes a new name, but not a poorer one', () => {
    expect(merge(person('Strider'), person('Aragorn', ['Strider']))).toEqual(['Aragorn']);
    expect(merge(person('Kwisatz Haderach', ['Paul']), person('Paul'))).toHaveLength(1);
    expect(merge(person('Eddard Stark', ['Ned']), person('Ned'))).toEqual(['Eddard Stark']);
    expect(merge(person('Hagrid'), person('Rubeus Hagrid'))).toEqual(['Rubeus Hagrid']);
  });

  it('drops a status copied into an arc’s name', () => {
    const arc = (name: string) => ({ name, status: 'active' as const, characters: [], summary: '' });
    const first = mergeDelta({ characters: [], summary: '' }, { updatedArcs: [arc('Letters')] });
    expect(mergeDelta(first, { updatedArcs: [arc('Letters [new]')] }).arcs).toHaveLength(1);
  });

  it('is not fooled by common words in aliases', () => {
    expect(merge(person('The Captain', ['the brown old seaman']), person('Taylor', ['old Taylor']))).toHaveLength(2);
  });

  it('keeps relatives apart when one is listed by surname', () => {
    expect(merge(person('Proudfoot', ['Old Odo Proudfoot', 'Odo Proudfoot']), person('Sancho Proudfoot'))).toHaveLength(2);
  });

  it.each([
    [person('Livesey'), person('Dr. Livesey')],
    [person('Proudfoot', ['Old Odo Proudfoot']), person('Odo Proudfoot')],
    [person('Trelawney', ['Squire Trelawney']), person('John Trelawney')],
    [person('Frodo', ['Frodo my lad']), person('Frodo Baggins')],
    [person('The Captain', ['Bill']), person('Billy Bones', ['Bill'])],
    [person('Trelawney'), person('Trelawny')],
  ])('joins two forms of one name', (a, b) => {
    expect(merge(a, b)).toHaveLength(1);
  });

  it('adds a separate entry when a short name could be either of two people', () => {
    expect(merge(person('Mary Bennet'), person('Jane Bennet'), person('Bennet'))).toHaveLength(3);
  });
});

it('recognizes an arc when the model copies its status into the name', () => {
  const arc = (name: string) => ({ name, status: 'active' as const, characters: ['Ned'], summary: '' });
  const once = mergeDelta({ characters: [], summary: '' }, { updatedArcs: [arc('Ned goes south [active]')] });
  expect(mergeDelta(once, { updatedArcs: [arc('Ned goes south'), arc('Ned goes south [active]')] }).arcs?.map((a) => a.name)).toEqual(['Ned goes south']);
});

it('does not take a different letter for a spelling', () => {
  expect(merge(person('Gildor'), person('Galdor'))).toHaveLength(2);
  expect(merge(person('Josep'), person('Father Joseph'))).toHaveLength(2);
});

it('lists each person in an arc once, however their name was written', () => {
  const who = (name: string, aliases: string[] = []) => ({ name, aliases, importance: 'main', status: 'alive', description: '', relationships: [] }) as unknown as Character;
  const arc = (characters: string[]) => ({ name: 'To Tar Valon', status: 'active' as const, characters, summary: '' });
  const once = mergeDelta({ characters: [who('Rand al’Thor'), who('Nynaeve al’Meara', ['Nynaeve'])], summary: '' }, { updatedArcs: [arc(["Rand al'Thor", 'Nynaeve'])] });
  expect(mergeDelta(once, { updatedArcs: [arc(['Rand al’Thor', 'Nynaeve al’Meara', 'Lan'])] }).arcs![0].characters).toEqual(['Rand al’Thor', 'Nynaeve al’Meara', 'Lan']);
});

it('keeps two people with one first name apart when both have a family, but not a byname', () => {
  const king = person('Robert', ['King Robert', 'Robert of the House Baratheon', 'Robert Baratheon']);
  const court = [person('Renly Baratheon'), person('Jon Arryn'), king];
  expect(merge(...court, person('Robert Arryn'))).toEqual(['Renly Baratheon', 'Jon Arryn', 'Robert', 'Robert Arryn']);
  expect(merge(...court, person('Robert Baratheon'))).toHaveLength(3);
  expect(merge(person('Viserys Targaryen'), person('Daenerys', ['Daenerys Stormborn']), person('Daenerys Targaryen'))).toHaveLength(2);
});

it('keeps the first name the reader knows', () => {
  const before = { characters: [{ name: 'Jim Holden', aliases: ['James Holden'] }], locations: [], arcs: [], summary: '' } as unknown as Parameters<typeof mergeDelta>[0];
  const after = mergeDelta(before, { updatedCharacters: [{ name: 'James Holden', aliases: [] }] as unknown as typeof before.characters });
  expect(after.characters.map((c) => c.name)).toEqual(['Jim Holden']);
});

it('finds what someone is listed as, unless two share the name', () => {
  const called = knownNames([{ name: 'Jim Holden', aliases: ['James Holden', 'Captain'] }, { name: 'Michio Pa', aliases: ['Captain'] }]);
  expect(['James Holden', 'Captain', 'Michio Pa', 'Nobody'].map(called)).toEqual(['Jim Holden', 'Captain', 'Michio Pa', 'Nobody']);
});

it('takes a namesake of someone dead for another person', () => {
  const before = { characters: [{ name: 'Lieutenant Kelly', aliases: [], status: 'dead', importance: 'secondary' }], locations: [], arcs: [], summary: '' } as unknown as Parameters<typeof mergeDelta>[0];
  const people = (status: string) => mergeDelta(before, { updatedCharacters: [{ name: 'Kelly', aliases: [], status }] as unknown as typeof before.characters }).characters;
  expect(people('alive')).toHaveLength(2);
  expect(people('dead')).toHaveLength(1);
});
