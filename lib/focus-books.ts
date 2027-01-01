/**
 * Looking at one or some books of a series. Everyone carries over from book to book, so a chapter of the
 * second book still lists the whole cast of the first: this leaves only who and what the chosen books
 * tell about. For showing only. Anything that is saved or sent to a model takes the whole story.
 */

import type { BookContainer, BookDefinition, LocationInfo, Snapshot } from '@/types';
import { normalizeTitle } from './normalize-title';
import { findPlace, isRealPlace, placeKey, placesAround } from './place-tree';
import { findBookForChapter } from './series';

const key = (s: string) => s.toLowerCase().trim();
const named = (x: { name: string; aliases?: string[] }) => [x.name, ...(x.aliases ?? [])];

/** The books of a series the reader has begun, in order. Fewer than two leave nothing to choose. */
export const booksBegun = (container: BookContainer | undefined, read: Snapshot[]): BookDefinition[] =>
  (container?.books ?? []).filter((b) => !b.excluded && read.some((s) => s.index >= b.chapterStart && s.index <= b.chapterEnd)).sort((a, b) => a.chapterStart - b.chapterStart);

/** The chosen books that can still be chosen, or undefined for the whole series. */
export function focusOf(chosen: number[] | undefined, begun: BookDefinition[]): number[] | undefined {
  const books = begun.filter((b) => chosen?.includes(b.index)).map((b) => b.index);
  return books.length && books.length < begun.length ? books : undefined;
}

/** After going to a chapter of another book: one book gives way to it, and several are joined by it. */
export function followTo(chosen: number[] | undefined, container: BookContainer | undefined, chapter: number): number[] | undefined {
  const book = container && findBookForChapter(container, chapter);
  if (!chosen?.length || !book || chosen.includes(book.index)) return chosen;
  return chosen.length === 1 ? [book.index] : [...chosen, book.index];
}

/** `read`: only chapters the reader has reached. */
export function focusBooks(read: Snapshot[], container: BookContainer | undefined, chosen: number[] | undefined): Snapshot[] {
  if (!container || !chosen) return read;
  const books = container.books.filter((b) => chosen.includes(b.index));
  const people = new Set<string>(), places = new Set<string>(), arcs = new Set<string>();
  return read.filter((s) => books.some((b) => s.index >= b.chapterStart && s.index <= b.chapterEnd)).sort((a, b) => a.index - b.index).map((s) => {
    for (const e of s.events ?? []) {
      for (const n of e.characters) people.add(key(n));
      for (const l of e.locationSnapshots ?? []) places.add(placeKey(l.name));
      for (const a of e.arcSnapshots ?? []) arcs.add(key(a.name));
    }
    // Names can change as the story goes on, and then the old one is an alias.
    const characters = s.result.characters.filter((c) => named(c).some((n) => people.has(key(n))));
    for (const c of characters) for (const at of [...(c.stops ?? []), c.currentLocation]) if (isRealPlace(at)) places.add(placeKey(at));
    const all = s.result.locations ?? [], kept = new Set<LocationInfo>();
    for (const l of all) if (named(l).some((n) => places.has(placeKey(n)))) for (const p of [l, ...placesAround(l, all)]) kept.add(p);
    for (const c of characters) { const at = findPlace(all, c.currentLocation); if (at) for (const p of [at, ...placesAround(at, all)]) kept.add(p); }
    return { ...s, result: { ...s.result, characters, ...(s.result.locations && { locations: all.filter((l) => kept.has(l)) }), ...(s.result.arcs && { arcs: s.result.arcs.filter((a) => arcs.has(key(a.name))) }) } };
  });
}

/** Chapter titles for a series: "Chapter 5 · Dune Messiah" where another book has a chapter of that name too. */
export function titlesInSeries(chapters: Array<{ title: string }>, container: BookContainer | undefined): string[] {
  const titles = chapters.map((c) => c.title);
  if (!container || container.books.length < 2) return titles;
  const count = new Map<string, number>();
  for (const t of titles) count.set(key(normalizeTitle(t)), (count.get(key(normalizeTitle(t))) ?? 0) + 1);
  return titles.map((t, i) => {
    const book = findBookForChapter(container, i);
    return book && count.get(key(normalizeTitle(t)))! > 1 ? `${normalizeTitle(t)} · ${book.title}` : t;
  });
}
