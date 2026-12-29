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
    score(characters, chapter).filter((f) => f.outcome === 'wrong').map((f) => `${f.category}: ${f.detail}`);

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
    ]);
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
});
