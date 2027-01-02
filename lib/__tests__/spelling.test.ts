import { expect, it } from 'vitest';
import type { Character } from '@/types';
import { accentsAsKnown, spellAsIn, spellPlaces } from '../spelling';

const text = 'The galley was dark. In the galley, the galley lights hummed. The Amyrlin spoke. The Amyrlin rose. The Amyrlin left. They moved toward it, toward it, toward the hallway.';

it('spells a new place as the chapter does', () => {
  const fix = spellAsIn(text, ['Old gallerie']);
  expect(['Rocinante gallery', "Amirlyn Seat's chambers", 'Rocinante galley'].map(fix)).toEqual(['Rocinante galley', "Amyrlin Seat's chambers", 'Rocinante galley']);
  // Other words, plurals, and names the reader knows.
  expect(['clock tower', 'hallways', 'Old gallerie'].map(fix)).toEqual(['clock tower', 'hallways', 'Old gallerie']);
  expect(spellAsIn('One galley.', [])('gallery')).toBe('gallery');
  expect(['Rocinante gallery', 'Rocinate ops deck'].map(spellAsIn('One galley.', ['Rocinante galley']))).toEqual(['Rocinante galley', 'Rocinante ops deck']);
});

it('follows the name wherever people are', () => {
  const r = spellPlaces({ updatedLocations: [{ name: 'gallery', description: '' }], updatedCharacters: [{ name: 'Alex', currentLocation: 'gallery', stops: ['cockpit', 'gallery'] } as unknown as Character] }, [], text);
  expect([r.updatedLocations?.[0].name, r.updatedCharacters?.[0].currentLocation, r.updatedCharacters?.[0].stops]).toEqual(['galley', 'galley', ['cockpit', 'galley']]);
});

it('keeps the accents the reader knows a name by', () => {
  const known = [{ name: 'Paolo Cortazár', aliases: [] }];
  expect(accentsAsKnown('Cortázar smiled.', known)('Dr. Cortázar and Paolo')).toBe('Dr. Cortazár and Paolo');
  expect(accentsAsKnown('CORTAZÁR, said the sign.', known)('CORTAZÁR')).toBe('CORTAZÁR');
  expect(accentsAsKnown('Cortázar met Cortazár.', known)('Cortázar')).toBe('Cortázar');
});

it('writes an apostrophe as the reader knows it, or else as the book does', () => {
  const fix = accentsAsKnown('Bran al’Vere met Ban al’Seen. “They’re here.”', [{ name: "Tam al'Thor", aliases: [] }]);
  expect(["Bran al'Vere", 'Tam al’Thor', "Ban al'Seen", "Bran's inn"].map(fix)).toEqual(['Bran al’Vere', "Tam al'Thor", 'Ban al’Seen', "Bran's inn"]);
});
