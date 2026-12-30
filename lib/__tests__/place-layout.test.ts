import { describe, expect, it } from 'vitest';
import type { Character, LocationInfo, Snapshot } from '@/types';
import { buildCharacterMap, enclose, pack, pathTo, type MapNode } from '../place-layout';
import { sampleSnapshots } from '../sample-story';

const map = buildCharacterMap(sampleSnapshots);
const at = (who: string, chapter: number) => {
  const w = map.frames[chapter].where.get(who)!;
  return pathTo(w.node).map((n) => n.name).join(' > ');
};

describe('pack', () => {
  it('never overlaps, and stays compact', () => {
    const radii = Array.from({ length: 60 }, (_, i) => 10 + (i * 7) % 23);
    const circles = pack(radii, 4);
    circles.forEach((a, i) => circles.slice(i + 1).forEach((b) =>
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r + 4 - 0.001)));
    const area = radii.reduce((s, r) => s + r * r, 0);
    expect(enclose(circles).r ** 2).toBeLessThan(area * 2.2);
  });
});

describe('buildCharacterMap', () => {
  it('nests every place inside its parent without overlapping its neighbours', () => {
    const check = (n: MapNode) => n.children.forEach((c, i) => {
      expect(Math.hypot(c.x - n.x, c.y - n.y) + c.r).toBeLessThanOrEqual(n.r + 0.01);
      n.children.slice(i + 1).forEach((d) => expect(Math.hypot(c.x - d.x, c.y - d.y)).toBeGreaterThanOrEqual(c.r + d.r));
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
    const shown = (chapter: number) => [...map.frames[chapter].visible].map((id) => map.nodes.get(id)!.name);
    expect(shown(0)).not.toContain('Tace');
    expect(shown(0)).not.toContain('Crypt');
    expect(shown(5)).toContain('Tace');
    for (let c = 1; c < map.frames.length; c++) expect(shown(c).filter((n) => n === 'Kestrel')).toHaveLength(1);
  });

  it('keeps someone at their last known place when a chapter loses track of them', () => {
    expect(map.frames[3].where.get('Inspector Cole')).toMatchObject({ certain: false, since: 1 });
    expect(at('Inspector Cole', 3)).toContain('Customs house');
  });

  it('sets aside places the book has not located', () => {
    expect(at('Old Orrin', 3)).toBe("Not placed yet > Orrin's cottage");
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
