import { describe, expect, it } from 'vitest';
import type { Character } from '@/types';
import { missingPeople } from '../missing-people';

const person = (name: string, aliases: string[] = []) => ({ name, aliases }) as unknown as Character;

const TEXT = `Mrs. Medlock looked at the child. “Well,” said Mrs. Medlock, “here we are.” Medlock sat down. Mary said nothing.
Mary turned away. Then Mary slept. Then said the Elves a word. The Elves sang. The Elves laughed, said the Elves.
Rivendell lay below. Rivendell was fair. Rivendell slept. Nobody knew. Nobody said it. Nobody came. I’ll go, I’ll say.
“Strider!” Strider stood. ‘Come,’ said Strider. Strider shrugged. Pitcher bowed.`;

describe('missingPeople', () => {
  it('finds those who speak and act but were left out, and no places, peoples or stray words', () => {
    expect(missingPeople(TEXT, [person('Mary Lennox')], []).sort()).toEqual(['Medlock', 'Strider']);
    expect(missingPeople(TEXT, [person('Mary Lennox'), person('Mrs. Medlock'), person('Aragorn', ['Strider'])], [])).toEqual([]);
  });

  it('gives the full name of someone already known, unless several people share it', () => {
    expect(missingPeople(TEXT, [person('Mary Lennox'), person('Strider')], [person('Sarah Medlock')])).toEqual(['Sarah Medlock']);
    expect(missingPeople(TEXT, [person('Mary Lennox'), person('Strider')], [person('Sarah Medlock'), person('John Medlock')])).toEqual([]);
  });
});
