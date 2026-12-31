import { expect, it } from 'vitest';
import type { AnalysisResult, Character } from '@/types';
import { mergeDelta } from '../ai-shared';
import { applyFates, newlyDead } from '../confirm-deaths';

const person = (name: string, status: string, more: Partial<Character> = {}) => ({ name, aliases: [], importance: 'main', status, currentLocation: '', ...more }) as unknown as Character;
const result = (...characters: Character[]): AnalysisResult => ({ characters, summary: '' });
const before = result(person('Amos', 'alive'), person('Miller', 'dead'), person('Guard', 'alive', { importance: 'minor' }), person('Prax', 'unknown'));
const after = result(person('Amos Burton', 'dead', { aliases: ['Amos'] }), person('Miller', 'dead'), person('Guard', 'dead', { importance: 'minor' }), person('Prax', 'dead'), person('Stranger', 'dead'));

it('asks about people the reader knew alive, unless they are minor', () => {
  expect(newlyDead(before, after).map((c) => c.name)).toEqual(['Amos Burton', 'Prax']);
  expect(newlyDead(null, after)).toEqual([]);
});

it('believes a death only if the second look agrees', () => {
  const asked = newlyDead(before, after), status = (fates?: object[]) => applyFates(after, asked, fates, before).characters.map((c) => c.status);
  expect(status([{ name: 'Amos', fate: 'unclear' }, { name: 'Prax', fate: 'dead' }, { name: 'Miller', fate: 'alive' }])).toEqual(['uncertain', 'dead', 'dead', 'dead', 'dead']);
  expect(status([{ name: 'Amos Burton', fate: 'alive' }, { name: 'Prax', fate: 'unclear' }])).toEqual(['alive', 'dead', 'dead', 'unknown', 'dead']);
  expect(status(undefined)).toEqual(['dead', 'dead', 'dead', 'dead', 'dead']);
});

it('takes a blow at the very end of a chapter for a cliffhanger', () => {
  const blow = 'He was slapped forward onto the metal decking with a wet crunch.', later = ' They waited in the dark for a long time.'.repeat(60);
  const status = (text: string, quote = blow) => applyFates(after, newlyDead(before, after), [{ name: 'Amos', fate: 'dead', quote }], before, text).characters[0].status;
  expect(status(`Amos ran. ${later} ${blow} Then it was dark.`)).toBe('uncertain');
  expect(status(`Amos ran. ${blow} ${later}`)).toBe('dead');
  expect(status(`${later} Amos was dead before he fell.`, 'Amos was dead before he fell.')).toBe('dead');
});

it('leaves the dead alone, even if a living relative is called the same', () => {
  const duke = person('Leto', 'dead', { aliases: ['my Lord', 'Sire'] }), son = person('Paul', 'alive', { aliases: ['Sire', 'my Lord'] });
  expect(newlyDead(result(duke, son), result(duke, son))).toEqual([]);
  expect(newlyDead(result(son, { ...duke, status: 'alive' }), result(duke, son)).map((c) => c.name)).toEqual(['Leto']);
});

it('keeps the dead dead when others wonder about them, but lets them return', () => {
  const status = (now: string) => mergeDelta(result(person('Leto', 'dead')), { updatedCharacters: [person('Leto', now)] }).characters[0].status;
  expect(['uncertain', 'unknown', 'dead', 'alive'].map(status)).toEqual(['dead', 'dead', 'dead', 'alive']);
});
