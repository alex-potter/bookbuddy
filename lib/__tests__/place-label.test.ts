import { expect, it } from 'vitest';
import type { Character, ChapterEvent, Snapshot } from '@/types';
import { fitLabel } from '../place-label';
import { buildCharacterMap, FACE_ROOM, makeRoom, type MapNode } from '../place-layout';
import { placeLabel } from '../place-tree';

const measure = (s: string) => s.length * 0.6;

it('names a place without what is around it, starting with a capital', () => {
  expect(placeLabel('Hogwarts grounds', ['Hogwarts'])).toBe('Grounds');
  expect(placeLabel('Great Hall of Winterfell', ['Winterfell', 'The North'])).toBe('Great Hall');
  expect(placeLabel('Bay of Eldamar', ['Eldamar'])).toBe('Bay of Eldamar');
  expect(placeLabel('London Bridge', ['London'])).toBe('London Bridge');
  expect(placeLabel('cellar room')).toBe('Cellar room');
});

it('never cuts a name: it wraps, then gets smaller, then gives up', () => {
  expect(fitLabel('Great Hall', 200, 40, measure)).toMatchObject({ lines: ['Great Hall'], size: 13 });
  expect(fitLabel('History of Magic classroom', 90, 80, measure)?.lines.join(' ')).toBe('History of Magic classroom');
  expect(fitLabel('water-recycling plant', 90, 80, measure)?.lines).toEqual(['water-', 'recycling', 'plant']);
  expect(fitLabel('Transfiguration', 40, 80, measure)).toBeNull();
  expect(fitLabel('Great Hall', 200, 10, measure)).toBeNull();
});

const rooms = Array.from({ length: 24 }, (_, i) => `Classroom number ${i}`);
const chapter = (index: number, at: Record<string, string>): Snapshot => ({
  index, events: [{ characters: Object.keys(at) } as ChapterEvent],
  result: { summary: '', characters: Object.entries(at).map(([name, currentLocation]) => ({ name, currentLocation, importance: 'main', status: 'alive', aliases: [], lastSeen: `${index}` }) as unknown as Character), locations: [{ name: 'School', description: '', size: 'site' }, ...rooms.map((name) => ({ name, description: '', size: 'room' as const, parentLocation: 'School' }))] },
});

it('gives places with people in them room for their names, and leaves the rest where it was', () => {
  const map = buildCharacterMap([chapter(0, { Ann: rooms[3], Bo: rooms[17], Cy: rooms[20] })], 1);
  const school = map.nodes.get('/school')!, screen = { w: 348, h: 328 }, fits = (n: MapNode, w: number, h: number) => !!fitLabel(n.label, w, h, measure);
  const people = [...map.frames[0].where.values()].map((w) => w.node), seen = () => true;
  const px = (b: { w: number; h: number }) => [(b.w * screen.w) / school.w, (b.h * screen.h) / school.h - FACE_ROOM] as const;
  expect(people.every((n) => fits(n, ...px(n)))).toBe(false);
  const placed = makeRoom(school, screen, people, seen, fits);
  expect(people.every((n) => fits(n, ...px(placed.get(n)!.box)))).toBe(true);
  expect(placed.get(school)!.box).toMatchObject({ x: school.x, w: school.w });
  for (const c of school.children) {
    const { box } = placed.get(c)!;
    expect(box.x - box.w / 2).toBeGreaterThanOrEqual(school.x - school.w / 2 - 1e-6);
    expect(box.y + box.h / 2).toBeLessThanOrEqual(school.y + school.h / 2 + 1e-6);
  }
});
