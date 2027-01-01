import { expect, it } from 'vitest';
import type { Character } from '@/types';
import { missingPeople } from '../missing-people';
import { nameParts } from '../names';
import { keepTalkedAbout } from '../talked-about';

const person = (name: string, currentLocation: string) => ({ name, aliases: [], currentLocation, status: 'alive', importance: 'secondary' }) as unknown as Character;

it('two letters can be a name', () => {
  expect(nameParts('Michio Pa')).toEqual(['michio', 'pa']);
  expect(nameParts('Pa’s')).toEqual(['pa']);
  expect(nameParts('He')).toEqual([]);
  expect(nameParts('UN')).toEqual([]);
  expect(nameParts('In the Ring')).toEqual(['ring']);
  expect(nameParts('Dr. Jo')).toEqual(['jo']);
});

it('somebody called Pa moves like everybody else, and is missed', () => {
  const text = 'Pa floated in behind him. “We should go,” Pa said. Pa nodded. Pa looked at Bull. He said nothing. He nodded. He looked away.';
  const known = [person('Pa', 'bar')];
  expect(keepTalkedAbout([person('Pa', 'medical bay')], known, text).characters[0].currentLocation).toBe('medical bay');
  expect(missingPeople(text, [], known)).toEqual(['Pa']);
});
