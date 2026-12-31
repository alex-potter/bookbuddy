import { expect, it } from 'vitest';
import type { AnalysisResult, Character } from '@/types';
import { mergeDelta } from '../ai-shared';

const person = (name: string, aliases: string[] = []) => ({ name, aliases, importance: 'main', status: 'alive', currentLocation: 'Havana', relationships: [] }) as unknown as Character;
const names = (known: Character[], ...now: Character[]) => mergeDelta({ characters: known, summary: '' } as AnalysisResult, { updatedCharacters: now }).characters.map((c) => c.name);

it('keeps a copy of somebody apart from them', () => {
  expect(names([person('Carl')], person('Carl'), person('Alpha Carl'))).toEqual(['Carl', 'Alpha Carl']);
  expect(names([person('Carl'), person('Alpha Carl')], person('Carl'))).toEqual(['Carl', 'Alpha Carl']);
});

it('still takes a title, a first name or a surname for the same person', () => {
  expect(names([person('Livesey')], person('Livesey'), person('Dr. Livesey'))).toHaveLength(1);
  expect(names([person('Holden')], person('Jim Holden'))).toEqual(['Jim Holden']);
  expect(names([person('Rand')], person('Rand'), person('Rand al’Thor'))).toHaveLength(1);
  expect(names([person('Holden')], person('Holden'), person('Jim Holden', ['Holden']))).toHaveLength(1);
});
