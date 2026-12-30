import { expect, it } from 'vitest';
import type { Character } from '@/types';
import { separateUnproven } from '../unproven-names';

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
