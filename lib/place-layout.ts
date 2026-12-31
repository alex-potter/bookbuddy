/**
 * Turns a book's snapshots into a map: boxes inside boxes, and who is where
 * in each chapter. Positions are worked out once for all the chapters given, so
 * places stay put while the reader moves between chapters.
 *
 * Pure TypeScript. Only pass chapters the reader has reached.
 */

import type { Character, LocationInfo, Snapshot } from '@/types';
import { isRealPlace, placeKey, placeLabel } from './place-tree';

export interface MapNode {
  id: string;
  name: string;
  /** The name without what the boxes around it already say. */
  label: string;
  place: LocationInfo;
  parent: MapNode | null;
  children: MapNode[];
  /** Where people who are here, but not in any smaller place inside it, stand. */
  seats: Box;
  /** Most people here at once, in any chapter. */
  crowd: number;
  weight: number;
  /** How its children are arranged, which stays the same when they change size. */
  rows: Row[];
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Whereabouts {
  node: MapNode;
  /** Chapter they arrived. */
  since: number;
  /** False when this chapter doesn't say where they are, so this is where they last were. */
  certain: boolean;
  /** Last chapter they appeared in. */
  seen: number;
}

export interface MapFrame {
  index: number;                      // chapter
  /** Which of the chapter's `steps` this is, from 0. The last is where everyone is when it ends. */
  step: number;
  steps: number;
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

/** `x` and `y` are the middle. */
export interface Box { x: number; y: number; w: number; h: number }

/** Width / height of the map area on a phone. */
export const PORTRAIT = 0.76;

const UNPLACED = 'Not placed yet';
const key = (s: string) => s.toLowerCase().trim();

// ─── Floor plan ──────────────────────────────────────────────────────────────

/** Share of a place's height kept for its name. */
const HEADER = 0.1;
const PADDING = 0.02;

/** Items next to each other, across the box or down it. */
interface Row { across: boolean; items: number[] }

/**
 * Which items go next to each other, so that boxes get close to the wanted shape. Rows are built one
 * at a time, adding items while that brings them closer to it
 * (a squarified treemap, Bruls et al., but aiming for `aspect` = width / height).
 */
function planRows(weights: number[], box: Box, aspect: number): Row[] {
  const order = weights.map((_, i) => i).sort((a, b) => weights[b] - weights[a] || a - b);
  const rows: Row[] = [];
  let { w, h } = box, remaining = weights.reduce((a, b) => a + b, 0);
  for (let start = 0; start < order.length;) {
    const across = w / h > aspect; // cut a column off a wide space, a row off a tall one
    const plan = (count: number) => {
      const items = order.slice(start, start + count);
      const sum = items.reduce((t, i) => t + weights[i], 0);
      const depth = (across ? w : h) * (sum / remaining);
      const worst = Math.max(...items.map((i) => {
        const length = (across ? h : w) * (weights[i] / sum);
        const shape = across ? depth / length : length / depth;
        return Math.max(shape / aspect, aspect / shape);
      }));
      return { items, sum, depth, worst };
    };
    let best = plan(1);
    for (let n = 2; start + n <= order.length; n++) {
      const next = plan(n);
      if (next.worst > best.worst) break;
      best = next;
    }
    rows.push({ across, items: best.items });
    if (across) w -= best.depth; else h -= best.depth;
    remaining -= best.sum;
    start += best.items.length;
  }
  return rows;
}

/** Fill a box with those rows, each item getting its share. */
function fillRows(rows: Row[], weights: number[], box: Box): Box[] {
  const result: Box[] = [];
  let left = box.x - box.w / 2, top = box.y - box.h / 2, { w, h } = box;
  let remaining = weights.reduce((a, b) => a + b, 0);
  for (const { across, items } of rows) {
    const sum = items.reduce((t, i) => t + weights[i], 0), depth = (across ? w : h) * (sum / remaining);
    let along = across ? top : left;
    for (const i of items) {
      const length = (across ? h : w) * (weights[i] / sum);
      const b = across ? { w: depth, h: length } : { w: length, h: depth };
      result[i] = { ...b, x: (across ? left : along) + b.w / 2, y: (across ? along : top) + b.h / 2 };
      along += length;
    }
    if (across) { left += depth; w -= depth; } else { top += depth; h -= depth; }
    remaining -= sum;
  }
  return result;
}

/** Divide a box between items by weight, filling it completely. */
export const divide = (weights: number[], box: Box, aspect: number): Box[] => fillRows(planRows(weights, box, aspect), weights, box);

const seatWeight = (crowd: number) => (crowd ? 0.6 + 0.4 * crowd : 0);

function weigh(node: MapNode): number {
  node.weight = node.children.length
    ? 0.4 + 1.1 * (seatWeight(node.crowd) + node.children.reduce((sum, c) => sum + weigh(c), 0))
    : 1 + 0.4 * node.crowd;
  return node.weight;
}

function layOut(node: MapNode, box: Box, aspect: number): void {
  Object.assign(node, box);
  node.seats = box;
  if (!node.children.length) return;
  const pad = node.parent ? PADDING * Math.min(box.w, box.h) : 0;
  const header = node.parent ? HEADER * box.h : 0;
  let top = box.y - box.h / 2 + header;
  let h = box.h - header - pad;
  const w = box.w - 2 * pad;
  if (node.crowd) {
    // People here but in no smaller place stand in an open strip under the name.
    const seat = seatWeight(node.crowd);
    const strip = h * Math.min(0.5, Math.max(0.16, seat / (seat + node.children.reduce((sum, c) => sum + c.weight, 0))));
    node.seats = { x: box.x, y: top + strip / 2, w, h: strip };
    top += strip;
    h -= strip;
  }
  const gap = 0.012 * Math.min(w, h);
  const weights = node.children.map((c) => c.weight), inner = { x: box.x, y: top + h / 2, w, h };
  node.rows = planRows(weights, inner, aspect);
  fillRows(node.rows, weights, inner)
    .forEach((b, i) => layOut(node.children[i], { ...b, w: b.w - 2 * gap, h: b.h - 2 * gap }, aspect));
}

/** Where a place's children go, with room for its name, and for people who are in no smaller place. */
function childBoxes(node: MapNode, box: Box, rows: Row[], weights: number[], crowd: number, sy: number): { boxes: Box[]; seats: Box } {
  const pad = node.parent ? PADDING * Math.min(box.w, box.h) : 0;
  const header = node.parent ? Math.min(box.h * 0.3, Math.max(HEADER * box.h, TITLE / sy)) : 0;
  let top = box.y - box.h / 2 + header, h = box.h - header - pad, seats = box;
  const w = box.w - 2 * pad;
  if (crowd) {
    const seat = seatWeight(crowd), strip = h * Math.min(0.4, Math.max(0.14, seat / (seat + weights.reduce((a, b) => a + b, 0))));
    seats = { x: box.x, y: top + strip / 2, w, h: strip };
    top += strip;
    h -= strip;
  }
  const gap = 0.012 * Math.min(w, h);
  return { seats, boxes: fillRows(rows, weights, { x: box.x, y: top + h / 2, w, h }).map((b) => ({ ...b, w: b.w - 2 * gap, h: b.h - 2 * gap })) };
}

/** A place opens up on the screen, showing what is inside, from this size in pixels. */
export const OPEN_W = 120;
export const OPEN_H = 150;
/** Room for the smallest faces under a name. */
export const FACE_ROOM = 24;
/** Height of the name of a place that is open, in pixels. */
export const TITLE = 22;

export interface Placed {
  box: Box;
  seats: Box;
  /** Too small to name everything inside, so it stays closed until it is wider than this many pixels. */
  shutBelow?: number;
}

/**
 * The layout for one moment, when `focus` fills `screen` pixels: places keep their position next to each other,
 * but those with people in them take room from the others until their name fits. `fits` says if it does.
 * Everything outside `focus` stays as it is, and places the reader hasn't got to (not `shown`) take next to no room.
 */
export function makeRoom(focus: MapNode, screen: { w: number; h: number }, people: MapNode[], shown: (n: MapNode) => boolean, fits: (n: MapNode, w: number, h: number) => boolean): Map<MapNode, Placed> {
  const placed = new Map<MapNode, Placed>();
  const inside = new Map<MapNode, number>(), here = new Map<MapNode, number>();
  for (const n of people) { here.set(n, (here.get(n) ?? 0) + 1); for (let p: MapNode | null = n; p; p = p.parent) inside.set(p, (inside.get(p) ?? 0) + 1); }
  const sx = screen.w / focus.w, sy = screen.h / focus.h;
  const base = (n: MapNode) => n.children.map((c) => (shown(c) ? c.weight : c.weight / 1000));
  const isOpen = (n: MapNode, b: Box) => n === focus || (n.children.some(shown) && b.w * sx > OPEN_W && b.h * sy > OPEN_H);

  const cramped = new Set<MapNode>();
  /** Children with people in them whose name doesn't fit. */
  const tooSmall = (node: MapNode, boxes: Box[]) => node.children.flatMap((c, i) => {
    const w = boxes[i].w * sx, h = boxes[i].h * sy;
    return inside.get(c) && !fits(c, w, isOpen(c, boxes[i]) ? TITLE : h - FACE_ROOM) ? [i] : [];
  });
  /** Returns how many names inside didn't fit. */
  const fill = (node: MapNode, box: Box): number => {
    placed.set(node, { box, seats: box });
    if (!node.children.length) return 0;
    if (!inside.get(node) || !isOpen(node, box)) return settle(node, box, node.rows, base(node));
    // Growing in place is best. If too many share a row, arrange them anew, first in the shape of the box and then wider.
    let best = { short: Infinity, rows: node.rows, weights: base(node) };
    const total = best.weights.reduce((a, b) => a + b, 0);
    for (const aspect of [0, 1, 1.6, 2.4, 0.7]) {
      const own = base(node), weights = node.children.map((c, i) => (aspect && shown(c) ? (inside.get(c) ? 1 + 0.1 * Math.min(5, inside.get(c)!) : 0.12) * total / node.children.length : own[i]));
      const rows = aspect ? planRows(weights, { x: 0, y: 0, w: box.w * sx, h: box.h * sy }, aspect) : node.rows;
      for (let round = 0; round < ROUNDS; round++) {
        const { boxes } = childBoxes(node, box, rows, weights, here.get(node) ?? 0, sy);
        const short = tooSmall(node, boxes);
        if (short.length < best.short) best = { short: short.length, rows, weights: [...weights] };
        if (!short.length) break;
        for (const i of short) weights[i] *= 1.25;
      }
      if (!best.short) break;
    }
    let left = best.short + settle(node, box, best.rows, best.weights);
    // A place that is open may need more room for what is in it.
    let { weights } = best;
    for (let round = 0; left > best.short && round < 8; round++) {
      weights = weights.map((w, i) => (cramped.has(node.children[i]) ? w * 1.2 : w));
      const { boxes } = childBoxes(node, box, best.rows, weights, here.get(node) ?? 0, sy);
      const short = tooSmall(node, boxes);
      if (short.length > best.short) { for (const i of short) weights[i] *= 1.2; continue; }
      const now = best.short + settle(node, box, best.rows, weights);
      if (now < left) { left = now; best.weights = weights; }
    }
    left = best.short + settle(node, box, best.rows, best.weights);
    if (best.short && node !== focus) placed.get(node)!.shutBelow = box.w * sx * 1.4;
    return left;
  };
  const settle = (node: MapNode, box: Box, rows: Row[], weights: number[]) => {
    const { boxes, seats } = childBoxes(node, box, rows, weights, here.get(node) ?? 0, sy);
    placed.set(node, { box, seats });
    let short = 0;
    node.children.forEach((c, i) => {
      const n = fill(c, boxes[i]);
      if (n) cramped.add(c); else cramped.delete(c);
      short += n;
    });
    return short;
  };
  fill(focus, focus);
  return placed;
}
const ROUNDS = 24;

// ─── Moves within a chapter ──────────────────────────────────────────────────

/**
 * Line up everyone's stops in one chapter. The longest journey sets the steps, and
 * the others are fitted to it so that people who share a place are there together.
 * The book rarely gives times, so this is an order of events and not a clock.
 */
export function lineUp<T>(paths: T[][]): T[][] {
  const lead = paths.reduce<T[]>((a, b) => (b.length > a.length ? b : a), []);
  return paths.map((path) => {
    // best[i][j]: most steps shared with the lead up to step i, when standing at stop j.
    const best: number[][] = [];
    lead.forEach((place, i) => {
      best.push(path.map((stop, j) => {
        const before = i === 0 ? (j === 0 ? 0 : -Infinity) : Math.max(best[i - 1][j], j > 0 ? best[i - 1][j - 1] : -Infinity);
        return before + (stop === place ? 1 : 0);
      }));
    });
    const result: T[] = [];
    for (let i = lead.length - 1, j = path.length - 1; i >= 0; i--) {
      result.unshift(path[j]);
      if (i > 0 && j > 0 && best[i - 1][j - 1] >= best[i - 1][j]) j--;
    }
    return result;
  });
}

// ─── Looking things up ───────────────────────────────────────────────────────

/** Entries by name, then by an alias that only one of them has. Lists here don't change, so each is indexed once. */
interface Index<T> { byName: Map<string, T>; byAlias: Map<string, T | null> }
const indexes = new WeakMap<object, Index<unknown>>();

function indexOf<T extends { name: string; aliases?: string[] }>(list: T[], toKey: (s: string) => string): Index<T> {
  let index = indexes.get(list) as Index<T> | undefined;
  if (!index) {
    index = { byName: new Map(), byAlias: new Map() };
    for (const x of list) {
      if (!index.byName.has(toKey(x.name))) index.byName.set(toKey(x.name), x);
      for (const a of new Set(x.aliases?.map(toKey))) index.byAlias.set(a, index.byAlias.has(a) ? null : x);
    }
    indexes.set(list, index);
  }
  return index;
}

/** Same as `findPlace`, for lists that are looked at thousands of times. */
function findPlace(places: LocationInfo[], name: string | undefined): LocationInfo | undefined {
  if (!name?.trim()) return undefined;
  const { byName, byAlias } = indexOf(places, placeKey);
  return byName.get(placeKey(name)) ?? byAlias.get(placeKey(name)) ?? undefined;
}

// ─── Building ────────────────────────────────────────────────────────────────

const IMPORTANCE = { main: 0, secondary: 1, minor: 2 };

/** Everyone in the latest of these chapters, most prominent first. */
export function castOf(snapshots: Snapshot[]): Character[] {
  const sorted = [...snapshots].sort((a, b) => a.index - b.index);
  const latest = sorted[sorted.length - 1]?.result;
  // Analyses often call many people "main", so whoever turns up in more chapters goes first.
  const seenIn = new Map<string, Set<string>>();
  for (const s of sorted) for (const c of s.result.characters) if (c.lastSeen) seenIn.set(key(c.name), (seenIn.get(key(c.name)) ?? new Set()).add(c.lastSeen));
  const chapters = (c: Character) => Math.max(...[c.name, ...(c.aliases ?? [])].map((n) => seenIn.get(key(n))?.size ?? 0));
  return [...(latest?.characters ?? [])].sort((a, b) => (IMPORTANCE[a.importance] ?? 2) - (IMPORTANCE[b.importance] ?? 2) || chapters(b) - chapters(a));
}

/** `aspect` is the shape of the screen, which every place's box stays as close to as it can.
 * With a `group`, only those people are shown, and only places one of them has been. */
export function buildCharacterMap(snapshots: Snapshot[], aspect = PORTRAIT, group?: Character[]): CharacterMapData {
  const sorted = [...snapshots].sort((a, b) => a.index - b.index);
  const latest = sorted[sorted.length - 1]?.result;
  const places = latest?.locations ?? [];
  const cast = group ?? castOf(sorted);
  const castNames = cast.map((c) => [c.name, ...(c.aliases ?? [])].map(key));
  const entry = new Map<string, Character>(); // each person's entry in the chapter before
  const visited = new Set<string>();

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
      // A ship without a port in this chapter is under way, whatever port it has later.
      const parentName = (p.moves && findPlace(then, p.name) || p).parentLocation;
      if (!parentName) break;
      const parent = current(parentName, then);
      if (list.some((x) => key(x.name) === key(parent.name))) break;
      list.push(parent);
      p = parent;
    }
    return list;
  };

  const around = (n: MapNode | null): string[] => (n?.parent ? [n.name, ...around(n.parent)] : []);
  const blank = (id: string, name: string, place: LocationInfo, parent: MapNode | null): MapNode => ({
    id, name, label: placeLabel(name, around(parent)), place, parent, children: [], crowd: 0, weight: 0, rows: [], x: 0, y: 0, w: 0, h: 0, seats: { x: 0, y: 0, w: 0, h: 0 },
  });
  const root = blank('', 'Everywhere', { name: 'Everywhere', description: '' }, null);
  const nodes = new Map<string, MapNode>([['', root]]);

  const isParent = new Set<string>();
  for (const s of sorted) for (const p of s.result.locations ?? []) if (p.parentLocation) isParent.add(key(current(p.parentLocation, s.result.locations ?? []).name));
  const isBig = (p: LocationInfo) => isParent.has(key(p.name)) || ['cosmos', 'world', 'region', 'settlement'].includes(p.size ?? '');
  const anyBig = places.some(isBig);

  // A ship gets one box for each place it has been, and only the current one is shown.
  const settled = new Map<LocationInfo, MapNode>();
  const nodeFor = (place: LocationInfo, then: LocationInfo[]): MapNode => {
    const known = settled.get(place);
    if (known) return known;
    const path = chain(place, then).reverse();
    const fixed = !path.some((p) => p.moves);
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
    if (fixed) settled.set(place, at);
    return at;
  };

  const frames: MapFrame[] = [];
  let before = new Map<string, Whereabouts>();
  let lastSeen = new Map<string, string>();
  for (const { index, result, events } of sorted) {
    const then = result.locations ?? [];
    const appearing = events?.length ? new Set(events.flatMap((e) => e.characters.map(key))) : null;
    const seenNow = new Map<string, string>();
    const visible = new Set<string>(['']);
    const show = (n: MapNode | null) => { for (; n; n = n.parent) visible.add(n.id); };
    if (group) visited.forEach((id) => visible.add(id));
    else for (const p of then) if (isRealPlace(p.name)) show(nodeFor(current(p.name, then), then));

    const where = new Map<string, Whereabouts>();
    const status = new Map<string, Character['status']>();
    const paths = new Map<string, MapNode[]>();
    const { byName } = indexOf(result.characters, key);
    for (let i = 0; i < cast.length; i++) {
      const now = cast[i];
      let c: Character | undefined;
      for (const n of castNames[i]) if ((c = byName.get(n))) break;
      if (!c) continue;
      status.set(now.name, c.status);
      const last = before.get(now.name);
      // Most people do nothing in most chapters, and then share one entry with the chapter before.
      const same = entry.get(now.name) === c;
      entry.set(now.name, c);
      if (same && last && appearing && settled.get(last.node.place) === last.node && !castNames[i].some((n) => appearing.has(n))) {
        where.set(now.name, last);
        seenNow.set(now.name, c.lastSeen ?? '');
        continue;
      }
      const at = c.currentLocation?.trim();
      seenNow.set(now.name, c.lastSeen ?? '');
      // Everyone carries over from chapter to chapter, so being listed doesn't mean being there.
      const present = !last || (appearing
        ? [c.name, ...(c.aliases ?? [])].some((n) => appearing.has(key(n)))
        : (c.lastSeen ?? '') !== (lastSeen.get(now.name) ?? ''));
      const seen = present ? index : last.seen;
      if (isRealPlace(at)) {
        const node = nodeFor(current(at, then), then);
        where.set(now.name, { node, since: last?.node === node ? last.since : index, certain: true, seen });
        const path = [...(c.stops ?? []).map((s) => nodeFor(current(s, then), then)), node].filter((n, i, all) => n !== all[i - 1]);
        if (present && path.length > 1) paths.set(now.name, path);
      } else if (last) {
        // Still aboard, if they were last seen on something that has moved since.
        where.set(now.name, { ...last, node: nodeFor(last.node.place, then), certain: false, seen });
      }
    }
    const lined = lineUp([...paths.values()]);
    const steps = Math.max(1, lined[0]?.length ?? 1);
    const moments = Array.from({ length: steps }, (_, step) => {
      if (step === steps - 1) return where;
      const then = new Map(where);
      [...paths.keys()].forEach((name, i) => {
        const node = lined[i][step], last = before.get(name);
        const stayed = last?.node === node && lined[i].slice(0, step).every((n) => n === node);
        then.set(name, { ...where.get(name)!, node, since: stayed ? last.since : index });
      });
      return then;
    });
    const counts = new Map<MapNode, number>();
    for (const moment of moments) {
      const now = new Map<MapNode, number>();
      for (const { node } of moment.values()) {
        show(node);
        now.set(node, (now.get(node) ?? 0) + 1);
      }
      for (const [node, n] of now) counts.set(node, Math.max(counts.get(node) ?? 0, n));
    }
    // Places the group has left stay on the map, except positions of things that move on, like a ship.
    if (group) for (const node of counts.keys()) {
      const path = pathTo(node);
      const moving = path.findIndex((n) => n.place.moves);
      for (const n of moving < 0 ? path : path.slice(0, moving)) visited.add(n.id);
    }
    for (const [node, n] of counts) node.crowd = Math.max(node.crowd, n);
    moments.forEach((moment, step) => frames.push({ index, step, steps, visible, where: moment, status }));
    before = where;
    lastSeen = seenNow;
  }

  weigh(root);
  layOut(root, { x: 0, y: 0, w: 1000 * aspect, h: 1000 }, aspect);
  return { root, nodes, frames, cast };
}

/** False for the group of places the book hasn't located, and anything in it. */
const isPlaced = (n: MapNode): boolean => (n.parent?.parent ? isPlaced(n.parent) : n.name !== UNPLACED);

/** Names of the places around a node, biggest first, without the root. */
export function pathTo(node: MapNode): MapNode[] {
  const path: MapNode[] = [];
  for (let n: MapNode | null = node; n?.parent; n = n.parent) path.unshift(n);
  return path;
}

/** The smallest place with at least `share` of these people in it, counting each by weight. */
export function gatheringPlace(root: MapNode, people: Array<{ node: MapNode; weight: number }>, share: number): MapNode {
  const total = people.reduce((n, p) => n + p.weight, 0);
  const inside = new Map<MapNode, number>();
  for (const { node, weight } of people) for (const n of pathTo(node)) inside.set(n, (inside.get(n) ?? 0) + weight);
  let top = root;
  for (let next: MapNode | undefined = root; next;) {
    top = next;
    next = top.children.find((c) => total > 0 && (inside.get(c) ?? 0) >= share * total - 1e-9);
  }
  return top;
}

/** Where the map opens: the smallest place with most of the chapter's people in it, or with a whole followed group. */
export function openingPlace(root: MapNode, frame: MapFrame, cast: Character[], following = false): MapNode {
  const importance = new Map(cast.map((c) => [c.name, c.importance]));
  const people = [...frame.where].map(([name, w]) => ({
    ...w, placed: isPlaced(pathTo(w.node)[0]), weight: { main: 3, secondary: 2, minor: 1 }[importance.get(name) ?? 'minor'],
  }));
  const placed = people.filter((p) => p.placed);
  if (following) return gatheringPlace(root, placed, 1);
  // People in this chapter come first; a scattered cast would otherwise always mean the whole world.
  const here = people.filter((p) => p.seen === frame.index && p.certain);
  const hereAndPlaced = here.filter((p) => p.placed);
  const total = (list: typeof people) => list.reduce((n, p) => n + p.weight, 0);
  // A few in rooms the book hasn't located shouldn't pull the view away, but when most are, that is where the story is.
  const shown = total(hereAndPlaced) * 2 >= total(here) ? hereAndPlaced : here;
  return gatheringPlace(root, shown.length ? shown : placed, 0.7);
}
