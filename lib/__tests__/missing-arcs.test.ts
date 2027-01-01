import { describe, expect, it } from 'vitest';
import type { AnalysisResult, Character } from '@/types';
import { openArcs, peopleWithoutArc } from '../missing-arcs';

const person = (name: string, importance: Character['importance'] = 'main', aliases: string[] = []) => ({ name, importance, aliases }) as unknown as Character;
const arc = (status: 'active' | 'resolved', ...characters: string[]) => ({ name: characters.join(), status, characters, summary: '' });

describe('peopleWithoutArc', () => {
  const result = {
    characters: [person('Paran'), person('Kruppe'), person('Crokus Younghand', 'main', ['Crokus']), person('Rallick'), person('Innkeeper', 'minor')],
    arcs: [arc('active', 'Paran'), arc('resolved', 'Kruppe', 'Rallick')], summary: '',
  } as AnalysisResult;
  const names = (...present: string[]) => peopleWithoutArc(result, new Set(present)).map((c) => c.name);

  it('notices a new cast, and leaves the rest alone', () => {
    expect(names('Kruppe', 'Crokus Younghand', 'Rallick', 'Innkeeper')).toEqual(['Kruppe', 'Crokus Younghand', 'Rallick']);
    expect(names('Paran', 'Kruppe')).toEqual([]);
    expect(names('Kruppe', 'Innkeeper')).toEqual([]);
    expect(peopleWithoutArc({ ...result, arcs: [arc('active', 'crokus')] }, new Set(['Crokus Younghand', 'Kruppe']))).toEqual([]);
  });
});

it('forgets storylines that ended long ago, and no others', () => {
  const arcs = [arc('resolved', 'old'), arc('active', 'open'), ...['a', 'b', 'c', 'd', 'e'].map((n) => arc('resolved', n))];
  expect(openArcs(arcs).map((a) => a.name)).toEqual(['open', 'a', 'b', 'c', 'd', 'e']);
});
