/**
 * The moments of a chapter, which "Do you remember this?" shows one after another. The model picks them; code
 * finds each one's quote in the text, which gives their real order and what the reader knows by then.
 * A moment that uses a name the text only gives later is dropped, since it would spoil what is still to come.
 */

import type { AnalysisResult, Character, ChapterMoment } from '@/types';
import { findPlace } from './place-tree';
import { capitalizedWords, nameParts } from './names';

/** As the model returns them. */
export interface RawMoment { what?: string; place?: string; people?: string[]; quote?: string }

interface Word { w: string; at: number }
const wordsOf = (s: string): Word[] => [...s.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ w: m[0].toLowerCase(), at: m.index }));
/** Fewer words than this could be from anywhere. */
const RUN = 4;

function positions(text: Word[], run: string[]): number[] {
  const found: number[] = [];
  for (let i = 0; i + run.length <= text.length; i++) if (run.every((w, j) => text[i + j].w === w)) found.push(text[i].at);
  return found;
}

/** Where a quote is in the text, or -1. Models slip in a word or drop one, so part of it will do if that is found only once. */
function locate(text: Word[], quote: string): number {
  const q = wordsOf(quote).map((x) => x.w);
  if (q.length < RUN) return -1;
  const whole = positions(text, q);
  if (whole.length) return whole[0];
  for (let i = 0; i + RUN <= q.length; i++) {
    const part = positions(text, q.slice(i, i + RUN));
    if (part.length === 1) return part[0];
  }
  return -1;
}

const lower = (s: string) => s.toLowerCase().trim();

/** `before` is what was known when this text began, `after` includes what it adds. */
export function groundMoments(raw: RawMoment[] | undefined, text: string, before: AnalysisResult, after: AnalysisResult, narrator?: string): ChapterMoment[] {
  if (!Array.isArray(raw)) return [];
  const words = wordsOf(text);
  const found = raw.flatMap((m) => {
    const what = typeof m?.what === 'string' ? m.what.trim() : '', at = what && typeof m.quote === 'string' ? locate(words, m.quote) : -1;
    return at < 0 ? [] : [{ ...m, what, at }];
  }).sort((a, b) => a.at - b.at).filter((m, i, all) => i === 0 || m.at !== all[i - 1].at);

  const inText = capitalizedWords(text);
  const knownNames = new Set([...before.characters, ...(before.locations ?? [])].flatMap((e) => [e.name, ...(e.aliases ?? [])]).flatMap(nameParts));
  const knownPeople = new Set(before.characters.map((c) => lower(c.name)));

  return found.flatMap((m, i) => {
    // By the next moment, the reader has read up to there.
    const read = text.slice(0, found[i + 1]?.at ?? text.length), said = capitalizedWords(read), readLower = read.toLowerCase();
    const isSaid = (name: string) => { return nameParts(name).some((p) => said.has(p)) || readLower.includes(lower(name)); };
    const first = nameParts(m.what.split(/\s+/)[0])[0];
    const tooEarly = nameParts(m.what).some((w) => !said.has(w) && (inText.has(w) || !(knownNames.has(w) || w === first)));
    if (tooEarly) return [];
    const person = (name: string): Character | undefined => after.characters.find((c) => lower(c.name) === lower(name)) ?? after.characters.find((c) => c.aliases?.some((a) => lower(a) === lower(name)));
    const people = (Array.isArray(m.people) ? m.people : []).filter((n) => typeof n === 'string').map(person)
      .filter((c): c is Character => !!c && (c.name === narrator || (knownPeople.has(lower(c.name)) ? [c.name, ...(c.aliases ?? [])].some(isSaid) : isSaid(c.name))))
      .map((c) => c.name);
    const place = typeof m.place === 'string' ? findPlace(after.locations ?? [], m.place) : undefined;
    const showPlace = place && (findPlace(before.locations ?? [], place.name) || !nameParts(place.name).length || isSaid(place.name));
    return [{ what: m.what, people: [...new Set(people)], ...(showPlace && { place: place.name }) }];
  });
}
