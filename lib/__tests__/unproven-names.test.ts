import { expect, it } from 'vitest';
import type { Character } from '@/types';
import { otherNames } from '../names';
import { dropRemarks, separateListed, separateUnproven, useCommonNames } from '../unproven-names';

const person = (name: string, aliases: string[] = []) => ({ name, aliases, importance: 'main', status: 'alive' }) as unknown as Character;
const known = [person('Elan Morin', ['Betrayer of Hope']), person('Ned', ['Eddard Stark']), person('Strider')];
const names = (c: Character, text: string) => { const [r] = separateUnproven([c], known, text); return [r.name, ...(r.aliases ?? [])]; };

it('does not take the model’s word for who someone secretly is', () => {
  expect(names(person('Elan Morin', ['Betrayer of Hope', 'Ba’alzamon']), 'Hope left him. Fire lit the eyes of Ba’alzamon.')).toEqual(['Ba’alzamon']);
});

it('accepts a new name when the chapter has the old one too, or it can be told from the story', () => {
  expect(names(person('Strider', ['Aragorn']), 'Strider is Aragorn, son of Arathorn.')).toEqual(['Strider', 'Aragorn']);
  expect(names(person('Ned', ['Eddard Stark', 'Lord Stark']), 'Lord Stark frowned.')[0]).toBe('Ned');
  expect(names(person('Ned', ['the Hand']), 'The Hand rose.')[0]).toBe('Ned');
  expect(names(person('Ned', ['Hand']), 'Then the Hand rose.')[0]).toBe('Ned');
  expect(names(person('Ned'), 'He rose.')[0]).toBe('Ned');
});

it('stays with the separate person in later chapters', () => {
  const [r] = separateUnproven([person('Elan Morin', ['Ba’alzamon'])], [...known, person('Ba’alzamon')], 'Ba’alzamon laughed.');
  expect(r.name).toBe('Ba’alzamon');
});

it('drops a nickname that is someone else’s, unless the chapter uses it', () => {
  const cast = [person('Tommen', ['Prince Tommen']), person('Strider'), person('Robb', ['Young Wolf'])];
  const aliases = (c: Character, text: string) => separateUnproven([c], cast, text)[0].aliases;
  expect(aliases(person('Robert Arryn', ['Prince Tommen']), 'Robert Arryn wept.')).toEqual([]);
  expect(aliases(person('Aragorn', ['Strider']), 'Strider is Aragorn.')).toEqual(['Strider']);
  expect(aliases(person('Robb Stark', ['Young Wolf']), 'Robb Stark rode.')).toEqual(['Young Wolf']);
});

it('does not give two people in one reply each other’s names', () => {
  const twins = separateListed([person('Fred', ['George']), person('George', ['Fred', 'Weasley twin'])]);
  expect(twins.map((c) => c.aliases)).toEqual([[], ['Weasley twin']]);
  expect(separateListed([person('Tyrion Lannister', ['Tyrion']), person('Tyrion')])[0].aliases).toEqual(['Tyrion']);
});

it('calls people what the chapter calls them', () => {
  const name = (c: Character, text: string, before: Character[] = []) => useCommonNames([c], before, text)[0].name;
  const dune = `From the life of Muad’Dib. ${'Paul rose. '.repeat(6)}`;
  expect(name(person('Muad’Dib', ['Paul']), dune)).toBe('Paul');
  expect(name(person('Muad’Dib'), dune, [person('Paul', ['Muad’Dib'])])).toBe('Paul');
  expect(name(person('Aragorn', ['Strider']), 'Aragorn spoke. Aragorn, once Strider, left.', [person('Strider')])).toBe('Aragorn');
  expect(name(person('Jaime', ['Kingslayer']), 'The Kingslayer, the Kingslayer! Jaime laughed.')).toBe('Jaime');
  expect(name(person('Daenerys', ['Dany']), 'Dany '.repeat(20))).toBe('Daenerys');
  expect(name(person('Eddard Stark', ['Ned']), 'Ned rose. Ned sat. Eddard Stark.')).toBe('Eddard Stark');
  expect(name(person('Fred', ['Weasley']), 'Weasley! Weasley! Fred ran.', [person('Ron Weasley')])).toBe('Fred');
});

it('shows only other names that tell the reader something', () => {
  expect(otherNames('Canterbury bridge', ['bridge'])).toEqual([]);
  expect(otherNames('Jim Holden', ['Holden', 'XO', 'xo', 'Captain Holden'])).toEqual(['XO', 'Captain Holden']);
  expect(otherNames('Rocinante', ['Tachi', 'the Rocinante'])).toEqual(['Tachi']);
});

it('does not list a remark as a nickname', () => {
  const aliases = (given: string[], text: string, known: Character[] = []) => dropRemarks([person('Bob', given)], known, text)[0].aliases;
  expect(aliases(['Robert', 'rich guy', 'the stranger'], '“Hey, rich guy!” Robert saw the stranger. The stranger ate. “Stranger,” he said.')).toEqual(['Robert', 'the stranger']);
  expect(aliases(['the stranger'], 'The stranger was Bob.', [person('The Stranger')])).toEqual(['the stranger']);
  expect(aliases(['鲍勃'], '他来了。')).toEqual(['鲍勃']);
});

it('tells a newcomer from somebody of an earlier book', () => {
  const someone = (name: string, aliases: string[] = []) => ({ name, aliases }) as unknown as Parameters<typeof separateUnproven>[0][number];
  const known = [someone('Carlos Baca', ['Bull']), someone('Carlos Walker'), someone('Chan Bao-Zhi', ['Chan'])];
  const text = '“Firing now,” Josie said. Captain Chou thought of Carlos Walker.';
  const names = (c: ReturnType<typeof someone>, t = text) => separateUnproven([c], known, t).map((p) => p.name);
  expect(names(someone('Carlos Baca', ['Bull', 'Josie']))).toEqual(['Josie']);
  expect(names(someone('Chan Bao-Zhi', ['Captain Chou']))).toEqual(['Captain Chou']);
  expect(names(someone('Carlos Baca', ['Josie']), 'Carlos, whom they called Josie, met Carlos Walker.')).toEqual(['Carlos Baca']);
});
