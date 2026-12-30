import { describe, expect, it } from 'vitest';
import type { Character, LocationInfo, Snapshot } from '@/types';
import { buildCharacterMap, castOf, divide, gatheringPlace, lineUp, openingPlace, pathTo, type Box, type MapNode } from '../place-layout';
import { sampleSnapshots } from '../sample-story';

const map = buildCharacterMap(sampleSnapshots);
/** Where everyone is when each chapter ends. */
const ends = (m: typeof map) => m.frames.filter((f) => f.step === f.steps - 1);
const at = (who: string, chapter: number) => {
  const w = ends(map)[chapter].where.get(who)!;
  return pathTo(w.node).map((n) => n.name).join(' > ');
};

const edges = (b: Box) => ({ l: b.x - b.w / 2, r: b.x + b.w / 2, t: b.y - b.h / 2, b: b.y + b.h / 2 });
const overlap = (p: Box, q: Box) => {
  const [a, b] = [edges(p), edges(q)];
  return Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1e-6 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1e-6;
};
const within = (p: Box, q: Box) => {
  const [a, b] = [edges(p), edges(q)];
  return a.l >= b.l - 1e-6 && a.r <= b.r + 1e-6 && a.t >= b.t - 1e-6 && a.b <= b.b + 1e-6;
};

describe('divide', () => {
  it('fills the box by weight, without overlaps or slivers', () => {
    const weights = Array.from({ length: 40 }, (_, i) => 1 + (i * 7) % 9);
    const whole = { x: 0, y: 0, w: 390, h: 520 };
    const boxes = divide(weights, whole, 0.75);
    const total = weights.reduce((a, b) => a + b, 0);
    boxes.forEach((b, i) => {
      expect(within(b, whole)).toBe(true);
      expect(b.w * b.h).toBeCloseTo((whole.w * whole.h * weights[i]) / total, 3);
      expect(b.w / b.h).toBeGreaterThan(0.25);
      expect(b.w / b.h).toBeLessThan(2.5);
      boxes.slice(i + 1).forEach((c) => expect(overlap(b, c)).toBe(false));
    });
  });
});

describe('moves within a chapter', () => {
  it('keeps people who travel together in step', () => {
    expect(lineUp([['a', 'b', 'c', 'd'], ['b', 'c', 'd'], ['x', 'd']])).toEqual([['a', 'b', 'c', 'd'], ['b', 'b', 'c', 'd'], ['x', 'x', 'x', 'd']]);
    expect(lineUp([])).toEqual([]);
  });

  it('gives a chapter a frame for each stop, ending where everyone ends up', () => {
    const chapter = map.frames.filter((f) => f.index === 2);
    const places = (who: string) => chapter.map((f) => f.where.get(who)!.node.name);
    expect(places('Isolde Marr')).toEqual(['Customs house', 'The Blue Heron', 'Fenwater', 'Abbey of Reeds']);
    expect(chapter.map((f) => f.where.get('Isolde Marr')!.since)).toEqual([1, 2, 2, 2]);
    expect(places('Wren')).toEqual(['The Blue Heron', 'The Blue Heron', 'Fenwater', 'Abbey of Reeds']);
    expect(places('Sister Agnes')).toEqual(Array(4).fill('Bell tower'));
    expect(map.frames.filter((f) => f.index === 0)).toHaveLength(1);
  });
});

describe('gatheringPlace', () => {
  it('goes where most of them are, however far away the odd one is', () => {
    const people = [...ends(map)[7].where].filter(([, w]) => w.seen === 7).map(([, w]) => ({ node: w.node, weight: 1 }));
    expect(people).toHaveLength(4);
    const kestrel = people.find((p) => p.node.name === 'Kestrel bridge')!;
    expect(gatheringPlace(map.root, [kestrel, kestrel, kestrel, { node: map.root.children[0], weight: 1 }], 0.7).name).toBe('Kestrel bridge');
    expect(gatheringPlace(map.root, people, 1).name).toBe('Ondry');
    expect(gatheringPlace(map.root, [], 1)).toBe(map.root);
  });
});

describe('openingPlace', () => {
  const person = (name: string, currentLocation: string) => ({ name, currentLocation, importance: 'main', status: 'alive', lastSeen: 'Two' }) as Character;
  const open = (now: Character[]) => {
    const locations = [
      { name: 'Pale', description: '', size: 'settlement' }, { name: 'Tent', description: '', size: 'room', parentLocation: 'Pale' },
      { name: 'Study', description: '', size: 'room' }, { name: 'Attic', description: '', size: 'room' },
    ] as LocationInfo[];
    const old = person('Paran', 'Tent');
    const snap = (index: number, characters: Character[], here: Character[]) => ({
      index, result: { characters, locations, summary: '' }, events: [{ characters: here.map((c) => c.name) }],
    }) as unknown as Snapshot;
    const story = buildCharacterMap([snap(0, [old], [old]), snap(1, [now.find((c) => c.name === 'Paran') ?? old, ...now.filter((c) => c.name !== 'Paran')], now)]);
    return openingPlace(story.root, story.frames[story.frames.length - 1], story.cast).name;
  };

  it('goes to rooms the book has not located when the chapter happens there', () => {
    expect(open([person('Baruk', 'Study'), person('Rake', 'Study')])).toBe('Study');
    expect(open([person('Baruk', 'Study'), person('Kruppe', 'Attic')])).toBe('Not placed yet');
  });

  it('ignores a few people in such rooms', () => {
    expect(open([person('Paran', 'Tent'), person('Tattersail', 'Tent'), person('Baruk', 'Study')])).toBe('Tent');
  });
});

describe('buildCharacterMap', () => {
  it('nests every place inside its parent without overlapping its neighbours', () => {
    const check = (n: MapNode) => n.children.forEach((c, i) => {
      expect(within(c, n)).toBe(true);
      if (n.crowd) expect(overlap(c, n.seats)).toBe(false);
      n.children.slice(i + 1).forEach((d) => expect(overlap(c, d)).toBe(false));
      check(c);
    });
    check(map.root);
  });

  it('follows people through the tree, including aboard a ship that moves', () => {
    expect(at('Isolde Marr', 0)).toBe('Veyra > Harrow > The Saltmark > Ondry > Lantern Quarter > The Blue Heron > Heron attic');
    expect(at('Captain Rook', 1)).toContain('Ondry docks > Kestrel');
    expect(at('Captain Rook', 4)).toBe('Veyra > Kestrel > Kestrel bridge');
    expect(at('Captain Rook', 5)).toBe('Veyra > Tace > Cold Harbour > Kestrel > Kestrel bridge');
  });

  it('shows places only once the reader knows them, and a ship only where it is', () => {
    const shown = (chapter: number) => [...ends(map)[chapter].visible].map((id) => map.nodes.get(id)!.name);
    expect(shown(0)).not.toContain('Tace');
    expect(shown(0)).not.toContain('Crypt');
    expect(shown(5)).toContain('Tace');
    for (let c = 1; c < ends(map).length; c++) expect(shown(c).filter((n) => n === 'Kestrel')).toHaveLength(1);
  });

  it('keeps someone at their last known place when a chapter loses track of them', () => {
    expect(ends(map)[3].where.get('Inspector Cole')).toMatchObject({ certain: false, since: 1 });
    expect(at('Inspector Cole', 3)).toContain('Customs house');
  });

  it('sets aside places the book has not located', () => {
    expect(at('Old Orrin', 3)).toBe("Not placed yet > Orrin's cottage");
  });

  it('can follow a few people, with only the places they have been', () => {
    const cast = castOf(sampleSnapshots);
    const small = buildCharacterMap(sampleSnapshots, undefined, cast.filter((c) => ['Tobin Vale', 'Sister Agnes'].includes(c.name)));
    const shown = (chapter: number) => [...ends(small)[chapter].visible].map((id) => small.nodes.get(id)!.name);
    expect([...ends(small)[7].where.keys()].sort()).toEqual(['Sister Agnes', 'Tobin Vale']);
    expect(shown(0)).toContain('The Blue Heron');
    expect(shown(7)).toEqual(expect.arrayContaining(['Crypt', 'Shaft Nine', 'Kestrel bridge']));
    expect(shown(7)).not.toContain('Infirmary');
    expect(shown(7).filter((n) => n === 'Kestrel')).toHaveLength(1);
    expect(small.nodes.size).toBeLessThan(map.nodes.size);
  });

  it('copes with a book analyzed before places had parents', () => {
    const person = (name: string, currentLocation: string) => ({ name, aliases: [], importance: 'main', status: 'alive', currentLocation }) as unknown as Character;
    const old: Snapshot[] = [{ index: 0, result: { summary: '', characters: [person('A', 'Roke'), person('B', 'Her hut'), person('C', 'Unknown')], locations: [{ name: 'Roke', description: '' }] as LocationInfo[] } }];
    const { root, frames } = buildCharacterMap(old);
    expect(root.children.map((n) => n.name)).toEqual(['Roke', 'Her hut']);
    expect([...frames[0].where.keys()]).toEqual(['A', 'B']);
    expect(buildCharacterMap([]).frames).toEqual([]);
  });
});
