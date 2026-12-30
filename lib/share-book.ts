import type { BookBuddyExport, LocationInfo } from '@/types';

/**
 * A book ready to share: the analysis without the short passages kept with it. They
 * only help while analyzing, and shared files promise to hold none of the book's text.
 */
export function withoutBookText(book: BookBuddyExport): BookBuddyExport {
  // Unchanged entries are one object across chapters, and stay that way.
  const seen = new Map<LocationInfo, LocationInfo>();
  const place = (l: LocationInfo): LocationInfo => {
    if (!l.parentQuote) return l;
    if (!seen.has(l)) { const { parentQuote: _, ...rest } = l; seen.set(l, rest); }
    return seen.get(l)!;
  };
  const places = <T extends { locations?: LocationInfo[] }>(r: T): T => (r.locations ? { ...r, locations: r.locations.map(place) } : r);
  return {
    ...book,
    bookMeta: book.bookMeta && { ...book.bookMeta, chapters: book.bookMeta.chapters.map(({ preview: _, ...c }) => c) },
    result: places(book.result),
    snapshots: book.snapshots.map((s) => ({
      ...s,
      result: places(s.result),
      ...(s.events && { events: s.events.map(({ textAnchor: _, ...e }) => ({ ...e, ...(e.locationSnapshots && { locationSnapshots: e.locationSnapshots.map(place) }) })) }),
    })),
  };
}
