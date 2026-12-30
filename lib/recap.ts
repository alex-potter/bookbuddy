/** What happened in one chapter, person by person, for a reader who dozed off or has been away. */

import type { Character, Snapshot } from '@/types';
import { isRealPlace } from './place-tree';

export interface PersonRecap {
  character: Character;
  /** Places they were in during the chapter, in order. */
  path: string[];
  events: string;
  isNew: boolean;
  died: boolean;
}

export interface ChapterRecap {
  /** One for each part, when a chapter was long enough to be read in parts. */
  summary: string[];
  people: PersonRecap[];
}

const key = (s: string) => s.toLowerCase().trim();
const RANK = { main: 0, secondary: 1, minor: 2 };

/** `snapshots` may be every chapter; only this one and the one before it are read. */
export function chapterRecap(snapshots: Snapshot[], index: number): ChapterRecap | null {
  const snap = snapshots.find((s) => s.index === index);
  if (!snap) return null;
  const earlier = snapshots.filter((s) => s.index < index).reduce<Snapshot | undefined>((a, b) => (a && a.index > b.index ? a : b), undefined);
  const find = (list: Character[], c: Character) => {
    const names = new Set([c.name, ...(c.aliases ?? [])].map(key));
    return list.find((x) => key(x.name) === key(c.name)) ?? list.find((x) => names.has(key(x.name)) || x.aliases?.some((a) => key(a) === key(c.name)));
  };

  const parts = snap.events ?? [];
  const people = snap.result.characters.flatMap((character): PersonRecap[] => {
    const before = earlier && find(earlier.result.characters, character);
    const mentions = parts.flatMap((p) => { const m = find(p.characterSnapshots ?? [], character); return m ? [m] : []; });
    // Everyone carries over from chapter to chapter, so being listed doesn't mean being in this one.
    const present = parts.length ? mentions.length > 0 : !before || before.lastSeen !== character.lastSeen || before.recentEvents !== character.recentEvents;
    const died = character.status === 'dead' && !!before && before.status !== 'dead';
    // News of a death counts, even if they weren't there.
    if (!present && !died) return [];
    const told = [...new Set(mentions.map((m) => m.recentEvents?.trim()).filter(Boolean))];
    return [{
      character,
      path: !present ? [] : character.stops ?? [character.currentLocation].filter(isRealPlace),
      events: told.join(' ') || character.recentEvents || '',
      isNew: !before,
      died,
    }];
  });
  const fell = (p: PersonRecap) => Number(p.died && p.character.importance !== 'minor');
  people.sort((a, b) => fell(b) - fell(a) || (RANK[a.character.importance] ?? 2) - (RANK[b.character.importance] ?? 2) || b.events.length - a.events.length);

  const summary = [...new Set(parts.map((p) => p.summary?.trim()).filter(Boolean))];
  return { summary: summary.length ? summary : [snap.result.summary].filter(Boolean), people };
}
