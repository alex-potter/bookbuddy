import { describe, expect, it } from 'vitest';
import type { AnalysisResult, Character } from '@/types';
import { applyClaim, verifyFacts, type AskFn, type Claim } from '../claims';
import { findQuote, hasPassageLike } from '../find-quote';

const person = (name: string, extra: Partial<Character> = {}): Character => ({
  name, aliases: [], importance: 'main', status: 'alive', lastSeen: '', currentLocation: 'Unknown',
  description: '', relationships: [], recentEvents: '', ...extra,
});
const claim = (extra: Partial<Claim>): Claim => ({ subject: 'A', place: '', placeQuote: '', status: 'unclear', statusQuote: '', ...extra });
const analysis = (...characters: Character[]): AnalysisResult => ({ characters, summary: '' });

/** Fake model: canned reply per step. */
const model = (replies: Record<string, unknown>): AskFn => async <T,>(_s: string, _p: string, label: string) => (replies[label] ?? null) as T | null;

describe('findQuote', () => {
  const text = ['He said, “It’s cold—very cold.”', 'Mara rowed to Orrin at dawn.'];
  it('ignores punctuation, finds the paragraph, and rejects invented quotes', () => {
    expect(findQuote(text, "It's cold, very cold")).toBe(0);
    expect(findQuote(text, 'Mara rowed ... at dawn')).toBe(1);
    expect(findQuote(text, 'Mara rowed to Saltmere')).toBe(-1);
    expect(findQuote(text, 'Mara')).toBe(-1);
  });
});

describe('applyClaim', () => {
  const before = { status: 'dead' as const, currentLocation: 'Inn' };
  it('keeps the last state unless the text supports a change', () => {
    expect(applyClaim(before, { status: 'alive' }, null)).toEqual(before);
    expect(applyClaim(before, { status: 'alive' }, claim({}))).toEqual(before);
    expect(applyClaim(before, { status: 'alive' }, claim({ place: 'Roke', status: 'alive' }))).toEqual({ status: 'alive', currentLocation: 'Roke' });
  });
  it('does not accept a death without evidence', () => {
    expect(applyClaim(undefined, { status: 'dead' }, claim({})).status).toBe('uncertain');
    expect(applyClaim(undefined, { status: 'alive' }, claim({ status: 'dead' })).status).toBe('dead');
  });
});

describe('verifyFacts', () => {
  const text = 'Mara rowed to Orrin at dawn.\n\nTobias Reed was dead by the well.';

  const state = (reply: Partial<Claim>, ...people: Character[]) =>
    verifyFacts({ ...analysis(...people), locations: [{ name: 'Orrin', description: '' }] } as AnalysisResult, null, text, model({ 'claims-state': reply }));

  it('uses quoted answers, in the tracked spelling, and drops invented ones', async () => {
    const good = await state({ place: 'the Orrin', placeQuote: 'Mara rowed to Orrin', status: 'alive', statusQuote: 'Mara rowed to Orrin' }, person('Mara'));
    expect(good.result.characters[0]).toMatchObject({ status: 'alive', currentLocation: 'Orrin' });
    const bad = await state({ place: 'Gont', placeQuote: 'Mara sailed for Gont', status: 'dead', statusQuote: 'Mara drowned at sea' }, person('Mara'));
    expect(bad.result.characters[0]).toMatchObject({ status: 'alive', currentLocation: 'Unknown' });
  });

  it('accepts a death only with a real quote', async () => {
    const reed = person('Tobias Reed', { status: 'dead' });
    expect((await state({ status: 'dead', statusQuote: 'Tobias Reed was dead' }, reed)).result.characters[0].status).toBe('dead');
    expect((await state({ status: 'dead', statusQuote: 'Tobias drowned at sea' }, reed)).result.characters[0].status).toBe('uncertain');
  });

  it("rejects another person's death, and a place nothing else points to", async () => {
    const { result } = await state({ place: 'Gont', placeQuote: 'rowed to Orrin at dawn', status: 'dead', statusQuote: 'Tobias Reed was dead' }, person('Mara'), person('Tobias Reed'));
    expect(result.characters.map((c) => [c.status, c.currentLocation])).toEqual([['alive', 'Unknown'], ['dead', 'Unknown']]);
  });

  it('finds people the text calls by part of their name', async () => {
    const { result } = await state({ place: 'Orrin', placeQuote: 'Mara rowed to Orrin' }, person('Mara Venn'));
    expect(result.characters[0].currentLocation).toBe('Orrin');
  });

  it('takes a second look at a death the first question missed', async () => {
    const { result } = await verifyFacts(analysis(person('Tobias Reed', { status: 'dead' })), null, text,
      model({ 'claims-state': { status: 'unclear' }, 'claims-death': { quote: 'Tobias Reed was dead', status: 'dead' } }));
    expect(result.characters[0].status).toBe('dead');
  });

  it('does not ask about characters the chapter never mentions', async () => {
    const { claims } = await state({ place: 'Orrin', placeQuote: 'Mara rowed to Orrin' }, person('Mara'), person('Quill'));
    expect(claims.map((c) => c.subject)).toEqual(['Mara']);
  });

  it('gives a nickname to the person the text means, not the one it was listed under', async () => {
    const chapter = '“Bill,” said Black Dog. The captain gasped.';
    const input = analysis(person('Captain'), person('Black Dog', { aliases: ['Bill'] }));
    const { result } = await verifyFacts(input, null, chapter, model({ 'claims-alias': { person: 'Captain' } }));
    expect(result.characters.map((c) => c.aliases)).toEqual([['Bill'], []]);
    const unclear = await verifyFacts(input, null, chapter, model({ 'claims-alias': { person: 'unclear' } }));
    expect(unclear.result.characters.map((c) => c.aliases)).toEqual([[], []]);
  });

  it('merges one person listed under two names, keeping their history', async () => {
    const previous = analysis(person('Captain', { currentLocation: 'Inn' }));
    const input = analysis(person('Captain', { aliases: ['Billy Bones'] }), person('Billy Bones'), person('Jim'));
    const { result } = await verifyFacts(input, previous, 'Billy Bones slept.', model({ 'claims-alias': { person: 'Captain' } }));
    expect(result.characters.map((c) => c.name)).toEqual(['Captain', 'Jim']);
    expect(result.characters[0]).toMatchObject({ aliases: ['Billy Bones'], currentLocation: 'Inn' });
  });
});

it('knows a passage quoted from memory, but not one made up from its words', () => {
  const text = 'Paul heard a footstep.\n\nThufir Hawat slipped quietly into the training room of Castle Caladan, and closed the door. ' + 'Nothing stirred. '.repeat(40) + 'The baron laughed.';
  expect(hasPassageLike(text, 'Hawat slipped into the training room at Castle Caladan')).toBe(true);
  expect(hasPassageLike(text, 'The baron closed the door of the training room, and nothing stirred')).toBe(true);
  expect(hasPassageLike(text, 'The baron laughed at Thufir Hawat in Castle Caladan')).toBe(false);
  expect(hasPassageLike(text, 'the door')).toBe(false);
});
