import { describe, expect, it } from 'vitest';
import type { Character } from '@/types';
import { keepTalkedAbout, narration } from '../talked-about';

const person = (name: string, currentLocation: string, more: Partial<Character> = {}) => ({ name, aliases: [], status: 'alive', currentLocation, lastSeen: 'One', ...more }) as unknown as Character;

describe('narration', () => {
  it('leaves out speech in every style of quotation mark, but not apostrophes', () => {
    expect(narration('“Is Sam here?” asked Bo. "No," said Al. “He left.')).not.toMatch(/Sam|No|left/);
    expect(narration('‘I don’t see Sam,’ said Bo’s friend. ‘Nor I.\n\n‘Nor Frodo.’ Al sat.').replace(/\s+/g, ' ').trim()).toBe('said Bo’s friend. Al sat.');
  });
});

describe('keepTalkedAbout', () => {
  const known = [person('Sam Gamgee', 'Emyn Muil'), person('Boromir', 'Amon Hen'), person('Aragorn', 'Amon Hen', { aliases: ['Strider'] })];
  const text = '‘Sam has gone with Frodo,’ said Strider. ‘And Boromir is dead.’ He wept.';
  const updated = [
    person('Sam Gamgee', 'Parth Galen', { lastSeen: 'Two', stops: ['Parth Galen'] }), person('Boromir', 'Unknown', { status: 'dead' }),
    person('Aragorn', 'Parth Galen', { lastSeen: 'Two' }), person('Lugdush', 'Fangorn'),
  ];

  it('moves only people the narrator names, but believes other news', () => {
    const { characters, talkedAbout } = keepTalkedAbout(updated, known, text);
    expect(characters.map((c) => c.currentLocation)).toEqual(['Emyn Muil', 'Amon Hen', 'Parth Galen', 'Fangorn']);
    expect(characters[0]).toMatchObject({ lastSeen: 'One', stops: [] });
    expect(characters[1].status).toBe('dead');
    expect([...talkedAbout]).toEqual(['Sam Gamgee', 'Boromir']);
  });
});
