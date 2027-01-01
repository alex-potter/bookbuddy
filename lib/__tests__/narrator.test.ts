import { expect, it } from 'vitest';
import type { Character } from '@/types';
import { isFirstPerson, nameNarrator, narratorOf } from '../narrator';

const person = (name: string, narrator?: boolean) => ({ name, aliases: [], importance: 'main', status: 'alive', narrator }) as unknown as Character;

it('knows a story told by someone who says "I" from one where people only say or think it', () => {
  expect(isFirstPerson('I walked down to the inn. The captain nodded.\n\nI sat by the fire. “Rum,” he said. I told him no, and I stood up.')).toBe(true);
  expect(isFirstPerson('“I walked. I sat. I stood. I told him,” said Holden.\n\n“I went home. I slept. I woke,” he added.\n\nHe left.')).toBe(false);
  expect(isFirstPerson('Paul stared. I must not fear. I will face my fear. I will permit it to pass.')).toBe(false);
  expect(isFirstPerson('‘I walked. I sat. I stood, and I didn’t say why. I told him,’ said Frodo. ‘I went home.’')).toBe(false);
  // A speech of several paragraphs leaves its quotation marks open.
  expect(isFirstPerson('“I walked. I sat.\n\n“I stood. I went home.\n\n“I slept,” said Gandalf.')).toBe(false);
});

it('gives the narrator of earlier chapters their name once it is known', () => {
  const known = { characters: [person('Narrator'), { ...person('Doctor'), relationships: [{ character: 'Narrator', relationship: 'patient' }] }], arcs: [{ characters: ['Narrator'] }] };
  const named = nameNarrator(known, person('Jim', true));
  expect(named.characters.map((c) => c.name)).toEqual(['Jim', 'Doctor']);
  expect(named.characters[1].relationships[0].character).toBe('Jim');
  expect(named.arcs[0].characters).toEqual(['Jim']);
  // Another narrator took over: Jim is somebody else.
  const both = { characters: [person('Narrator'), person('Jim')] };
  expect(nameNarrator(both, person('Jim', true))).toBe(both);
  expect(nameNarrator(known, person('Narrator', true))).toBe(known);
});

it('finds who the reply marked, or called the narrator', () => {
  expect(narratorOf([person('A'), person('B', true)])?.name).toBe('B');
  expect(narratorOf([person('A'), person('The narrator')])?.name).toBe('The narrator');
  expect(narratorOf([person('A')])).toBeUndefined();
});

it('works out who the narrator is when the reply does not say', () => {
  const text = 'I walked in. Landers looked up.\n\n“Bob,” Landers said, “sit down. Kevin called.”\n\nI sat.';
  const cast = [person('Dr. Landers'), person('Bob'), { ...person('Kevin'), importance: 'secondary' } as Character];
  expect(narratorOf(cast, text)?.name).toBe('Bob');
  expect(narratorOf([person('Bob'), person('Kevin')], text)).toBeUndefined();
  expect(narratorOf([person('Dr. Landers')], text)).toBeUndefined();
  // Left out of the reply, so nobody else will do.
  const inn = 'I sat down. The man they called Black Dog was there. Black Dog again! Then Black Dog left, and I stood up.';
  expect(narratorOf([person('Black Dog')], inn)).toBeUndefined();
});

it('hears a narrator who tells in the present, but not somebody’s thoughts', () => {
  const filler = 'The light is low and the corridor is long. ';
  expect(isFirstPerson(`I open my eyes. ${filler}I sit up and look around. I reach for the wall. ${filler}“I want to go,” she says. I nod. I follow her out.`)).toBe(true);
  expect(isFirstPerson(`Paul sat still. I must not fear, he thought. ${filler.repeat(20)}I know this place. I see it now. ${filler.repeat(20)}He rose and left.`)).toBe(false);
});
