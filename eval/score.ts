/** Compares an analysis with a hand-labelled answer key. */
import type { AnalysisResult } from '../types';

export interface CharacterLabel {
  status: string[];            // any of these is correct
  evidence: string;            // quote supporting the status
  location?: string[];         // correct if the location contains any of these; omitted = not graded
  notLocation?: string[];      // wrong if the location contains any of these
  locationEvidence?: string;
  optional?: boolean;          // unnamed or background: graded if listed, not penalised if absent
}

export interface ChapterLabel {
  title: string;
  text: string;                // fixture file name
  characters: Record<string, CharacterLabel>;
  places: string[];
  relations: Array<{ between: [string, string]; any: string[]; not?: string[] }>; // `not` = words that make it wrong
  forbidden: string[];         // names the reader can't know yet
}

export interface BookLabels {
  title: string;
  author: string;
  names: Record<string, string[]>;
  ignoredCharacters: string[];
  placeNames: Record<string, string[]>;
  ignoredPlaces: string[];
  chapters: ChapterLabel[];
}

export type Category = 'character' | 'identity' | 'status' | 'location' | 'place' | 'relationship' | 'outside-knowledge';
export type Outcome = 'right' | 'wrong' | 'missed';
export interface Finding { category: Category; outcome: Outcome; detail: string }

export function normalize(name: string): string {
  return name.toLowerCase().replace(/[’‘]/g, "'").replace(/[.,"“”]/g, '').replace(/\s+/g, ' ').trim()
    .replace(/^(the|a|an) /, '');
}

function lookup(names: Record<string, string[]>): Map<string, string> {
  return new Map(Object.entries(names).flatMap(([id, list]) => list.map((n) => [normalize(n), id] as const)));
}

/** Match each entry by its main name, falling back to its aliases. */
function identify<T extends { name: string; aliases?: string[] }>(items: T[], ids: Map<string, string>) {
  return items.map((item) => ({
    item,
    id: ids.get(normalize(item.name)) ?? (item.aliases ?? []).map((a) => ids.get(normalize(a))).find(Boolean),
  }));
}

export function scoreChapter(result: AnalysisResult, book: BookLabels, index: number): Finding[] {
  const label = book.chapters[index];
  const findings: Finding[] = [];
  const add = (category: Category, outcome: Outcome, detail: string) => findings.push({ category, outcome, detail });

  // Characters stay on the list after they appear, so earlier chapters count too.
  const known = new Set(book.chapters.slice(0, index + 1).flatMap((c) => Object.keys(c.characters)));
  const ids = lookup(book.names);
  const ignored = new Set(book.ignoredCharacters.map(normalize));
  const matched = identify(result.characters, ids);
  const byId = new Map<string, AnalysisResult['characters'][number]>();

  for (const { item, id } of matched) {
    if (!id || !known.has(id)) {
      if (!ignored.has(normalize(item.name))) add('character', 'wrong', `unexpected "${item.name}"`);
      continue;
    }
    if (byId.has(id)) { add('identity', 'wrong', `"${item.name}" duplicates "${byId.get(id)!.name}"`); continue; }
    byId.set(id, item);
    const others = new Set((item.aliases ?? []).map((a) => ids.get(normalize(a))).filter((o) => o && o !== id));
    for (const other of others) add('identity', 'wrong', `"${item.name}" has an alias belonging to ${other}`);
  }

  for (const [id, expected] of Object.entries(label.characters)) {
    const found = byId.get(id);
    if (!found) {
      if (!expected.optional) add('character', 'missed', id);
      continue;
    }
    add('character', 'right', id);

    const status = found.status ?? 'unknown';
    if (expected.status.includes(status)) add('status', 'right', id);
    else add('status', status === 'unknown' || status === 'uncertain' ? 'missed' : 'wrong', `${id}: ${status}, expected ${expected.status.join('/')}`);

    if (expected.location) {
      const location = normalize(found.currentLocation ?? '');
      if (!location || location.startsWith('unknown')) add('location', 'missed', id);
      else if (expected.location.some((l) => new RegExp(`\\b${l}`).test(location)) && !expected.notLocation?.some((l) => location.includes(l))) add('location', 'right', id);
      else add('location', 'wrong', `${id}: "${found.currentLocation}", expected ${expected.location.join('/')}`);
    }
  }

  const placeIds = lookup(book.placeNames);
  const ignoredPlaces = new Set(book.ignoredPlaces.map(normalize));
  const seenPlaces = new Set<string>();
  for (const { item, id } of identify(result.locations ?? [], placeIds)) {
    if (id && seenPlaces.has(id)) add('identity', 'wrong', `place "${item.name}" is a duplicate`);
    else if (id) seenPlaces.add(id);
    else if (!ignoredPlaces.has(normalize(item.name))) add('place', 'wrong', `unexpected "${item.name}"`);
  }
  for (const id of label.places) add('place', seenPlaces.has(id) ? 'right' : 'missed', id);

  for (const { between: [a, b], any, not } of label.relations) {
    const described = [[a, b], [b, a]].flatMap(([from, to]) =>
      (byId.get(from)?.relationships ?? [])
        .filter((r) => ids.get(normalize(r.character)) === to)
        .map((r) => r.relationship.toLowerCase()));
    const detail = `${a}–${b}${described.length ? `: "${described.join('; ')}"` : ''}`;
    if (not?.some((k) => described.some((d) => d.includes(k)))) add('relationship', 'wrong', detail);
    else add('relationship', described.some((d) => any.some((k) => d.includes(k))) ? 'right' : 'missed', detail);
  }

  const everything = JSON.stringify(result);
  for (const name of label.forbidden) {
    if (new RegExp(`\\b${name}\\b`).test(everything)) add('outside-knowledge', 'wrong', `mentions "${name}"`);
  }
  return findings;
}

export interface Summary { right: number; wrong: number; missed: number; precision: number; recall: number }

/** Precision: share of what it said that was right. Recall: share of what it should have said that it got right. */
export function summarize(findings: Finding[]): Summary {
  const count = (o: Outcome) => findings.filter((f) => f.outcome === o).length;
  const [right, wrong, missed] = [count('right'), count('wrong'), count('missed')];
  // Misstating a fact also means the right answer wasn't given.
  const misstated = findings.filter((f) => f.outcome === 'wrong' && ['status', 'location', 'relationship'].includes(f.category)).length;
  return {
    right, wrong, missed,
    precision: right / (right + wrong || 1),
    recall: right / (right + missed + misstated || 1),
  };
}
