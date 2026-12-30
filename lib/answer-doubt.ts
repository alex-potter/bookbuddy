/** What a reader's answer to a question from `doubtful.ts` changes. */

import type { AnalysisResult, AnswerFields, AnswerRecord, Character, StoredBookState } from '@/types';
import type { Doubtful } from './doubtful';
import { findPlace, placeKey } from './place-tree';

const lower = (s: string) => s.toLowerCase().trim();
const same = (a: string, b: string) => lower(a) === lower(b);
const bare = (s: string) => lower(s).replace(/^the /, '');

/**
 * `right`: the analysis had it right. `place`: they were there instead, or somewhere unknown.
 * `person`: whose nickname it is. `wrong`: not the same person, or still dead.
 */
export type Answer = { right: true } | { place: string | null } | { person: string } | { wrong: true };

export function answerDoubt(state: StoredBookState, doubt: Doubtful, answer: Answer, said: { question: string; answer: string } = { question: '', answer: '' }): StoredBookState {
  const next = apply(state, doubt, answer);
  return { ...next, answers: [...(state.answers ?? []).filter((a) => a.id !== doubt.id), { id: doubt.id, ...said, ...differences(state, next) }] };
}

const FIELDS = ['currentLocation', 'stops', 'aliases', 'status'] as const;
const fieldsOf = (c: Character): AnswerFields => ({ currentLocation: c.currentLocation, stops: c.stops, aliases: c.aliases, status: c.status });
const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function differences(before: StoredBookState, after: StoredBookState): Pick<AnswerRecord, 'changes' | 'added'> {
  const changes: AnswerRecord['changes'] = [];
  let added: AnswerRecord['added'];
  after.snapshots.forEach((s, i) => {
    const old = before.snapshots[i];
    if (s === old) return;
    const byName = new Map(old.result.characters.map((c) => [lower(c.name), c]));
    for (const c of s.result.characters) {
      const was = byName.get(lower(c.name));
      if (!was) { if (!added || s.index < added.from) added = { name: c.name, from: s.index }; }
      else if (was !== c && !equal(fieldsOf(was), fieldsOf(c))) changes.push({ index: s.index, name: c.name, before: fieldsOf(was), after: fieldsOf(c) });
    }
  });
  return { changes, ...(added && { added }) };
}

/** Take an answer back, so the question can be asked again. Anything changed since then stays. */
export function undoAnswer(state: StoredBookState, id: string): StoredBookState {
  const record = state.answers?.find((a) => a.id === id);
  const next: StoredBookState = { ...state, answered: state.answered?.filter((x) => x !== id), answers: state.answers?.filter((a) => a.id !== id) };
  if (!record || (!record.changes.length && !record.added)) return next;
  const lastFor = new Map<string, AnswerRecord['changes'][number]>();
  for (const c of record.changes) { const l = lastFor.get(lower(c.name)); if (!l || c.index > l.index) lastFor.set(lower(c.name), c); }
  const restore = (c: Character, index: number): Character => {
    // Chapters read since then carry the answer on.
    const last = lastFor.get(lower(c.name));
    const change = record.changes.find((x) => x.index === index && same(x.name, c.name)) ?? (last && index > last.index ? last : undefined);
    if (!change) return c;
    const back: Character = { ...c };
    let changed = false;
    for (const f of FIELDS) {
      if (equal(change.before[f], change.after[f]) || !equal(c[f], change.after[f])) continue;
      if (change.before[f] === undefined) delete back[f]; else Object.assign(back, { [f]: change.before[f] });
      changed = true;
    }
    return changed ? back : c;
  };
  const isAdded = (name: string, index: number) => !!record.added && index >= record.added.from && same(name, record.added.name);
  const undo = (r: AnalysisResult, index: number): AnalysisResult => ({ ...r, characters: r.characters.filter((c) => !isAdded(c.name, index)).map((c) => restore(c, index)) });
  const snapshots = next.snapshots.map((s) => ({
    ...s, result: undo(s.result, s.index),
    events: s.events?.map((e) => ({ ...e, characterSnapshots: e.characterSnapshots.map((c) => restore(c, s.index)) })),
  }));
  const last = snapshots.reduce<(typeof snapshots)[number] | undefined>((a, b) => (!a || b.index > a.index ? b : a), undefined);
  return { ...next, snapshots, result: last ? { ...next.result, characters: last.result.characters } : next.result };
}

function apply(state: StoredBookState, doubt: Doubtful, answer: Answer): StoredBookState {
  const done: StoredBookState = { ...state, answered: [...new Set([...(state.answered ?? []), doubt.id])] };
  if ('right' in answer) return done;

  /** Change characters from the chapter in question on, and in the book's current state. */
  const change = (edit: (c: Character, index: number) => Character, after: (r: AnalysisResult) => AnalysisResult = (r) => r): StoredBookState => {
    const snapshots = done.snapshots.map((s) => {
      if (s.index < doubt.chapter) return s;
      return {
        ...s,
        result: after({ ...s.result, characters: s.result.characters.map((c) => edit(c, s.index)) }),
        events: s.events?.map((e) => ({ ...e, characterSnapshots: e.characterSnapshots.map((c) => edit(c, s.index)) })),
      };
    });
    const last = snapshots.reduce<(typeof snapshots)[number] | undefined>((a, b) => (!a || b.index > a.index ? b : a), undefined);
    return { ...done, snapshots, result: last && last.index >= doubt.chapter ? { ...done.result, characters: last.result.characters } : done.result };
  };

  if (doubt.kind === 'place' && 'place' in answer) {
    const to = answer.place ?? 'Unknown';
    // It holds until the chapter that has them somewhere else.
    const until = new Map(doubt.people.map((name) => [lower(name), [...done.snapshots].sort((a, b) => a.index - b.index)
      .find((s) => s.index > doubt.chapter && s.result.characters.some((c) => same(c.name, name) && placeKey(c.currentLocation ?? '') !== placeKey(doubt.at)))?.index ?? Infinity]));
    return change((c, index) => {
      if (!(index < (until.get(lower(c.name)) ?? -1))) return c;
      const { stops, ...rest } = c;
      const path = stops?.map((s) => (placeKey(s) === placeKey(doubt.at) ? to : s)).filter((s, i, all) => s !== 'Unknown' && s !== all[i - 1]);
      return { ...rest, currentLocation: placeKey(c.currentLocation ?? '') === placeKey(doubt.at) ? to : c.currentLocation, ...(path && path.length > 1 && { stops: path }) };
    });
  }

  if (doubt.kind === 'nickname' && 'person' in answer) {
    const other = doubt.people.find((p) => !same(p, answer.person));
    return change((c) => (other && same(c.name, other) ? { ...c, aliases: c.aliases?.filter((a) => bare(a) !== bare(doubt.nickname)) } : c));
  }

  if (doubt.kind === 'joined' && 'wrong' in answer) {
    // Bring back the other person as they last were on their own.
    const before = [...done.snapshots].sort((a, b) => b.index - a.index).find((s) => s.index < doubt.chapter && s.result.characters.some((c) => same(c.name, doubt.other)));
    const lost = before?.result.characters.find((c) => same(c.name, doubt.other));
    const theirs = new Set([doubt.other, ...(lost?.aliases ?? [])].map(lower));
    return change(
      (c) => (same(c.name, doubt.person) ? { ...c, aliases: c.aliases?.filter((a) => !theirs.has(lower(a))) } : c),
      (r) => (lost && !r.characters.some((c) => same(c.name, doubt.other)) ? { ...r, characters: [...r.characters, lost] } : r),
    );
  }

  if (doubt.kind === 'alive' && 'wrong' in answer) return change((c) => (same(c.name, doubt.person) ? { ...c, status: 'dead' } : c));
  return done;
}

/** Other places the story went in that chapter, for someone who wasn't where the analysis put them. */
export function otherPlaces(state: Pick<StoredBookState, 'snapshots'>, doubt: Extract<Doubtful, { kind: 'place' }>): string[] {
  const s = state.snapshots.find((x) => x.index === doubt.chapter);
  const listed = s?.result.locations ?? [];
  const inChapter = (s?.events ?? []).flatMap((e) => [...e.locations, ...e.characterSnapshots.map((c) => c.currentLocation ?? '')]);
  const names = [doubt.before, ...inChapter].map((n) => findPlace(listed, n)?.name).filter((n): n is string => !!n && n !== doubt.at);
  return [...new Set(names)].slice(0, 5);
}
