'use client';

import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { AnalysisResult, Character, PlaceSize, Snapshot } from '@/types';
import { normalizeTitle, shortTitle } from '@/lib/normalize-title';
import type { SnapshotTransform } from '@/lib/propagate-edit';
import GroupPicker from './GroupPicker';
import { buildCharacterMap, castOf, FACE_ROOM, makeRoom, openingPlace, OPEN_H, OPEN_W, pathTo, PORTRAIT, TITLE, type MapFrame, type MapNode, type Placed } from '@/lib/place-layout';
import { fitLabel, LABEL_PAD, type Label } from '@/lib/place-label';
import CharacterModal from '@/components/CharacterModal';
import LocationModal from '@/components/LocationModal';
import NarrativeArcModal from '@/components/NarrativeArcModal';
import Face, { FaceColors } from '@/components/ui/Face';
import { faceColors } from '@/lib/face-colors';
import { calledFor } from '@/lib/names';
import { useShareInvite } from './useShareInvite';
import { useMapCamera, type Camera } from './useMapCamera';

export interface MapMoment { title: string; stop: string; onBack?: () => void; backLabel?: string; onForward?: () => void; forwardLabel?: string }

interface Props {
  characters: Character[];
  snapshots: Snapshot[];
  /** Last chapter the reader may see. Later ones never reach the map. */
  lastChapter: number;
  chapterIndex: number;
  chapterTitles: string[];
  onChapterChange: (index: number) => void;
  currentResult?: AnalysisResult;
  onResultEdit?: (result: AnalysisResult, propagate?: SnapshotTransform) => void;
  onSearch?: () => void;
  /** Show what happened in a chapter. */
  onRecap?: (chapter: number) => void;
  /** The chapter bar below the map. The map says where in the story it is, stop by stop. */
  bar: (at: MapMoment) => ReactNode;
  /** Set when the whole book is read, so it can go in the shared library. */
  onShare?: () => void;
  /** How many things the reader could check, and what opens them. */
  checks?: number;
  onCheck?: () => void;
  bookTitle?: string;
  /** Names of the people to limit the map to. Empty = everyone. */
  followed?: string[];
  onFollow?: (names: string[]) => void;
}

type Selection = { type: 'character'; name: string } | { type: 'place'; id: string } | null;
type Details = { type: 'character' | 'location' | 'arc'; name: string } | null;

const FACE = 36;
/** Corners in pixels: soft for whole worlds, square for rooms. */
const CORNER: Record<PlaceSize, number> = { cosmos: 22, world: 20, region: 16, settlement: 12, district: 9, site: 6, room: 3 };
/** Older moves are left out of the trail, which would otherwise become a tangle. */
const TRAIL_STOPS = 7;
const GROUP_STOPS = 3;
/** Chapters after which someone who hasn't appeared again leaves the map. They stay in the list below and in search. */
const FORGET = { main: Infinity, secondary: 15, minor: 5 };

/** Color belongs to people. Places are neutral and get lighter further in. `level` is 0 for the place filling the screen. */
const surface = (level: number) => `color-mix(in srgb, var(--map-inner) ${Math.max(0, Math.min(100, 30 + level * 25))}%, var(--map-outer))`;

/** Rows of people, centred in a box `w` by `h` pixels. Returns fewer spots than `n` if they don't all fit. */
function seat(n: number, w: number, h: number, gap: number): Array<{ x: number; y: number }> {
  const maxCols = Math.max(1, Math.floor(w / gap)), maxRows = Math.max(1, Math.floor(h / gap));
  const count = Math.min(n, maxCols * maxRows);
  // Side by side before stacking.
  const cols = Math.min(maxCols, Math.max(Math.ceil(count / maxRows), Math.ceil(Math.sqrt(count * 1.6))));
  const rows = Math.ceil(count / cols);
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / cols);
    const inRow = row === rows - 1 ? count - row * cols : cols;
    return { x: ((i % cols) - (inRow - 1) / 2) * gap, y: (row - (rows - 1) / 2) * gap };
  });
}

/** Width of a text at 1px, in the app's own font. */
const widths = new Map<string, number>();
let pen: CanvasRenderingContext2D | null = null;
function measure(text: string): number {
  if (typeof document === 'undefined') return text.length * 0.6; // while building the site
  let w = widths.get(text);
  if (w === undefined) {
    if (!pen) { pen = document.createElement('canvas').getContext('2d')!; pen.font = `500 100px ${getComputedStyle(document.body).fontFamily}`; }
    w = pen.measureText(text).width / 100;
    widths.set(text, w);
  }
  return w;
}

/** Says that a line opens something. */
const More = () => <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="ml-1 flex-shrink-0 text-ink-dim" aria-hidden><path d="m6 3.5 4.5 4.5L6 12.5" /></svg>;

interface Spot { ax: number; ay: number; ox: number; oy: number; size: number; alpha: number }

export default function CharacterMap({
  characters, snapshots, lastChapter, chapterIndex, chapterTitles, onChapterChange, currentResult, onResultEdit, onSearch, onRecap, bar, onShare, checks = 0, onCheck, bookTitle, followed, onFollow,
}: Props) {
  const { invited, answer } = useShareInvite(bookTitle, !!onShare, snapshots);
  const allowed = useMemo(() => snapshots.filter((s) => s.index <= lastChapter), [snapshots, lastChapter]);
  const [aspect, setAspect] = useState(PORTRAIT);
  const everyone = useMemo(() => castOf(allowed), [allowed]);
  // Names can change as the book goes on, so a remembered one may now be an alias.
  const group = useMemo(() => {
    const names = new Set(followed?.map((n) => n.toLowerCase()));
    const members = everyone.filter((c) => [c.name, ...(c.aliases ?? [])].some((n) => names.has(n.toLowerCase())));
    return members.length ? members : undefined;
  }, [everyone, followed]);
  const map = useMemo(() => buildCharacterMap(allowed, aspect, group), [allowed, aspect, group]);
  const { frames, root, nodes, cast } = map;
  // The colors of the whole story, also when only some books of it are shown.
  const given = useContext(FaceColors);
  const colors = useMemo(() => (given.size ? given : faceColors(allowed)), [given, allowed]);

  // ── Chapter ────────────────────────────────────────────────────────────────
  // `step` is a stop within the chapter. Without one, the map shows how the chapter ends.
  const [moment, setMoment] = useState<{ chapter: number; step?: number }>({ chapter: chapterIndex });
  useEffect(() => { setMoment((m) => (m.chapter === chapterIndex ? m : { chapter: chapterIndex })); }, [chapterIndex]);
  const frameIndex = useMemo(() => {
    const exact = frames.findIndex((f) => f.index === moment.chapter && f.step === moment.step);
    if (exact >= 0) return exact;
    let i = 0;
    frames.forEach((f, j) => { if (f.index <= moment.chapter) i = j; });
    return i;
  }, [frames, moment]);
  const frame: MapFrame | undefined = frames[frameIndex];
  /** Frames where a chapter ends, which is where the slider stops. */
  const ends = useMemo(() => frames.flatMap((f, i) => (f.step === f.steps - 1 ? [i] : [])), [frames]);

  // Move the map at once, but tell the rest of the app only when the reader settles on a chapter.
  const tell = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(tell.current), []);
  const goTo = (i: number) => {
    const next = Math.max(0, Math.min(frames.length - 1, i));
    setMoment({ chapter: frames[next].index, step: frames[next].step });
    clearTimeout(tell.current);
    tell.current = setTimeout(() => onChapterChange(frames[next].index), 350);
  };

  const [selected, setSelected] = useState<Selection>(null);
  const [details, setDetails] = useState<Details>(null);
  const [choosing, setChoosing] = useState(false);
  const atEnd = frameIndex >= frames.length - 1;

  // ── What to draw ───────────────────────────────────────────────────────────
  // Places stay on the map when going back, up to the furthest chapter looked at, or it would
  // redraw with every step. Nothing here is past what the reader has read.
  const furthest = useRef(-1);
  furthest.current = Math.max(furthest.current, frame?.index ?? -1);
  const reached = furthest.current;
  const known = useMemo(() => {
    const ids = new Set<string>();
    for (const f of frames) if (f.index <= reached) for (const id of f.visible) ids.add(id);
    // A ship has a box for each place it has been, and only the current one is shown.
    for (const id of ids) { const n = nodes.get(id); if (n && pathTo(n).some((x) => x.place.moves)) ids.delete(id); }
    return ids;
  }, [frames, nodes, reached]);
  const kids = useCallback((n: MapNode) => n.children.filter((c) => known.has(c.id) || frame?.visible.has(c.id)), [frame, known]);

  // Chapters are counted by those analyzed, since a book can have title pages between them.
  const onMap = useCallback((name: string) => {
    const at = frame?.where.get(name);
    if (!at || !frame || group) return true;
    const since = ends.filter((i) => frames[i].index > at.seen && frames[i].index <= frame.index).length;
    return since <= FORGET[cast.find((c) => c.name === name)?.importance ?? 'minor'];
  }, [frame, frames, ends, group, cast]);

  // ── Making room ────────────────────────────────────────────────────────────
  /** The place that fills the screen. Inside it, places with people in them grow until their names fit. */
  const [focusId, setFocusId] = useState('');
  const [size, setSize] = useState({ w: 0, h: 0 });
  const focus = nodes.get(focusId) ?? root;
  const placed = useMemo(() => {
    if (!size.w || !frame) return new Map<MapNode, Placed>();
    const people = [...frame.where].filter(([name]) => onMap(name)).map(([, w]) => w.node);
    return makeRoom(focus, { w: size.w - 12, h: size.h - 12 }, people, (n) => known.has(n.id) || frame.visible.has(n.id), (n, w, h) => !!fitLabel(n.label, w, h, measure));
  }, [focus, size, frame, known, onMap]);
  /** Where a place belongs now. On the screen it may still be on its way there (`live`). */
  const target = useCallback((n: MapNode): Placed => placed.get(n) ?? { box: n, seats: n.seats }, [placed]);
  const live = useRef(new Map<MapNode, Placed>());
  const at = (n: MapNode): Placed => live.current.get(n) ?? target(n);
  const isOpen = useCallback((n: MapNode, cam: Camera): boolean => {
    if (n === root) return true;
    const { box: { w, h }, shutBelow = 0 } = target(n);
    return w * cam.k > Math.max(OPEN_W, shutBelow) && h * cam.k * cam.tall > OPEN_H && kids(n).length > 0 && isOpen(n.parent!, cam);
  }, [root, kids, target]);
  /** The name as it fits, leaving room for the people if there are any. */
  const labelFor = useCallback((n: MapNode, w: number, h: number, open: boolean, lived: boolean): Label | null => {
    if (!lived) return fitLabel(n.label, w, open ? TITLE : h, measure);
    return fitLabel(n.label, w, open ? TITLE : h - FACE_ROOM, measure) ?? fitLabel(n.label, w, h, measure) ?? { lines: [n.label], size: 11, height: 19 };
  }, []);

  /** Everyone's place on screen, given how far in we are zoomed. */
  const arrange = useCallback((cam: Camera) => {
    const { k } = cam, ky = k * cam.tall;
    const groups = new Map<MapNode, string[]>();
    const order = selected?.type === 'character' ? [selected.name, ...cast.map((c) => c.name).filter((n) => n !== selected.name)] : cast.map((c) => c.name);
    for (const name of order) {
      const at = frame?.where.get(name);
      if (!at || !(name === (selected?.type === 'character' && selected.name) || onMap(name))) continue;
      const shown = pathTo(at.node).find((n) => !isOpen(n, cam)) ?? at.node;
      groups.set(shown, [...(groups.get(shown) ?? []), name]);
    }
    const spots = new Map<string, Spot & { extra?: number }>();
    for (const [node, names] of groups) {
      const open = isOpen(node, cam);
      const { box, seats } = target(node), area = open ? seats : box;
      const w = area.w * k, title = open ? 0 : Math.min(labelFor(node, w, area.h * ky, false, true)?.height ?? 0, Math.max(0, area.h * ky - 20)), h = area.h * ky - title;
      const room = Math.min(w, h);
      const size = room < 26 ? 20 : room < 42 ? 26 : FACE;
      const places = seat(names.length, w - 6, h - 4, size + 5);
      names.forEach((name, i) => {
        const p = places[Math.min(i, places.length - 1)];
        const over = names.length - places.length;
        spots.set(name, {
          ax: area.x, ay: area.y, ox: p.x, oy: p.y + title / 2, size,
          alpha: i < places.length ? 1 : 0, extra: i === places.length - 1 && over > 0 ? over : undefined,
        });
      });
    }
    return spots;
  }, [frame, cast, selected, isOpen, onMap, target, labelFor]);

  // ── Movement ───────────────────────────────────────────────────────────────
  const faces = useRef(new Map<string, Spot>());
  /** Put everything in place at once next time, instead of moving it there. */
  const jump = useRef(true);
  const onFrame = useCallback((dt: number, cam: Camera) => {
    const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const targets = arrange(cam);
    const pull = still ? 1 : 1 - Math.exp(-dt / 130);
    let moving = false;
    for (const n of nodes.values()) {
      const to = target(n), was = live.current.get(n);
      if (was === to) continue;
      if (!was || jump.current || still) { live.current.set(n, to); continue; }
      const mix = (a: typeof to.box, b: typeof to.box) => ({ x: a.x + (b.x - a.x) * pull, y: a.y + (b.y - a.y) * pull, w: a.w + (b.w - a.w) * pull, h: a.h + (b.h - a.h) * pull });
      const far = Math.max(...(['x', 'y', 'w', 'h'] as const).map((d) => Math.abs(to.box[d] - was.box[d]) + Math.abs(to.seats[d] - was.seats[d]))) * cam.k;
      live.current.set(n, far < 0.4 ? to : { box: mix(was.box, to.box), seats: mix(was.seats, to.seats) });
      if (far >= 0.4) moving = true;
    }
    jump.current = false;
    for (const name of [...faces.current.keys()]) if (!targets.has(name)) faces.current.delete(name);
    for (const [name, to] of targets) {
      const at = faces.current.get(name);
      if (!at) { faces.current.set(name, { ...to, alpha: still ? to.alpha : 0 }); moving = true; continue; }
      if (Math.hypot(to.ax - at.ax, to.ay - at.ay) * cam.k + Math.hypot(to.ox - at.ox, to.oy - at.oy) + Math.abs(to.size - at.size) + Math.abs(to.alpha - at.alpha) * 20 < 0.4) {
        faces.current.set(name, { ...to });
        continue;
      }
      moving = true;
      const mix = (a: number, b: number) => a + (b - a) * pull;
      faces.current.set(name, { ax: mix(at.ax, to.ax), ay: mix(at.ay, to.ay), ox: mix(at.ox, to.ox), oy: mix(at.oy, to.oy), size: mix(at.size, to.size), alpha: mix(at.alpha, to.alpha) });
    }
    return moving;
  }, [arrange, nodes, target]);

  const [holder, setHolder] = useState<HTMLDivElement | null>(null);
  const range = useMemo(() => ({ min: 0.15, max: 40 }), []);

  const tap = (px: number, py: number) => {
    const { x, y, k, tall } = camera.current;
    const hit = [...faces.current].filter(([, s]) => s.alpha > 0.5)
      .map(([name, s]) => ({ name, d: Math.hypot((s.ax - x) * k + size.w / 2 + s.ox - px, (s.ay - y) * k * tall + size.h / 2 + s.oy - py) }))
      .sort((a, b) => a.d - b.d)[0];
    if (hit && hit.d < 24) return setSelected({ type: 'character', name: hit.name });

    const wx = x + (px - size.w / 2) / k, wy = y + (py - size.h / 2) / (k * tall);
    let node = root;
    for (let next: MapNode | undefined = root; next; next = isOpen(node, camera.current) ? kids(node).find((c) => { const b = at(c).box; return Math.abs(b.x - wx) <= b.w / 2 && Math.abs(b.y - wy) <= b.h / 2; }) : undefined) node = next;
    // Tapping the place already filling the screen steps back out of it.
    if (node === centre) node = node.parent ?? root;
    showPlace(node);
  };

  const { camera, wake, flyToBox } = useMapCamera(holder, { onTap: tap, onFrame, range, size, setSize });

  /** Set by "All": the whole map stays in place while the reader looks through chapters. */
  const [locked, setLocked] = useState(false);
  /** Frame the smallest place that has most of the chapter's people in it, to start where the story is. */
  const overview = useCallback((instant = false) => {
    if (!frame || !size.w) return;
    const top = openingPlace(root, frame, cast, !!group);
    lookAt(top, instant);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, size, root, kids, flyToBox, group, cast]);
  /** Fill the screen with a place. A room is seen among its neighbours, so then it's what they are all in. */
  function lookAt(node: MapNode, instant = false) {
    const place = node === root || kids(node).length || !node.parent ? node : node.parent;
    setFocusId(place.id);
    flyToBox(place, instant);
  }

  function showPlace(node: MapNode) {
    setSelected(node === root ? null : { type: 'place', id: node.id });
    setLocked(node === root);
    lookAt(node);
  }
  const find = (name: string) => {
    setSelected({ type: 'character', name });
    const now = frame?.where.get(name);
    if (now && !locked) lookAt(now.node);
  };

  /** Whether someone standing at this place can be seen now, at least as a face on a bigger place around it. */
  const isInView = (node: MapNode) => {
    const c = camera.current;
    const { box } = target(pathTo(node).find((n) => !isOpen(n, c)) ?? node);
    const [w, h] = [box.w * c.k, box.h * c.k * c.tall];
    const [x, y] = [(box.x - c.x) * c.k + size.w / 2, (box.y - c.y) * c.k * c.tall + size.h / 2];
    return Math.min(w, h) >= 24 && x > 16 && x < size.w - 16 && y > 16 && y < size.h - 16;
  };

  useLayoutEffect(() => { if (size.w) setAspect(Math.max(0.5, Math.min(2, Math.round((4 * size.w) / size.h) / 4))); }, [size]);

  // As chapters change, the camera only moves when what matters would be off the screen.
  const started = useRef<{ map: typeof map; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    if (!size.w || !frame) return;
    const instant = started.current?.map !== map || started.current.w !== size.w || started.current.h !== size.h;
    started.current = { map, w: size.w, h: size.h };
    if (instant) { faces.current.clear(); live.current.clear(); jump.current = true; }
    if (locked) return instant ? lookAt(root, true) : wake();
    const them = selected?.type === 'character' ? frame.where.get(selected.name) : undefined;
    const place = selected?.type === 'place' ? nodes.get(selected.id) : undefined;
    if (them) return !instant && isInView(them.node) ? wake() : lookAt(them.node, instant);
    if (place && kids(place.parent ?? root).includes(place)) return !instant ? wake() : lookAt(place, instant);
    const here = [...frame.where.values()].filter((w) => (group || w.seen === frame.index) && w.certain);
    const inView = here.filter((w) => isInView(w.node)).length;
    // Most of the chapter is in a place too full to show its rooms from here.
    const top = openingPlace(root, frame, cast, !!group), packed = pathTo(top).some((n) => target(n).shutBelow && !isOpen(n, camera.current));
    if (!instant && !packed && here.length && inView >= here.length * (group ? 1 : 0.7)) wake(); else overview(instant);
  // Selecting someone doesn't move the camera by itself: tapping a face on the map shouldn't.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, size, map, locked]);
  useEffect(() => { wake(); }, [selected, placed, wake]);

  // ── Drawing ────────────────────────────────────────────────────────────────
  const cam = camera.current;
  const sx = (x: number) => (x - cam.x) * cam.k + size.w / 2;
  const ky = cam.k * cam.tall;
  const sy = (y: number) => (y - cam.y) * ky + size.h / 2;

  // Places with someone in them, here or further in. The rest are named more quietly.
  const lived = new Set([...frame?.where ?? []].filter(([name]) => onMap(name) || (selected?.type === 'character' && selected.name === name)).flatMap(([, w]) => pathTo(w.node).map((n) => n.id)));
  const drawn: MapNode[] = [];
  const collect = (n: MapNode) => {
    for (const c of kids(n)) {
      const { box } = at(c), w = (box.w * cam.k) / 2, h = (box.h * ky) / 2, x = sx(box.x), y = sy(box.y);
      // Slivers of empty places are only noise. They are there again when zoomed in.
      if (Math.min(w, h) < (lived.has(c.id) ? 1 : 9) || x + w < 0 || x - w > size.w || y + h < 0 || y - h > size.h) continue;
      drawn.push(c);
      if (isOpen(c, cam)) collect(c);
    }
  };
  if (size.w) collect(root);

  const corner = (n: MapNode) => Math.min(CORNER[n.place.size ?? 'site'], Math.min(at(n).box.w * cam.k, at(n).box.h * ky) * 0.22);

  // The smallest place that takes up most of the view: where the reader is "looking".
  const centre = [...drawn].reverse().find((n) => {
    const b = at(n).box;
    return Math.min((b.w * cam.k) / size.w, (b.h * ky) / size.h) > 0.7 && Math.abs(b.x - cam.x) < b.w / 2 && Math.abs(b.y - cam.y) < b.h / 2;
  }) ?? root;
  const crumbs = pathTo(centre);
  const asking = checks > 0 && !!onCheck;
  const shownCrumbs = crumbs.slice(asking ? -1 : -2);

  const person = selected?.type === 'character' ? cast.find((c) => c.name === selected.name) : undefined;
  const whereabouts = person && frame?.where.get(person.name);
  const place = selected?.type === 'place' ? nodes.get(selected.id) : undefined;
  const peopleIn = (n: MapNode) => cast.filter((c) => { const at = frame?.where.get(c.name)?.node; return at && (at === n || at.id.startsWith(`${n.id}/`)); });

  /** Recent moves of whoever is selected, or of everyone in a small group. */
  const trails = useMemo(() => {
    const people = person ? [person] : group && group.length <= 12 ? group : [];
    return people.map((c) => {
      const stops: MapNode[] = [];
      for (const f of frames.slice(0, frameIndex + 1)) {
        const n = f.where.get(c.name)?.node;
        if (n && stops[stops.length - 1] !== n) stops.push(n);
      }
      return { name: c.name, color: person ? 'var(--rust)' : colors.get(c.name)!, stops: stops.slice(person ? -TRAIL_STOPS : -GROUP_STOPS) };
    });
  }, [person, group, colors, frames, frameIndex]);

  const now = allowed.find((s) => s.index === frame?.index)?.result;
  const summary = now?.summary;
  const personNow = person && now?.characters.find((c) => c.name === person.name || person.aliases?.includes(c.name));
  const latest = personNow?.recentEvents;
  const placeNow = place && now?.locations?.find((l) => l.name === place.name);
  const placeHasDetails = !!place && !!currentResult?.locations?.some((l) => l.name === place.name);
  const company = cast.filter((c) => c !== person && whereabouts && onMap(c.name) && frame.where.get(c.name)?.node === whereabouts.node).map((c) => calledFor(c));
  const spots = arrange(cam);
  const chapterName = (i: number) => normalizeTitle(chapterTitles[i] ?? `Chapter ${i + 1}`);
  const inChapter = (i: number) => `“${shortTitle(chapterTitles[i] ?? `Chapter ${i + 1}`)}”`;

  if (!frame || cast.length === 0) {
    return (
      <>
        <div className="flex flex-1 items-center justify-center p-8 text-center text-ink-soft lg:pl-20"><p>When you have read a chapter, everyone in it appears here.</p></div>
        {bar({ title: chapterName(lastChapter), stop: '' })}
      </>
    );
  }

  const chapterPosition = Math.max(0, ends.findIndex((i) => i >= frameIndex));
  // People in this chapter first, then whoever was around most recently.
  const railOrder = cast.filter((c) => frame.status.has(c.name))
    .sort((a, b) => (frame.where.get(b.name)?.seen ?? -1) - (frame.where.get(a.name)?.seen ?? -1));

  return (
    <FaceColors.Provider value={colors}>
    <div className="flex min-h-0 flex-1 flex-col lg:pl-16">
      {/* Above the map, never over it: whatever is behind a button can't be read. */}
      <div className="flex h-12 flex-shrink-0 items-center border-b border-border bg-paper-raised px-1 text-[13px]">
        <nav aria-label="Where you are looking" className="flex min-w-0 flex-1 items-center">
          <button onClick={() => (locked ? (setLocked(false), overview()) : showPlace(root))} aria-pressed={locked} aria-label={locked ? 'The whole map is locked in place. Tap to follow the story again' : 'Show the whole map and keep it in place'} className={`flex h-11 min-w-11 flex-shrink-0 items-center justify-center gap-1.5 px-2.5 ${locked ? 'font-medium text-rust' : 'text-ink-soft'}`}>
            {locked && <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2" /></svg>}
            All
          </button>
          {shownCrumbs.map((n, i) => (
            <span key={n.id} className={`flex min-w-0 items-center ${n === centre ? '' : 'flex-shrink-[3]'}`}>
              <span aria-hidden className="flex-shrink-0 text-ink-dim">{i === 0 && crumbs.length > shownCrumbs.length ? '… ›' : '›'}</span>
              <button onClick={() => showPlace(n)} className={`h-11 min-w-11 truncate px-2 ${n === centre ? 'font-medium text-ink' : 'text-ink-soft'}`}>{n.label}</button>
            </span>
          ))}
        </nav>
        {asking && (
          <button onClick={onCheck} className="flex h-11 flex-shrink-0 items-center gap-1.5 px-2.5 font-medium text-ink">
            <span aria-hidden className="h-2 w-2 rounded-full bg-amber" />
            {`${checks} to check`}
          </button>
        )}
        {onRecap && <button onClick={() => onRecap(frame.index)} className="h-11 flex-shrink-0 px-2.5 font-medium text-ink">Recap</button>}
        {onSearch && (
          <button onClick={onSearch} aria-label="Search" className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-ink-soft">
            <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="9" cy="9" r="5.5" /><path d="m13.5 13.5 3.5 3.5" /></svg>
          </button>
        )}
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div ref={setHolder} className="absolute inset-0 cursor-grab touch-none overflow-hidden bg-paper active:cursor-grabbing" role="application" aria-label="Map of places and people. Use the list of people below to find someone.">
          <svg width={size.w} height={size.h} className="absolute inset-0" aria-hidden>
            {drawn.map((n) => {
              const chosen = place === n || whereabouts?.node === n, b = at(n).box;
              return (
                <rect
                  key={n.id} x={sx(b.x - b.w / 2)} y={sy(b.y - b.h / 2)} width={b.w * cam.k} height={b.h * ky}
                  rx={corner(n)}
                  fill={surface(pathTo(n).length - crumbs.length)}
                  style={{ transition: 'fill .4s' }}
                  stroke={chosen ? 'var(--rust)' : 'var(--map-line)'}
                  strokeWidth={chosen ? 2.5 : 1}
                  strokeDasharray={n.place.moves ? '6 4' : undefined}
                  opacity={frame.visible.has(n.id) ? 1 : 0.45}
                />
              );
            })}
            {trails.flatMap(({ name, color, stops }, t) => stops.slice(1).map((to, i) => {
              const from = stops[i];
              // The newest line ends at the person, who may be standing with others in a closed-up place.
              const face = i === stops.length - 2 ? faces.current.get(name) : undefined;
              const [x0, y0] = [sx(at(from).seats.x), sy(at(from).seats.y)];
              const [x1, y1] = face ? [sx(face.ax) + face.ox, sy(face.ay) + face.oy] : [sx(at(to).seats.x), sy(at(to).seats.y)];
              const bend = 0.14 + (t % 5) * 0.05; // so people travelling together don't hide each other's line
              return (
                <g key={`${name}/${i}`} opacity={0.3 + (0.6 * (i + 1)) / stops.length}>
                  <path d={`M${x0} ${y0} Q${(x0 + x1) / 2 + (y1 - y0) * bend} ${(y0 + y1) / 2 - (x1 - x0) * bend} ${x1} ${y1}`} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" />
                  <circle cx={x0} cy={y0} r={4} fill={color} />
                </g>
              );
            }))}
          </svg>

          {drawn.map((n) => {
            const { box } = at(n), w = box.w * cam.k, h = box.h * ky, open = isOpen(n, cam), isLived = lived.has(n.id);
            // Centred on the part of the box that is on screen.
            const left = Math.max(sx(box.x) - w / 2, 0), right = Math.min(sx(box.x) + w / 2, size.w), top = sy(box.y) - h / 2;
            if (right - left < 20 || top < -10 || top > size.h) return null;
            const label = labelFor(n, right - left, h, open, isLived);
            // An empty place only gets a name if all of it fits. Tapping the place says it too.
            if (!label) return null;
            return (
              <div
                key={n.id} data-place={n.name} data-lived={isLived || undefined}
                className={`pointer-events-none absolute left-0 top-0 leading-[1.15] ${isLived ? 'font-medium text-ink' : 'text-ink-soft'}`}
                style={{ width: right - left, padding: `4px ${LABEL_PAD - 1}px 2px ${LABEL_PAD}px`, fontSize: label.size, transform: `translate(${left}px, ${top}px)`, opacity: frame.visible.has(n.id) ? 1 : 0.5 }}
              >
                {label.lines.map((l, i) => <span key={i} className="block truncate">{l}</span>)}
              </div>
            );
          })}

          {[...cast].reverse().map((c) => {
            const s = faces.current.get(c.name);
            if (!s || s.alpha < 0.03) return null;
            const x = sx(s.ax) + s.ox, y = sy(s.ay) + s.oy;
            if (x < -40 || y < -40 || x > size.w + 40 || y > size.h + 40) return null;
            const at = frame.where.get(c.name);
            return (
              <div key={c.name} className="pointer-events-none absolute left-0 top-0" style={{ transform: `translate(${x}px, ${y}px) translate(-50%, -50%)`, opacity: s.alpha, zIndex: person === c ? 2 : 1 }}>
                <Face name={c.name} size={s.size} dead={frame.status.get(c.name) === 'dead'} faint={!at?.certain} away={at?.seen !== frame.index} selected={person === c} extra={spots.get(c.name)?.extra} />
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex-shrink-0 border-t border-border bg-paper-raised">
        {/* Always the same height, so the map doesn't jump when someone is selected. */}
        <div className="flex h-[88px] items-center gap-3 px-4" aria-live="polite">
          {person ? (
            <button onClick={() => setDetails({ type: 'character', name: person.name })} className="min-h-11 w-full min-w-0 text-left">
              <span className="flex items-center text-[15px] text-ink">
                <span className="truncate">
                  <span className="font-semibold">{person.name}</span>
                  <span className="text-ink-soft">{whereabouts ? (personNow?.status === 'dead' ? ' died in ' : whereabouts.certain && whereabouts.seen === frame.index ? ' is in ' : ' was last in ') : ''}</span>
                  {whereabouts ? <span className="font-semibold">{whereabouts.node.name}</span> : <span className="text-ink-soft"> · whereabouts unknown</span>}
                </span>
                <More />
              </span>
              <span className="block truncate text-xs text-ink-soft">{whereabouts && [
                whereabouts.seen === frame.index ? `since ${inChapter(whereabouts.since)}` : `last seen in ${inChapter(whereabouts.seen)}`,
                company.length ? `with ${company.join(', ')}` : '',
              ].filter(Boolean).join(' · ')}</span>
              {latest && <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink">{latest}</span>}
            </button>
          ) : place ? (
            <button onClick={() => setDetails({ type: 'location', name: place.name })} disabled={!placeHasDetails} className="min-h-11 w-full min-w-0 text-left">
              <span className="flex items-center text-[15px] font-semibold text-ink">
                <span className="truncate">{place.name}</span>
                {placeHasDetails && <More />}
              </span>
              <span className="block truncate text-xs text-ink-soft">{[
                place.place.kind, place.parent?.parent ? `in ${place.parent.name}` : '',
                peopleIn(place).map((c) => calledFor(c)).join(', ') || (frame.visible.has(place.id) ? 'nobody here now' : 'the story gets here later'),
              ].filter(Boolean).join(' · ')}</span>
              {placeNow?.description && <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink">{placeNow.description}</span>}
            </button>
          ) : onShare && invited && atEnd ? (
            <>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold text-ink">You finished it!</p>
                <p className="text-xs leading-snug text-ink-soft">{invited === 'better' ? 'Your map comes from a better model than the library’s. Share it with other readers?' : 'Share the map with other readers? It holds none of the book’s text.'}</p>
              </div>
              <span className="flex flex-shrink-0 gap-1.5">
                <button onClick={answer} className="rounded-full px-2.5 text-[13px] text-ink-soft">Not now</button>
                <button onClick={() => { answer(); onShare(); }} className="rounded-full bg-rust px-4 text-[13px] font-semibold text-white">Share</button>
              </span>
            </>
          ) : (
            <button onClick={() => onRecap?.(frame.index)} disabled={!onRecap || !summary} className="w-full text-left">
              <span className="line-clamp-3 text-[13px] leading-snug text-ink">{summary || 'Tap someone to find and follow them.'}</span>
            </button>
          )}
        </div>

        <ul className="flex gap-1 overflow-x-auto px-2 pb-1.5" style={{ scrollbarWidth: 'none' }}>
          {onFollow && everyone.length > 2 && (
            <li className="flex-shrink-0">
              <button onClick={() => setChoosing(true)} className={`flex w-[78px] flex-col items-center rounded-xl px-1 pb-1 pt-2 ${group ? 'bg-rust/10' : ''}`}>
                <span className={`flex h-10 w-10 items-center justify-center rounded-full border ${group ? 'border-rust text-rust' : 'border-border text-ink-soft'}`}>
                  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round"><circle cx="9" cy="8" r="3.25" /><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5M16 5.2a3.25 3.25 0 0 1 0 5.6M18 14.2c1.9.8 3 2.5 3 4.8" /></svg>
                </span>
                <span className="mt-1.5 text-xs font-medium leading-tight text-ink">{group ? `${group.length} followed` : 'Everyone'}</span>
                <span className="text-[11px] leading-tight text-ink-soft">{group ? 'Change' : 'Choose'}</span>
              </button>
            </li>
          )}
          {railOrder.map((c) => {
            const at = frame.where.get(c.name);
            return (
              <li key={c.name} className="flex-shrink-0">
                <button onClick={() => find(c.name)} aria-pressed={person === c} aria-label={`${c.name}, ${at ? at.node.name : 'whereabouts unknown'}`} className={`flex w-[78px] flex-col items-center rounded-xl px-1 pb-1 pt-2 ${person === c ? 'bg-rust/10' : ''}`}>
                  <Face name={c.name} size={40} dead={frame.status.get(c.name) === 'dead'} faint={!at?.certain} away={at?.seen !== frame.index} />
                  <span className="mt-1.5 w-full truncate text-center text-xs font-medium leading-tight text-ink">{calledFor(c)}</span>
                  <span className="w-full truncate text-center text-[11px] leading-tight text-ink-soft">{at ? at.node.label : 'Unknown'}</span>
                </button>
              </li>
            );
          })}
        </ul>

        {ends.length > 1 && <input
          type="range" min={0} max={ends.length - 1} value={chapterPosition}
          onChange={(e) => goTo(ends[Number(e.target.value)])} aria-label="Chapter" aria-valuetext={chapterName(frame.index)}
          className="chapter-slider mx-4 block h-8 w-[calc(100%-2rem)]"
          style={{ '--done': `${(chapterPosition / (ends.length - 1)) * 100}%` } as CSSProperties}
        />}
      </div>
      {bar({
        title: chapterName(frame.index),
        stop: frame.steps > 1 ? `Stop ${frame.step + 1} of ${frame.steps}` : '',
        onBack: frameIndex > 0 ? () => goTo(frameIndex - 1) : undefined,
        backLabel: frame.step > 0 ? 'Previous stop' : 'Previous chapter',
        onForward: atEnd ? undefined : () => goTo(frameIndex + 1),
        forwardLabel: frame.step < frame.steps - 1 ? 'Next stop' : 'Next chapter',
      })}

      {choosing && onFollow && (
        <GroupPicker
          cast={everyone} arcs={currentResult?.arcs ?? []} chosen={group?.map((c) => c.name) ?? []}
          onClose={() => setChoosing(false)}
          onDone={(names) => { onFollow(names); setChoosing(false); setSelected(null); }}
        />
      )}
      {details?.type === 'character' && (() => {
        const c = characters.find((x) => x.name === details.name) ?? cast.find((x) => x.name === details.name);
        return c && <CharacterModal character={c} snapshots={allowed} chapterTitles={chapterTitles} currentResult={currentResult} onResultEdit={onResultEdit} currentChapterIndex={lastChapter} onClose={() => setDetails(null)} onEntityClick={(type, name) => setDetails({ type, name })} />;
      })()}
      {details?.type === 'location' && (
        <LocationModal locationName={details.name} snapshots={allowed} chapterTitles={chapterTitles} currentResult={currentResult} onResultEdit={onResultEdit} currentChapterIndex={lastChapter} onClose={() => setDetails(null)} onEntityClick={(type, name) => setDetails({ type, name })} />
      )}
      {details?.type === 'arc' && (
        <NarrativeArcModal arcName={details.name} snapshots={allowed} chapterTitles={chapterTitles} currentResult={currentResult} onResultEdit={onResultEdit} currentChapterIndex={lastChapter} onClose={() => setDetails(null)} onEntityClick={(type, name) => setDetails({ type, name })} />
      )}
    </div>
    </FaceColors.Provider>
  );
}
