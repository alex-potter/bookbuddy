/**
 * Turns a book's snapshots into a map: circles inside circles, and who is where
 * in each chapter. Positions are worked out once for all the chapters given, so
 * places stay put while the reader moves between chapters.
 *
 * Pure TypeScript. Only pass chapters the reader has reached.
 */

import type { Character, LocationInfo, Snapshot } from '@/types';
import { findPlace, isRealPlace } from './place-tree';

export interface MapNode {
  id: string;
  name: string;
  place: LocationInfo;
  parent: MapNode | null;
  children: MapNode[];
  /** Where people who are here, but not in any smaller place inside it, stand. */
  seats: Circle;
  /** Most people here at once, in any chapter. */
  crowd: number;
  x: number;
  y: number;
  r: number;
  depth: number;
}

export interface Whereabouts {
  node: MapNode;
  /** Chapter they arrived. */
  since: number;
  /** False when this chapter doesn't say where they are, so this is where they last were. */
  certain: boolean;
}

export interface MapFrame {
  index: number;                      // chapter
  visible: Set<string>;               // ids of places known by now
  where: Map<string, Whereabouts>;    // by character name
  status: Map<string, Character['status']>;
}

export interface CharacterMapData {
  root: MapNode;
  nodes: Map<string, MapNode>;
  frames: MapFrame[];
  cast: Character[];                  // most important first
}

export interface Circle { x: number; y: number; r: number }

const UNPLACED = 'Not placed yet';
const LEAF = 15;
const key = (s: string) => s.toLowerCase().trim();

// ─── Packing ─────────────────────────────────────────────────────────────────

/** Smallest circle around the others, near enough. */
export function enclose(circles: Circle[]): Circle {
  if (circles.length === 1) return { ...circles[0] };
  let x = circles.reduce((s, c) => s + c.x, 0) / circles.length;
  let y = circles.reduce((s, c) => s + c.y, 0) / circles.length;
  const reach = (c: Circle) => Math.hypot(c.x - x, c.y - y) + c.r;
  // Keep stepping toward whichever circle sticks out most, a little less each time.
  for (let i = 1; i <= 200; i++) {
    const far = circles.reduce((a, b) => (reach(b) > reach(a) ? b : a));
    x += (far.x - x) / (i + 1);
    y += (far.y - y) / (i + 1);
  }
  return { x, y, r: Math.max(...circles.map(reach)) };
}

/** Place circles close together without overlap, biggest in the middle. `tall` > 1 favours a portrait shape. */
export function pack(radii: number[], gap: number, tall = 1): Circle[] {
  const order = radii.map((_, i) => i).sort((a, b) => radii[b] - radii[a] || a - b);
  const placed: Circle[] = [];
  const result: Circle[] = [];
  for (const i of order) {
    const r = radii[i];
    let best: Circle | undefined;
    if (placed.length === 0) best = { x: 0, y: 0, r };
    else {
      const candidates: Circle[] = [];
      for (let a = 0; a < placed.length; a++) {
        const da = placed[a].r + r + gap;
        candidates.push({ x: placed[a].x, y: placed[a].y + da, r }, { x: placed[a].x, y: placed[a].y - da, r });
        for (let b = a + 1; b < placed.length; b++) {
          // The two spots touching both neighbours.
          const db = placed[b].r + r + gap;
          const dx = placed[b].x - placed[a].x, dy = placed[b].y - placed[a].y;
          const d = Math.hypot(dx, dy);
          if (d > da + db || d === 0) continue;
          const along = (da * da - db * db + d * d) / (2 * d);
          const off = Math.sqrt(Math.max(0, da * da - along * along));
          for (const s of [1, -1]) {
            candidates.push({ x: placed[a].x + (dx * along - s * dy * off) / d, y: placed[a].y + (dy * along + s * dx * off) / d, r });
          }
        }
      }
      const cost = (c: Circle) => Math.hypot(c.x * tall, c.y);
      candidates.sort((p, q) => cost(p) - cost(q));
      best = candidates.find((c) => placed.every((p) => Math.hypot(p.x - c.x, p.y - c.y) >= p.r + r + gap - 1e-6))!;
    }
    placed.push(best);
    result[i] = best;
  }
  return result;
}

const seatRadius = (crowd: number) => 9 + 7 * Math.sqrt(crowd);

function layOut(node: MapNode): void {
  node.children.forEach(layOut);
  const inner = node.children.map((c) => c.r);
  if (node.children.length === 0) {
    node.r = LEAF + (node.crowd ? 7 * Math.sqrt(node.crowd) : 0);
    node.seats = { x: 0, y: 0, r: node.r };
    return;
  }
  if (node.crowd) inner.push(seatRadius(node.crowd));
  const circles = pack(inner, 5, node.parent ? 1 : 1.5);
  const around = enclose(circles);
  node.children.forEach((c, i) => { c.x = circles[i].x - around.x; c.y = circles[i].y - around.y; });
  const seat = node.crowd ? circles[circles.length - 1] : { x: around.x, y: around.y, r: LEAF };
  node.seats = { x: seat.x - around.x, y: seat.y - around.y, r: seat.r };
  node.r = around.r + 7;
}

/** Positions were relative to the parent; make them absolute. */
function settle(node: MapNode, x: number, y: number): void {
  node.x += x;
  node.y += y;
  node.seats = { ...node.seats, x: node.seats.x + node.x, y: node.seats.y + node.y };
  node.children.forEach((c) => settle(c, node.x, node.y));
}

// ─── Building ────────────────────────────────────────────────────────────────

const IMPORTANCE = { main: 0, secondary: 1, minor: 2 };

export function buildCharacterMap(snapshots: Snapshot[]): CharacterMapData {
  const sorted = [...snapshots].sort((a, b) => a.index - b.index);
  const latest = sorted[sorted.length - 1]?.result;
  const places = latest?.locations ?? [];
  // Analyses often call many people "main", so whoever turns up in more chapters goes first.
  const seenIn = new Map<string, Set<string>>();
  for (const s of sorted) for (const c of s.result.characters) if (c.lastSeen) seenIn.set(key(c.name), (seenIn.get(key(c.name)) ?? new Set()).add(c.lastSeen));
  const chapters = (c: Character) => Math.max(...[c.name, ...(c.aliases ?? [])].map((n) => seenIn.get(key(n))?.size ?? 0));
  const cast = [...(latest?.characters ?? [])].sort((a, b) => (IMPORTANCE[a.importance] ?? 2) - (IMPORTANCE[b.importance] ?? 2) || chapters(b) - chapters(a));

  /** The latest entry for a place, however an earlier chapter named it. */
  const current = (name: string, then: LocationInfo[]): LocationInfo => {
    const old = findPlace(then, name);
    for (const n of [name, ...(old ? [old.name, ...(old.aliases ?? [])] : [])]) {
      const now = findPlace(places, n);
      if (now) return now;
    }
    return old ?? { name: name.trim(), description: '' };
  };

  /** A place and what it is inside, smallest first. Only things that move are read from the chapter itself. */
  const chain = (start: LocationInfo, then: LocationInfo[]): LocationInfo[] => {
    const list = [start];
    for (let p = start; ;) {
      const parentName = p.moves ? (findPlace(then, p.name)?.parentLocation ?? p.parentLocation) : p.parentLocation;
      if (!parentName) break;
      const parent = current(parentName, then);
      if (list.some((x) => key(x.name) === key(parent.name))) break;
      list.push(parent);
      p = parent;
    }
    return list;
  };

  const blank = (id: string, name: string, place: LocationInfo, parent: MapNode | null): MapNode => ({
    id, name, place, parent, children: [], crowd: 0, x: 0, y: 0, r: 0, depth: parent ? parent.depth + 1 : 0, seats: { x: 0, y: 0, r: 0 },
  });
  const root = blank('', 'Everywhere', { name: 'Everywhere', description: '' }, null);
  const nodes = new Map<string, MapNode>([['', root]]);

  const isParent = new Set<string>();
  for (const s of sorted) for (const p of s.result.locations ?? []) if (p.parentLocation) isParent.add(key(current(p.parentLocation, s.result.locations ?? []).name));
  const isBig = (p: LocationInfo) => isParent.has(key(p.name)) || ['cosmos', 'world', 'region', 'settlement'].includes(p.size ?? '');
  const anyBig = places.some(isBig);

  // A ship gets one circle for each place it has been, and only the current one is shown.
  const nodeFor = (place: LocationInfo, then: LocationInfo[]): MapNode => {
    const path = chain(place, then).reverse();
    if (anyBig && !isBig(path[0])) path.unshift({ name: UNPLACED, description: 'The book hasn’t said where these are.' });
    let at = root;
    for (const p of path) {
      const id = `${at.id}/${key(p.name)}`;
      let next = nodes.get(id);
      if (!next) {
        next = blank(id, p.name, p, at);
        nodes.set(id, next);
        at.children.push(next);
      }
      at = next;
    }
    return at;
  };

  const frames: MapFrame[] = [];
  let before = new Map<string, Whereabouts>();
  for (const { index, result } of sorted) {
    const then = result.locations ?? [];
    const visible = new Set<string>(['']);
    const show = (n: MapNode | null) => { for (; n; n = n.parent) visible.add(n.id); };
    for (const p of then) if (isRealPlace(p.name)) show(nodeFor(current(p.name, then), then));

    const where = new Map<string, Whereabouts>();
    const status = new Map<string, Character['status']>();
    for (const now of cast) {
      const names = new Set([now.name, ...(now.aliases ?? [])].map(key));
      const c = result.characters.find((x) => key(x.name) === key(now.name)) ?? result.characters.find((x) => names.has(key(x.name)));
      if (!c) continue;
      status.set(now.name, c.status);
      const last = before.get(now.name);
      const at = c.currentLocation?.trim();
      if (isRealPlace(at)) {
        const node = nodeFor(current(at, then), then);
        where.set(now.name, { node, since: last?.node === node ? last.since : index, certain: true });
      } else if (last) {
        // Still aboard, if they were last seen on something that has moved since.
        where.set(now.name, { ...last, node: nodeFor(last.node.place, then), certain: false });
      }
    }
    const counts = new Map<MapNode, number>();
    for (const { node } of where.values()) {
      show(node);
      counts.set(node, (counts.get(node) ?? 0) + 1);
    }
    for (const [node, n] of counts) node.crowd = Math.max(node.crowd, n);
    frames.push({ index, visible, where, status });
    before = where;
  }

  layOut(root);
  settle(root, 0, 0);
  return { root, nodes, frames, cast };
}

/** False for the group of places the book hasn't located, and anything in it. */
export const isPlaced = (n: MapNode): boolean => (n.parent?.parent ? isPlaced(n.parent) : n.name !== UNPLACED);

/** Names of the places around a node, biggest first, without the root. */
export function pathTo(node: MapNode): MapNode[] {
  const path: MapNode[] = [];
  for (let n: MapNode | null = node; n?.parent; n = n.parent) path.unshift(n);
  return path;
}
