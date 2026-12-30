import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AnalysisResult, Character } from '../types';
import { scoreChapter, summarize, type BookLabels } from './score';

const fixtures = join(__dirname, 'fixtures');
const load = (book: string): BookLabels => JSON.parse(readFileSync(join(fixtures, book, 'labels.json'), 'utf8'));

describe.each(readdirSync(fixtures))('%s answer key', (book) => {
  const labels = load(book);
  const texts = labels.chapters.map((c) => readFileSync(join(fixtures, book, c.text), 'utf8'));

  it.each(labels.chapters.map((c, i) => [c.title, i] as const))('is supported by the text: %s', (_title, i) => {
    const chapter = labels.chapters[i];
    const soFar = texts.slice(0, i + 1).join('\n');
    for (const [id, c] of Object.entries(chapter.characters)) {
      expect(labels.names, id).toHaveProperty(id);
      expect(soFar, `${id} status`).toContain(c.evidence);
      if (c.location) expect(soFar, `${id} location`).toContain(c.locationEvidence);
    }
    for (const name of chapter.forbidden) expect(soFar).not.toMatch(new RegExp(`\\b${name}\\b`));
    for (const { between } of chapter.relations) for (const id of between) expect(chapter.characters).toHaveProperty(id);
    for (const p of chapter.places) expect(labels.placeNames).toHaveProperty(p);
    const inside = { ...labels.inside, ...chapter.inside };
    for (const { place, in: outer, evidence } of chapter.nested ?? []) {
      expect(soFar, `${place} in ${outer}`).toContain(evidence);
      for (const p of place.split('|')) for (const o of outer.split('|')) if (p !== o) expect(inside[p], p).toContain(o);
    }
    for (const [p, above] of Object.entries(inside)) for (const id of [p, ...above]) expect(labels.placeNames).toHaveProperty(id);
  });
});

describe('scoreChapter', () => {
  const labels = load('treasure-island');
  const person = (name: string, extra: Partial<Character> = {}): Character => ({
    name, aliases: [], importance: 'main', status: 'alive', lastSeen: '', currentLocation: 'Admiral Benbow',
    description: '', relationships: [], recentEvents: '', ...extra,
  });
  const score = (characters: Character[], chapter = 2) =>
    scoreChapter({ characters, locations: [{ name: 'Admiral Benbow Inn', description: '' }], summary: '' } as AnalysisResult, labels, chapter);
  const wrong = (characters: Character[], chapter?: number) =>
    score(characters, chapter).filter((f) => f.outcome === 'wrong' && f.category !== 'linked').map((f) => `${f.category}: ${f.detail}`);

  it('accepts a correct entry', () => {
    expect(wrong([person('Billy Bones', { aliases: ['the captain'], status: 'dead' })])).toEqual([]);
  });

  it('catches a wrong status, location, duplicate, bad merge and invented person', () => {
    expect(wrong([
      person('The Captain'),
      person('Billy Bones', { status: 'dead' }),
      person('Jim Hawkins', { currentLocation: 'Bristol', aliases: ['Black Dog'] }),
      person('Zebedee'),
    ])).toEqual([
      expect.stringContaining('duplicates'),
      expect.stringContaining('alias belonging to blackdog'),
      expect.stringContaining('Zebedee'),
      expect.stringContaining('location: jim'),
      expect.stringContaining('status: captain: alive'),
      expect.stringContaining('jim never went to "Bristol"'),
    ]);
  });

  it('checks the places someone passed through, in order', () => {
    const stops = (list: string[]) => scoreChapter({ characters: [person('Jim Hawkins', { stops: list })], summary: '' }, labels, 1)
      .filter((f) => f.category === 'stops').map((f) => f.outcome);
    expect(stops(['Parlour', 'Bar', 'Parlour', 'Upstairs'])).toEqual(['right', 'right', 'right', 'right']);
    expect(stops(['Bar', 'Parlour', 'Hamlet'])).toEqual(['missed', 'right', 'right', 'missed', 'wrong']);
  });

  it('flags names the reader has not met yet, even in descriptions', () => {
    expect(wrong([person('The Captain', { description: 'Later revealed as Billy Bones' })], 0)).toEqual(['outside-knowledge: mentions "Billy Bones"']);
  });

  it('catches contradictory relationships and excluded locations', () => {
    expect(wrong([person('Mrs. Hawkins', { relationships: [{ character: 'Jim', relationship: 'Daughter' }] })])).toEqual([expect.stringContaining('relationship: jim')]);
    const oz = load('wizard-of-oz');
    const findings = scoreChapter({ characters: [person('Dorothy', { currentLocation: 'Inside the house (cyclone cellar)' })], summary: '' }, oz, 1);
    expect(findings).toContainEqual(expect.objectContaining({ category: 'location', outcome: 'wrong' }));
  });

  it('counts unknowns as missed rather than wrong', () => {
    const findings = score([person('Jim', { currentLocation: 'Unknown' })]);
    expect(findings).toContainEqual({ category: 'location', outcome: 'missed', detail: 'jim' });
    expect(summarize(findings).precision).toBe(1);
  });

  it('reads rooms as part of the building they are in, and flags wrong or missing parents', () => {
    const locations = [
      { name: 'Admiral Benbow Inn', description: '' },
      { name: 'Admiral Benbow parlour', parentLocation: 'Admiral Benbow Inn', description: '' },
      { name: 'Black Hill Cove', parentLocation: 'Admiral Benbow Inn', description: '' },
    ];
    const findings = scoreChapter({
      characters: [person('Jim', { currentLocation: 'Admiral Benbow parlour' }), person('Black Dog', { currentLocation: 'a ditch' })], locations, summary: '',
    }, labels, 2).map((f) => `${f.category} ${f.outcome}: ${f.detail}`);
    expect(findings).toContain('location right: jim');
    expect(findings).toContain('inside right: parlour in benbow');
    expect(findings).toContain('inside missed: benbow in cove');
    expect(findings).toContain('inside wrong: "Black Hill Cove" in "Admiral Benbow Inn"');
    expect(findings).toContainEqual(expect.stringContaining('linked wrong: Black Dog'));
  });
});
