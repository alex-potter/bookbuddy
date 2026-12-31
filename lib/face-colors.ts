import type { Snapshot } from '@/types';

/** Dark enough for white letters. */
const COLORS = ['#2f6f9f', '#a8482f', '#3d7a4e', '#7a4f9a', '#96650f', '#1f7a7a', '#a63d6b', '#4f5bab', '#6b6f1e', '#8a5a44'];
export const MINOR = '#75695a';

const key = (s: string) => s.toLowerCase().trim();
const RANK = { main: 0, secondary: 1, minor: 2 };

/**
 * Everyone's color. People get one when they first matter, and keep it for the rest of the book: readers follow
 * them by it. It only depends on the chapters before, so reading on changes nobody. Main characters take the
 * color fewest others of them have. Whoever is still minor is gray.
 */
export function faceColors(snapshots: Snapshot[]): Map<string, string> {
  const sorted = [...snapshots].sort((a, b) => a.index - b.index);
  const given = new Map<string, number>(), mains = COLORS.map(() => 0), all = COLORS.map(() => 0);
  const colorOf = (c: { name: string; aliases?: string[] }) => given.get(key(c.name)) ?? c.aliases?.map((a) => given.get(key(a))).find((x) => x !== undefined);
  for (const s of sorted) {
    const people = s.result.characters.filter((c) => c.importance !== 'minor' && !given.has(key(c.name)));
    for (const c of people.sort((a, b) => (RANK[a.importance] ?? 2) - (RANK[b.importance] ?? 2))) {
      let color = colorOf(c);
      if (color === undefined) {
        const isMain = c.importance === 'main';
        const taken = (i: number) => (isMain ? mains[i] * 1000 : 0) + all[i];
        color = COLORS.reduce((best, _, i) => (taken(i) < taken(best) ? i : best), 0);
        all[color]++;
        if (isMain) mains[color]++;
      }
      given.set(key(c.name), color);
    }
  }
  return new Map((sorted.at(-1)?.result.characters ?? []).map((c) => { const color = given.get(key(c.name)); return [c.name, color === undefined ? MINOR : COLORS[color]]; }));
}
