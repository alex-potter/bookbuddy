/**
 * Scores a reading of a whole book: against a corrected copy (a library file), and for faults that need no answer key.
 *
 * The corrected copy isn't the truth: it began as a reading too. A difference is a place to look.
 */
import type { AnalysisResult, Character, LocationInfo, Snapshot } from '../../types';
import { haveOpposingTitles, nameParts } from '../../lib/names';
import { findPlace, isRealPlace, placeKey, placesAround } from '../../lib/place-tree';

export interface Reading { snapshots: Array<Snapshot & { title?: string }> }

const key = (n: string) => placeKey(n).replace(/[^\p{L}\p{N} ]/gu, '');
const names = (c: { name: string; aliases?: string[] }) => [c.name, ...(c.aliases ?? [])].map(key);
const present = (s: Snapshot) => new Set((s.events ?? []).flatMap((e) => e.characters.map(key)));

/** The same person in the other reading: by name, then by the only one who shares a nickname. */
function match(c: Character, others: Character[]): Character | undefined {
  const byName = others.find((o) => key(o.name) === key(c.name));
  if (byName) return byName;
  const mine = names(c);
  const shared = others.filter((o) => names(o).some((n) => mine.includes(n)));
  if (shared.length) return shared.length === 1 ? shared[0] : undefined;
  const parts = nameParts(c.name);
  const close = others.filter((o) => { const p = nameParts(o.name); return p.length && parts.length && !haveOpposingTitles(o.name, c.name) && (p.every((w) => parts.includes(w)) || parts.every((w) => p.includes(w))); });
  return close.length === 1 ? close[0] : undefined;
}

/** Words that tell a place from others, so "Arrakeen house conservatory" and "Conservatory" agree. */
const words = (n: string) => new Set(key(n).split(' ').filter((w) => w.length > 2 && !['the', 'and', 'room'].includes(w)));
const around = (name: string, r: AnalysisResult): string[] => {
  const p = findPlace(r.locations ?? [], name);
  return p ? [p, ...placesAround(p, r.locations ?? [])].flatMap(names) : [key(name)];
};
/** "same" place, one "inside" the other, or "different". */
export function compareWhereabouts(a: string, ra: AnalysisResult, b: string, rb: AnalysisResult): 'same' | 'inside' | 'different' {
  const [pa, pb] = [findPlace(ra.locations ?? [], a), findPlace(rb.locations ?? [], b)];
  const [na, nb] = [pa ? names(pa) : [key(a)], pb ? names(pb) : [key(b)]];
  if (na.some((n) => nb.includes(n))) return 'same';
  const [wa, wb] = [words(a), words(b)];
  const [few, many] = wa.size <= wb.size ? [wa, wb] : [wb, wa];
  if (few.size && [...few].every((w) => many.has(w))) return 'same';
  const [aa, ab] = [around(a, ra), around(b, rb)];
  return aa.some((n) => ab.includes(n)) ? 'inside' : 'different';
}

export function faults(reading: Reading) {
  const last = reading.snapshots[reading.snapshots.length - 1].result;
  const places = last.locations ?? [];
  let unlisted = 0, unknown = 0, all = 0, afloat = 0, stale = 0;
  for (const s of reading.snapshots) {
    const here = present(s), listed = s.result.locations ?? [];
    // Ships still in the port they left: people aboard, nobody ashore, and the chapter doesn't put them there.
    const given = new Set((s.events ?? []).flatMap((e) => (e.locationSnapshots ?? []).filter((l) => l.parentLocation).map((l) => key(l.name))));
    const spots = s.result.characters.filter((c) => here.has(key(c.name))).flatMap((c) => [...(c.stops ?? []), c.currentLocation]).flatMap((at) => findPlace(listed, at) ?? []).map((p) => [p, ...placesAround(p, listed)]);
    for (const ship of listed) {
      if (!ship.moves || !spots.some((a) => a.includes(ship))) continue;
      afloat++;
      const port = findPlace(listed, ship.parentLocation);
      if (port && !given.has(key(ship.name)) && !spots.some((a) => a.includes(port) && !a.includes(ship))) stale++;
    }
    for (const c of s.result.characters) {
      if (!here.has(key(c.name))) continue;
      all++;
      if (!isRealPlace(c.currentLocation)) unknown++;
      else if (!findPlace(s.result.locations ?? [], c.currentLocation)) unlisted++;
    }
  }
  const isLoose = (l: LocationInfo) => !l.parentLocation && (l.size === 'room' || (!l.size && !nameParts(l.name).length));
  const seen = new Map<string, string>();
  const twice = places.filter((l) => { const k = key(l.name).split(' ').sort().join(' '); const old = seen.get(k); seen.set(k, l.name); return !!old; });
  return { people: last.characters.length, places: places.length, looseRooms: places.filter(isLoose).map((l) => l.name), samePlaceTwice: twice.map((l) => l.name), whereabouts: all, unknown, unlisted, afloat, stale };
}

export function compare(reading: Reading, corrected: Reading) {
  const where = { same: 0, inside: 0, different: 0, unknown: 0 };
  const differences: string[] = [], absent = new Map<string, number>(), extra = new Map<string, number>();
  const n = Math.min(reading.snapshots.length, corrected.snapshots.length);
  for (let i = 0; i < n; i++) {
    const [a, b] = [reading.snapshots[i], corrected.snapshots[i]], [ha, hb] = [present(a), present(b)];
    for (const right of b.result.characters) {
      if (!hb.has(key(right.name)) || !isRealPlace(right.currentLocation)) continue;
      const mine = match(right, a.result.characters);
      if (!mine || !ha.has(key(mine.name))) { if (right.importance !== 'minor') absent.set(right.name, (absent.get(right.name) ?? 0) + 1); continue; }
      if (!isRealPlace(mine.currentLocation)) { where.unknown++; continue; }
      const result = compareWhereabouts(mine.currentLocation!, a.result, right.currentLocation!, b.result);
      where[result]++;
      if (result === 'different') differences.push(`${i + 1} ${right.name}: ${mine.currentLocation} | corrected: ${right.currentLocation}`);
    }
    for (const c of a.result.characters) if (ha.has(key(c.name)) && c.importance !== 'minor' && !match(c, b.result.characters)) extra.set(c.name, (extra.get(c.name) ?? 0) + 1);
  }
  const [la, lb] = [reading.snapshots[n - 1].result.characters, corrected.snapshots[n - 1].result.characters];
  // Two corrected people who are one here, and one corrected person who is two here.
  const group = (from: Character[], to: Character[]) => { const g = new Map<string, string[]>(); for (const c of from) { const m = match(c, to); if (m) g.set(m.name, [...(g.get(m.name) ?? []), c.name]); } return [...g].filter(([, l]) => l.length > 1).map(([k, l]) => `${k} = ${l.join(' + ')}`); };
  return { chapters: n, where, differences, merged: group(lb, la), split: group(la, lb), absent: [...absent].sort((x, y) => y[1] - x[1]), extra: [...extra].sort((x, y) => y[1] - x[1]) };
}
