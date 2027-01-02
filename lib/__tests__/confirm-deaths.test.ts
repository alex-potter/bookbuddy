import { describe, expect, it } from 'vitest';
import type { AnalysisResult, Character } from '@/types';
import { mergeDelta } from '../ai-shared';
import { applyFates, newlyDead, applyReports, reportedDead, wokenUp } from '../confirm-deaths';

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

describe('deaths the analysis missed', () => {
  const people = (...list: Array<[string, string?, string?]>) => ({ summary: '', characters: list.map(([name, alias, status = 'alive']) => ({ name, status, importance: 'secondary', aliases: alias ? [alias] : undefined })) }) as unknown as AnalysisResult;
  const names = (r: AnalysisResult, text: string) => reportedDead(r, text).map((c) => c.name);
  it('notices when the text speaks of one', () => {
    const r = people(['Baron Vladimir Harkonnen', 'Baron'], ['Rabban'], ['Feyd-Rautha Harkonnen'], ['Stilgar']);
    expect(names(r, '“You’ve found the body of the old Baron,” Paul said.')).toEqual(['Baron Vladimir Harkonnen']);
    expect(names(r, 'Stilgar cleared his throat, said: “Rabban, too, is dead.”')).toEqual(['Rabban']);
    expect(names(r, 'Stilgar killed time. Rabban is deadly.')).toEqual([]);
    // Two are called Harkonnen.
    expect(names(r, 'Harkonnen is dead.')).toEqual([]);
  });
  it('takes only a plain answer with words from the chapter', () => {
    const r = people(['Rabban']), text = 'He said: “Rabban, too, is dead.”', answer = (fate: string, quote: string) => applyReports(r, r.characters, [{ name: 'Rabban', fate, quote }], text).characters[0].status;
    expect(answer('dead', 'Rabban, too, is dead.')).toBe('dead');
    expect(answer('unclear', 'Rabban, too, is dead.')).toBe('alive');
    expect(answer('dead', 'Rabban was killed by the crowd.')).toBe('alive');
    expect(answer('dead', 'He said')).toBe('alive');
  });
});

it('sees that somebody left for dead is up and about', () => {
  const unsure = result(person('Tanaka', 'uncertain')), status = (from: AnalysisResult, text: string) => wokenUp(from, unsure, text).characters[0].status;
  expect(status(unsure, 'Tanaka nodded. '.repeat(8))).toBe('alive');
  expect(status(unsure, 'Tanaka nodded, in his memory.')).toBe('uncertain');
  // Shot at the end of this very chapter.
  expect(status(result(person('Tanaka', 'alive')), 'Tanaka nodded. '.repeat(8))).toBe('uncertain');
});
