import { deserialize, serialize } from 'node:v8';
import { describe, expect, it } from 'vitest';
import type { Character, Snapshot } from '@/types';
import { shareUnchanged } from '../share-unchanged';

const cast = (moved: number): Character[] => Array.from({ length: 100 }, (_, i) => ({
  name: `Person ${i}`, aliases: [], importance: 'minor', status: 'alive', lastSeen: 'One', relationships: [],
  currentLocation: i === moved ? 'Away' : 'Home', description: 'Someone with a long story behind them. '.repeat(5), recentEvents: 'Waited.',
}));

describe('shareUnchanged', () => {
  it('saves a long book in a fraction of the space, without changing it', () => {
    const snapshots: Snapshot[] = Array.from({ length: 30 }, (_, index) => ({ index, result: { characters: cast(index), summary: `${index}` } }));
    const shared = shareUnchanged(snapshots);
    expect(shared).toEqual(snapshots);
    expect(serialize(shared).length).toBeLessThan(serialize(snapshots).length / 8);
    expect(deserialize(serialize(shared))).toEqual(snapshots);
  });
});
