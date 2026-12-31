import { expect, it } from 'vitest';
import type { AnalysisResult, Character, ChapterEvent, Snapshot } from '@/types';
import { groundMoments } from '../moments';
import { momentsOf, upToMoment } from '../partway';

const person = (name: string, more: Partial<Character> = {}) => ({ name, aliases: [], importance: 'main', status: 'alive', lastSeen: '', currentLocation: 'Island', description: '', relationships: [], recentEvents: '', ...more }) as Character;
const text = `Mara rowed to the old pier in the rain. A hooded stranger was waiting for her there, and he said nothing at all.
Then they crossed the black water together in the small boat. On the island he took off his hood. "I am Corin," said the man, and Mara wept.`;
const before: AnalysisResult = { summary: '', characters: [person('Mara', { currentLocation: 'Hut' }), person('Tobin')], locations: [{ name: 'Hut', description: '' }] };
const after: AnalysisResult = { summary: 'All of it', characters: [person('Mara'), person('Corin', { aliases: ['the stranger'] }), person('Tobin')], locations: ['Hut', 'pier', 'boat', 'Island'].map((name) => ({ name, description: '' })) };
const pier = { quote: 'Mara rowed to the old pier in the rain', what: 'Mara rows to the pier.', place: 'pier', people: ['Mara'] };
const boat = { quote: 'they crossed the black water together', what: 'She crosses the water with a stranger.', place: 'boat', people: ['Mara', 'Corin', 'Nobody'] };
const hood = { quote: 'On the island he took off his hood', what: 'The stranger is Corin.', place: 'Island', people: ['Mara', 'Corin'] };
const ground = (...raw: object[]) => groundMoments(raw, text, before, after);

it('puts moments in the order of the text', () => {
  expect(ground(hood, pier, boat).map((m) => m.place)).toEqual(['pier', 'boat', 'Island']);
});

it('leaves out who is not named yet, and drops a moment that names them', () => {
  expect(ground(pier, boat, hood)[1].people).toEqual(['Mara']);
  expect(ground(pier, { ...boat, what: 'She crosses the water with Corin.' }, hood).map((m) => m.place)).toEqual(['pier', 'Island']);
  expect(ground(hood)[0].people).toEqual(['Mara', 'Corin']);
});

it('drops names from outside the book and quotes that are not in the text', () => {
  expect(ground({ ...pier, what: 'Mara flees from Sauron.' })).toEqual([]);
  expect(ground({ ...pier, quote: 'the dragon burned the whole town' })).toEqual([]);
  expect(ground({ ...pier, quote: 'Mara rowed' })).toEqual([]);
  expect(groundMoments(undefined, text, before, after)).toEqual([]);
});

it('forgives a wrong word in a quote, and keeps names known from before', () => {
  expect(ground({ ...pier, quote: 'Mara slowly rowed to the old pier', what: 'Mara leaves Tobin and rows to the pier.' })).toHaveLength(1);
});

const snap: Snapshot = { index: 2, result: after, events: [{ characters: ['Mara', 'Corin'], moments: ground(pier, boat, hood) } as unknown as ChapterEvent] };

it('asks about what happens, and shows only that much', () => {
  expect(momentsOf(snap).map((m) => m.what)).toEqual(['Mara rows to the pier.', 'She crosses the water with a stranger.', 'The stranger is Corin.']);
  const half = upToMoment(before, snap, 1);
  expect(half.result.characters.map((c) => [c.name, c.currentLocation, c.stops])).toEqual([['Mara', 'boat', ['pier', 'boat']], ['Tobin', 'Island', undefined]]);
  expect(half.result.summary).toBe('Mara rows to the pier. She crosses the water with a stranger.');
  expect(JSON.stringify(half)).not.toMatch(/Corin|All of it/);
});

it('falls back on arrivals when a chapter has fewer than two', () => {
  const one = { ...snap, events: [{ characters: ['Mara'], moments: ground(pier) } as unknown as ChapterEvent] };
  expect(momentsOf(one)).toEqual([{ place: 'Island', people: ['Mara'] }]);
});

it('follows people who were renamed afterwards', () => {
  const renamed = { ...snap, result: { ...after, characters: [person('Mara Voss', { aliases: ['Mara'] })] } };
  expect(momentsOf(renamed)[0].people).toEqual(['Mara Voss']);
});
