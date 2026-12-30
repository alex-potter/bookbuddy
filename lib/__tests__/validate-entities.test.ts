import { describe, expect, it } from 'vitest';
import type { Character } from '@/types';
import { validateCharactersAgainstText } from '../validate-entities';

const kept = (text: string, ...names: string[]) =>
  validateCharactersAgainstText(names.map((name) => ({ name, aliases: [] }) as unknown as Character), text).validated.map((c) => c.name);

describe('validateCharactersAgainstText', () => {
  it('keeps the hero of a chapter that never gives their surname', () => {
    expect(kept('Frodo ran. ‘Quick, Rand!’ cried Jon.', 'Frodo Baggins', "Rand al'Thor", 'Jon Snow')).toHaveLength(3);
    expect(kept('Holden’s coffee was cold.', 'James Holden')).toHaveLength(1);
  });

  it('drops people the chapter never names', () => {
    expect(kept('The captain and the old lord sat under a jon boat.', 'Jon Snow', 'Lord Eddard Stark', 'Captain Anomander Rake')).toEqual([]);
  });

  it('keeps people known only by description', () => {
    expect(kept('My mother was upstairs.', "Jim's mother")).toHaveLength(1);
  });
});
