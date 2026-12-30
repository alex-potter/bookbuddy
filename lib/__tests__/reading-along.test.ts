import { describe, expect, it } from 'vitest';
import type { AnalysisResult, Character, LocationInfo, Snapshot, StoredBookState } from '@/types';
import { mergeDelta } from '../ai-shared';
import { applyEdit } from '../apply-edit';
import { parseEpub } from '../epub-parser';
import { isSameBook, nextStep } from '../next-chapter';
import { buildCharacterMap } from '../place-layout';
import { renameCharacter, setParentLocation } from '../propagate-edit';

const person = (name: string, currentLocation = 'Shire', lastSeen = '') =>
  ({ name, aliases: [], importance: 'main', status: 'alive', currentLocation, lastSeen, description: '', relationships: [], recentEvents: '' }) as Character;
const result = (...characters: Character[]): AnalysisResult => ({ characters, summary: '', locations: [{ name: 'Shire', description: '' }, { name: 'Bree', description: '' }] });

describe('applyEdit', () => {
  const state = {
    lastAnalyzedIndex: 1, container: { books: [], unassignedChapters: [] },
    result: result(person('Frodo'), person('Sam')),
    snapshots: [{ index: 0, result: result(person('Frodo')) }, { index: 1, result: result(person('Frodo'), person('Sam')) }],
  } as StoredBookState;
  const names = (r: AnalysisResult) => r.characters.map((c) => c.name);

  it('keeps later chapters when an earlier one is edited', () => {
    const rename = renameCharacter('Frodo', 'Mr. Underhill');
    const next = applyEdit(state, 0, rename(state.snapshots[0].result), rename);
    expect(names(next.result)).toEqual(['Mr. Underhill', 'Sam']);
    expect(next.snapshots.map((s) => names(s.result))).toEqual([['Mr. Underhill'], ['Mr. Underhill', 'Sam']]);
    expect(names(applyEdit(state, 0, result(person('Bilbo'))).result)).toEqual(['Frodo', 'Sam']);
  });

  it('updates both the current state and its chapter when editing the latest', () => {
    const next = applyEdit(state, null, result(person('Bilbo')));
    expect(names(next.result)).toEqual(['Bilbo']);
    expect(next.snapshots.map((s) => names(s.result))).toEqual([['Frodo'], ['Bilbo']]);
  });
});

describe('nextStep', () => {
  const base = { chapters: [2, 3, 4, 6], readable: () => true };
  it('offers the next included chapter, skipping excluded ones', () => {
    expect(nextStep({ ...base, lastAnalyzed: 3 })).toEqual({ target: 4, toAnalyze: 1 });
    expect(nextStep({ ...base, lastAnalyzed: 4 })).toEqual({ target: 6, toAnalyze: 1 });
    expect(nextStep({ ...base, lastAnalyzed: 6 })).toBeNull();
  });
  it('catches up to a bookmark moved ahead, and only reveals chapters already analyzed', () => {
    expect(nextStep({ ...base, lastAnalyzed: 2, bookmark: 6 })).toEqual({ target: 6, toAnalyze: 3 });
    expect(nextStep({ ...base, lastAnalyzed: 6, bookmark: 3 })).toEqual({ target: 4, toAnalyze: 0 });
  });
  it('asks for the EPUB when there is no text to read, but not for chapters already analyzed', () => {
    expect(nextStep({ ...base, lastAnalyzed: 3, readable: () => false })).toEqual({ target: 4, toAnalyze: 1, needsText: true });
    expect(nextStep({ ...base, lastAnalyzed: 6, bookmark: 3, readable: () => false })).toEqual({ target: 4, toAnalyze: 0 });
  });
});

describe('isSameBook', () => {
  const book = (...titles: string[]) => titles.map((title) => ({ title }));
  it('accepts the same chapters and refuses another edition', () => {
    expect(isSameBook(book('Part 1', 'CHAPTER 1: A Party', 'Strider'), book('Section 1', 'Chapter 1 – A party', 'Strider'))).toBe(true);
    expect(isSameBook(book('A', 'B', 'C'), book('Cover', 'A', 'B', 'C'))).toBe(false);
    expect(isSameBook(book('A', 'B', 'C'), book('X', 'Y', 'Z'))).toBe(false);
    expect(isSameBook([], [])).toBe(false);
  });
});

describe('who is in the chapter', () => {
  const events = (...characters: string[]) => [{ summary: '', characters, locations: [], characterSnapshots: [], locationSnapshots: [], chapterProgress: 0.5 }];
  const seen = (snapshots: Snapshot[]) => buildCharacterMap(snapshots).frames.map((f) => f.where.get('Frodo')!.seen);

  it('remembers when someone was last there, though they are carried along', () => {
    const both = result(person('Frodo'), person('Aragorn', 'Bree'));
    expect(seen([
      { index: 0, result: both, events: events('Frodo', 'Aragorn') },
      { index: 1, result: both, events: events('Aragorn') },
      { index: 2, result: both, events: events('Frodo') },
    ])).toEqual([0, 0, 2]);
  });

  it('uses "last seen" for books analyzed before events were kept', () => {
    expect(seen(['One', 'One', 'Three'].map((title, index) => ({ index, result: result(person('Frodo', 'Shire', title)) })))).toEqual([0, 0, 2]);
  });
});

describe('a place the reader moved', () => {
  it('stays there when later chapters say otherwise', () => {
    const at = (parentLocation?: string): LocationInfo => ({ name: 'Inn', size: 'site', description: '', ...(parentLocation && { parentLocation }) });
    const start: AnalysisResult = { characters: [], summary: '', locations: [at('Shire'), { name: 'Shire', size: 'region', description: '' }, { name: 'Bree', size: 'settlement', description: '' }] };
    const moved = setParentLocation('Inn', undefined)(start);
    expect(mergeDelta(moved, { updatedLocations: [at('Shire')] }).locations![0].parentLocation).toBeUndefined();
    expect(mergeDelta(setParentLocation('Inn', 'Bree')(start), { updatedLocations: [at('Shire')] }).locations![0].parentLocation).toBe('Bree');
  });
});

describe('a damaged EPUB', () => {
  it('is explained in plain words', async () => {
    await expect(parseEpub(new File(['PK\u0003\u0004 not really'], 'x.epub'))).rejects.toThrow('This EPUB is damaged');
  });
});
