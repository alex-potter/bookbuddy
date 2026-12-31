'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { AnalysisResult, Character, PlaceSize, Snapshot } from '@/types';
import { normalizeTitle, shortTitle } from '@/lib/normalize-title';
import { setParentLocation, type SnapshotTransform } from '@/lib/propagate-edit';
import { placesAround } from '@/lib/place-tree';
import EntityPicker from '@/components/EntityPicker';
import GroupPicker from './GroupPicker';
import { buildCharacterMap, castOf, openingPlace, pathTo, PORTRAIT, type Box, type MapFrame, type MapNode } from '@/lib/place-layout';
import CharacterModal from '@/components/CharacterModal';
import LocationModal from '@/components/LocationModal';
import NarrativeArcModal from '@/components/NarrativeArcModal';
import Face, { FaceColors, faceColors } from '@/components/ui/Face';
import { useShareInvite } from './useShareInvite';
import { TOP_BAR, useMapCamera, type Camera } from './useMapCamera';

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
  /** What the reader can add after the last chapter shown. `count` chapters need analyzing; 0 = none do. */
  next?: { title: string; count: number; needsText?: boolean } | null;
  onNext?: () => void;
  /** Set when the whole book is read, so it can go in the shared library. */
  onShare?: () => void;
  /** How many things the reader could check, and what opens them. */
  checks?: number;
  onCheck?: () => void;
  bookTitle?: string;
  busy?: boolean;
  /** Names of the people to limit the map to. Empty = everyone. */
  followed?: string[];
  onFollow?: (names: string[]) => void;
}

type Selection = { type: 'character'; name: string } | { type: 'place'; id: string } | null;
type Details = { type: 'character' | 'location' | 'arc'; name: string } | null;

/** A place smaller than this on screen shows as one box with everyone in it. */
const OPEN_W = 120;
const OPEN_H = 150;
const FACE = 36;
const NOWHERE = 'Not inside anything';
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

/** Space the name takes at the top of a box, in pixels. 0 = too small for a name. */
function titleRoom(name: string, w: number, h: number): number {
  if (w < 46 || h < 30) return 0;
  return name.length * 6.4 > w - 14 && h > 74 ? 34 : 20;
}

interface Spot { ax: number; ay: number; ox: number; oy: number; size: number; alpha: number }

export default function CharacterMap({
  characters, snapshots, lastChapter, chapterIndex, chapterTitles, onChapterChange, currentResult, onResultEdit, onSearch, onRecap, next, onNext, onShare, checks = 0, onCheck, bookTitle, busy, followed, onFollow,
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
  const colors = useMemo(() => faceColors(everyone), [everyone]);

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
  const [moving, setMoving] = useState<MapNode | null>(null);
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
  const isOpen = useCallback((n: MapNode, cam: Camera): boolean =>
    n === root || (n.w * cam.k > OPEN_W && n.h * cam.k * cam.tall > OPEN_H && kids(n).length > 0 && isOpen(n.parent!, cam)), [root, kids]);

  // Chapters are counted by those analyzed, since a book can have title pages between them.
  const onMap = useCallback((name: string) => {
    const at = frame?.where.get(name);
    if (!at || !frame || group) return true;
    const since = ends.filter((i) => frames[i].index > at.seen && frames[i].index <= frame.index).length;
    return since <= FORGET[cast.find((c) => c.name === name)?.importance ?? 'minor'];
  }, [frame, frames, ends, group, cast]);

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
      const area: Box = open ? node.seats : node;
      const w = area.w * k, title = open ? 0 : titleRoom(node.label, w, area.h * ky), h = area.h * ky - title;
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
  }, [frame, cast, selected, isOpen, onMap]);

  // ── Movement ───────────────────────────────────────────────────────────────
  const faces = useRef(new Map<string, Spot>());
  const onFrame = useCallback((dt: number, cam: Camera) => {
    const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const targets = arrange(cam);
    const pull = still ? 1 : 1 - Math.exp(-dt / 130);
    let moving = false;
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
  }, [arrange]);

  const holder = useRef<HTMLDivElement>(null);
  const range = useMemo(() => ({ min: 0.15, max: 40 }), []);

  const tap = (px: number, py: number) => {
    const { x, y, k, tall } = camera.current;
    const hit = [...faces.current].filter(([, s]) => s.alpha > 0.5)
      .map(([name, s]) => ({ name, d: Math.hypot((s.ax - x) * k + size.w / 2 + s.ox - px, (s.ay - y) * k * tall + size.h / 2 + s.oy - py) }))
      .sort((a, b) => a.d - b.d)[0];
    if (hit && hit.d < 24) return setSelected({ type: 'character', name: hit.name });

    const wx = x + (px - size.w / 2) / k, wy = y + (py - size.h / 2) / (k * tall);
    let node = root;
    for (let next: MapNode | undefined = root; next; next = isOpen(node, camera.current) ? kids(node).find((c) => Math.abs(c.x - wx) <= c.w / 2 && Math.abs(c.y - wy) <= c.h / 2) : undefined) node = next;
    // Tapping the place already filling the screen steps back out of it.
    if (node === centre) node = node.parent ?? root;
    showPlace(node);
  };

  const { camera, size, wake, flyToBox } = useMapCamera(holder, { onTap: tap, onFrame, range });

  /** Set by "All": the whole map stays in place while the reader looks through chapters. */
  const [locked, setLocked] = useState(false);
  /** Frame the smallest place that has most of the chapter's people in it, to start where the story is. */
  const overview = useCallback((instant = false) => {
    if (!frame || !size.w) return;
    const top = openingPlace(root, frame, cast, !!group);
    return frameTop(top, instant);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, size, root, kids, flyToBox, group, cast]);
  function frameTop(place: MapNode, instant = false) {
    let top = place;
    if (top !== root && !kids(top).length && top.parent) top = top.parent;
    if (top !== root) return flyToBox(top, { instant });
    const shown = kids(root);
    if (!shown.length) return;
    const [x0, x1] = [Math.min(...shown.map((c) => c.x - c.w / 2)), Math.max(...shown.map((c) => c.x + c.w / 2))];
    const [y0, y1] = [Math.min(...shown.map((c) => c.y - c.h / 2)), Math.max(...shown.map((c) => c.y + c.h / 2))];
    flyToBox({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0, h: y1 - y0 }, { instant });
  }

  /** A place with others inside fills the screen; a single room leaves its surroundings in view. */
  const lookAt = useCallback((node: MapNode, instant = false) => {
    if (node === root) overview(instant);
    else if (kids(node).length) flyToBox(node, { instant });
    else flyToBox(node, { fill: 0.6, instant, shape: node.parent && node.parent !== root ? node.parent : node });
  }, [root, kids, overview, flyToBox]);

  function showPlace(node: MapNode) {
    setSelected(node === root ? null : { type: 'place', id: node.id });
    setLocked(node === root);
    if (node === root) frameTop(root); else lookAt(node);
  }
  const find = (name: string) => {
    setSelected({ type: 'character', name });
    const at = frame?.where.get(name);
    if (at && !locked) lookAt(at.node);
  };

  /** Whether someone standing at this place can be seen now, at least as a face on a bigger place around it. */
  const isInView = (node: MapNode) => {
    const c = camera.current;
    const box = pathTo(node).find((n) => !isOpen(n, c)) ?? node;
    const [w, h] = [box.w * c.k, box.h * c.k * c.tall];
    const [x, y] = [(box.x - c.x) * c.k + size.w / 2, (box.y - c.y) * c.k * c.tall + size.h / 2];
    return Math.min(w, h) >= 24 && x > 16 && x < size.w - 16 && y > TOP_BAR && y < size.h - 16;
  };

  useLayoutEffect(() => { if (size.w) setAspect(size.w > size.h ? 1.5 : PORTRAIT); }, [size]);

  // As chapters change, the camera only moves when what matters would be off the screen.
  const started = useRef<{ map: typeof map; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    if (!size.w || !frame) return;
    const instant = started.current?.map !== map || started.current.w !== size.w || started.current.h !== size.h;
    started.current = { map, w: size.w, h: size.h };
    if (instant) faces.current.clear();
    if (locked) return instant ? frameTop(root, true) : wake();
    const at = selected?.type === 'character' ? frame.where.get(selected.name) : undefined;
    const place = selected?.type === 'place' ? nodes.get(selected.id) : undefined;
    if (at) return !instant && isInView(at.node) ? wake() : lookAt(at.node, instant);
    if (place && kids(place.parent ?? root).includes(place)) return !instant ? wake() : lookAt(place, instant);
    const here = [...frame.where.values()].filter((w) => (group || w.seen === frame.index) && w.certain);
    const inView = here.filter((w) => isInView(w.node)).length;
    if (!instant && here.length && inView >= here.length * (group ? 1 : 0.7)) wake(); else overview(instant);
  // Selecting someone doesn't move the camera by itself: tapping a face on the map shouldn't.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, size, map, locked]);
  useEffect(() => { wake(); }, [selected, wake]);

  // ── Drawing ────────────────────────────────────────────────────────────────
  const cam = camera.current;
  const sx = (x: number) => (x - cam.x) * cam.k + size.w / 2;
  const ky = cam.k * cam.tall;
  const sy = (y: number) => (y - cam.y) * ky + size.h / 2;

  const drawn: MapNode[] = [];
  const collect = (n: MapNode) => {
    for (const c of kids(n)) {
      const w = (c.w * cam.k) / 2, h = (c.h * ky) / 2, x = sx(c.x), y = sy(c.y);
      if (Math.min(w, h) < 2 || x + w < 0 || x - w > size.w || y + h < 0 || y - h > size.h) continue;
      drawn.push(c);
      if (isOpen(c, cam)) collect(c);
    }
  };
  if (size.w) collect(root);

  const corner = (n: MapNode) => Math.min(CORNER[n.place.size ?? 'site'], Math.min(n.w * cam.k, n.h * ky) * 0.22);
  // Places with someone in them, here or further in. The rest are named more quietly.
  const lived = new Set([...frame?.where.values() ?? []].flatMap((w) => pathTo(w.node).map((n) => n.id)));

  // The smallest place that takes up most of the view: where the reader is "looking".
  const centre = [...drawn].reverse().find((n) =>
    Math.min((n.w * cam.k) / size.w, (n.h * ky) / size.h) > 0.7 && Math.abs(n.x - cam.x) < n.w / 2 && Math.abs(n.y - cam.y) < n.h / 2) ?? root;
  const crumbs = pathTo(centre);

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

  const firstName = (name: string) => name.replace(/^the /i, '').split(/\s+/).slice(0, /^(dr|mr|mrs|miss|captain|inspector|sister|old|lord|lady|king|queen)\.?\s/i.test(name) ? 2 : 1).join(' ');
  const now = allowed.find((s) => s.index === frame?.index)?.result;
  const summary = now?.summary;
  const personNow = person && now?.characters.find((c) => c.name === person.name || person.aliases?.includes(c.name));
  const latest = personNow?.recentEvents;
  const company = cast.filter((c) => c !== person && whereabouts && onMap(c.name) && frame.where.get(c.name)?.node === whereabouts.node).map((c) => firstName(c.name));
  const spots = arrange(cam);
  const chapterName = (i: number) => normalizeTitle(chapterTitles[i] ?? `Chapter ${i + 1}`);
  const inChapter = (i: number) => `“${shortTitle(chapterTitles[i] ?? `Chapter ${i + 1}`)}”`;

  if (!frame || cast.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center text-ink-soft lg:pl-20">
        <p>Read a chapter to see where everyone is.</p>
        {next && onNext && <button onClick={onNext} disabled={busy} className="rounded-full bg-rust px-5 text-sm font-semibold text-white disabled:opacity-50">{next.needsText ? 'Add the book’s file to keep going' : `I’ve read “${shortTitle(next.title)}”`}</button>}
      </div>
    );
  }

  const chapterPosition = Math.max(0, ends.findIndex((i) => i >= frameIndex));
  // People in this chapter first, then whoever was around most recently.
  const railOrder = cast.filter((c) => frame.status.has(c.name))
    .sort((a, b) => (frame.where.get(b.name)?.seen ?? -1) - (frame.where.get(a.name)?.seen ?? -1));

  return (
    <FaceColors.Provider value={colors}>
    <div className="flex min-h-0 flex-1 flex-col lg:pl-16">
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div ref={holder} className="absolute inset-0 cursor-grab touch-none overflow-hidden bg-paper active:cursor-grabbing" role="application" aria-label="Map of places and people. Use the list of people below to find someone.">
          <svg width={size.w} height={size.h} className="absolute inset-0" aria-hidden>
            {drawn.map((n) => {
              const chosen = place === n || whereabouts?.node === n;
              return (
                <rect
                  key={n.id} x={sx(n.x - n.w / 2)} y={sy(n.y - n.h / 2)} width={n.w * cam.k} height={n.h * ky}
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
              const [x0, y0] = [sx(from.seats.x), sy(from.seats.y)];
              const [x1, y1] = face ? [sx(face.ax) + face.ox, sy(face.ay) + face.oy] : [sx(to.seats.x), sy(to.seats.y)];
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
            const w = n.w * cam.k, h = n.h * ky;
            const room = titleRoom(n.label, w, h);
            if (!room) return null;
            const open = isOpen(n, cam);
            // Centred on the part of the box that is on screen.
            const left = Math.max(sx(n.x) - w / 2, 0), right = Math.min(sx(n.x) + w / 2, size.w);
            const top = sy(n.y) - h / 2;
            if (right - left < 40 || top < (open ? TOP_BAR - 14 : -10) || top > size.h) return null;
            return (
              <div
                key={n.id}
                className={`pointer-events-none absolute left-0 top-0 leading-[1.15] ${open || room < 34 ? 'truncate' : 'line-clamp-2'} ${lived.has(n.id) ? 'font-medium text-ink' : 'text-ink-soft'}`}
                style={{ width: right - left, padding: `4px 8px 3px ${Math.max(8, corner(n) * 0.6)}px`, fontSize: 13, transform: `translate(${left}px, ${top}px)`, opacity: frame.visible.has(n.id) ? 1 : 0.5 }}
              >
                {n.label}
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

        {checks > 0 && onCheck && (
          <button data-map-control onClick={onCheck} className="absolute right-2 top-[3.75rem] z-10 flex h-11 items-center gap-2 rounded-full border border-amber bg-paper-raised px-4 text-[13px] font-medium text-ink shadow-sm">
            <span aria-hidden className="h-2 w-2 rounded-full bg-amber" />
            {checks === 1 ? '1 to check' : `${checks} to check`}
          </button>
        )}

        <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex items-start justify-between gap-2">
          <nav data-map-control aria-label="Where you are looking" className="pointer-events-auto flex min-w-0 items-center overflow-x-auto rounded-full border border-border bg-paper-raised px-1 text-xs shadow-sm">
            <button onClick={() => (locked ? (setLocked(false), overview()) : showPlace(root))} aria-pressed={locked} aria-label={locked ? 'The whole map is locked in place. Tap to follow the story again' : 'Show the whole map and keep it in place'} className={`flex min-w-11 flex-shrink-0 items-center justify-center gap-1.5 px-2.5 ${locked ? 'font-medium text-rust' : 'text-ink-soft'}`}>
              {locked && <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2" /></svg>}
              All
            </button>
            {crumbs.slice(-2).map((n, i) => (
              <span key={n.id} className="flex min-w-0 items-center">
                <span className="text-ink-dim">{i === 0 && crumbs.length > 2 ? '… ›' : '›'}</span>
                <button onClick={() => showPlace(n)} className={`max-w-[7.5rem] truncate px-2 ${n === centre ? 'font-medium text-ink' : 'text-ink-soft'}`}>{n.label}</button>
              </span>
            ))}
          </nav>
          <span className="flex flex-shrink-0 gap-2">
          {onRecap && (
            <button data-map-control onClick={() => onRecap(frame.index)} className="pointer-events-auto h-11 rounded-full border border-border bg-paper-raised px-4 text-[13px] font-medium text-ink shadow-sm">Recap</button>
          )}
          {onSearch && (
            <button data-map-control onClick={onSearch} aria-label="Search" className="flex h-11 w-11 items-center justify-center pointer-events-auto flex-shrink-0 rounded-full border border-border bg-paper-raised text-ink-soft shadow-sm">
              <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="9" cy="9" r="5.5" /><path d="m13.5 13.5 3.5 3.5" /></svg>
            </button>
          )}
          </span>
        </div>
      </div>

      <div className="flex-shrink-0 border-t border-border bg-paper-raised">
        {/* Always the same height, so the map doesn't jump when someone is selected. */}
        <div className="flex h-[88px] items-center gap-3 px-4" aria-live="polite">
          {person ? (
            <>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] text-ink">
                  <span className="font-semibold">{person.name}</span>
                  <span className="text-ink-soft">{whereabouts ? (personNow?.status === 'dead' ? ' died in ' : whereabouts.certain && whereabouts.seen === frame.index ? ' is in ' : ' was last in ') : ''}</span>
                  {whereabouts ? <span className="font-semibold">{whereabouts.node.name}</span> : <span className="text-ink-soft"> · whereabouts unknown</span>}
                </p>
                <p className="truncate text-xs text-ink-soft">{whereabouts && [
                  whereabouts.seen === frame.index ? `since ${inChapter(whereabouts.since)}` : `last seen in ${inChapter(whereabouts.seen)}`,
                  company.length ? `with ${company.join(', ')}` : '',
                ].filter(Boolean).join(' · ')}</p>
                {latest && <p className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-ink">{latest}</p>}
              </div>
              <button onClick={() => setDetails({ type: 'character', name: person.name })} className="min-h-10 flex-shrink-0 rounded-full border border-border px-3.5 text-xs text-ink-soft">Details</button>
            </>
          ) : place ? (
            <>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold text-ink">{place.name}</p>
                <p className="truncate text-xs text-ink-soft">{[place.place.kind, place.parent?.parent ? `in ${place.parent.name}` : ''].filter(Boolean).join(' · ')}</p>
                <p className="truncate text-xs text-ink-soft">{peopleIn(place).map((c) => firstName(c.name)).join(', ') || (frame.visible.has(place.id) ? 'Nobody here now' : 'The story gets here later')}</p>
              </div>
              {currentResult?.locations?.some((l) => l.name === place.name) && (
                <span className="flex flex-shrink-0 gap-1.5">
                  {onResultEdit && <button onClick={() => setMoving(place)} className="rounded-full border border-border px-3.5 text-xs text-ink-soft">Move</button>}
                  <button onClick={() => setDetails({ type: 'location', name: place.name })} className="rounded-full border border-border px-3.5 text-xs text-ink-soft">Details</button>
                </span>
              )}
            </>
          ) : next && onNext && atEnd ? (
            <>
              <div className="min-w-0 flex-1">
                <p className="text-xs text-ink-soft">{next.needsText ? 'To keep going, add the book’s file. Next:' : next.count > 1 ? `${next.count} chapters to catch up, to` : 'Finished the next chapter?'}</p>
                <p className="truncate text-[15px] font-semibold text-ink">{normalizeTitle(next.title)}</p>
              </div>
              <button onClick={onNext} disabled={busy} className="flex-shrink-0 rounded-full bg-rust px-4 text-[13px] font-semibold text-white disabled:opacity-50">
                {busy ? 'Reading…' : next.needsText ? 'Add file' : next.count ? 'I’ve read it' : 'Show it'}
              </button>
            </>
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
                  <span className="mt-1.5 w-full truncate text-center text-xs font-medium leading-tight text-ink">{firstName(c.name)}</span>
                  <span className="w-full truncate text-center text-[11px] leading-tight text-ink-soft">{at ? at.node.name : 'Unknown'}</span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="flex items-center gap-1 border-t border-border px-1">
          <button onClick={() => goTo(frameIndex - 1)} disabled={frameIndex === 0} aria-label={frame.step > 0 ? 'Previous stop' : 'Previous chapter'} className="h-11 w-11 flex-shrink-0 text-xl text-ink-soft disabled:opacity-30">‹</button>
          <div className="min-w-0 flex-1 py-1">
            <p className="flex justify-center gap-1.5 text-xs font-medium text-ink">
              <span className="truncate">{chapterName(frame.index)}</span>
              {frame.steps > 1 && <span className="flex-shrink-0 font-normal text-ink-soft" aria-live="polite">stop {frame.step + 1} of {frame.steps}</span>}
            </p>
            <input
              type="range" min={0} max={Math.max(0, ends.length - 1)} value={chapterPosition} disabled={ends.length < 2}
              onChange={(e) => goTo(ends[Number(e.target.value)])} aria-label="Chapter" aria-valuetext={chapterName(frame.index)}
              className="chapter-slider block h-9 w-full"
              style={{ '--done': `${ends.length > 1 ? (chapterPosition / (ends.length - 1)) * 100 : 100}%` } as CSSProperties}
            />
          </div>
          {atEnd && next && onNext && selected ? (
            <button onClick={() => setSelected(null)} aria-label="Add the next chapter" className="h-11 w-11 flex-shrink-0 text-xl font-semibold text-rust">+</button>
          ) : (
            <button onClick={() => goTo(frameIndex + 1)} disabled={atEnd} aria-label={frame.step < frame.steps - 1 ? 'Next stop' : 'Next chapter'} className="h-11 w-11 flex-shrink-0 text-xl text-ink-soft disabled:opacity-30">›</button>
          )}
        </div>
      </div>

      {choosing && onFollow && (
        <GroupPicker
          cast={everyone} arcs={currentResult?.arcs ?? []} chosen={group?.map((c) => c.name) ?? []}
          onClose={() => setChoosing(false)}
          onDone={(names) => { onFollow(names); setChoosing(false); setSelected(null); }}
        />
      )}
      {moving && currentResult && onResultEdit && (
        <EntityPicker
          label={`Where is ${moving.name}?`}
          items={[
            { name: NOWHERE, description: 'It stands on its own, or the book hasn’t said' },
            ...(currentResult.locations ?? [])
              .filter((l) => l.name !== moving.name && !placesAround(l, currentResult.locations ?? []).some((p) => p.name === moving.name))
              .map((l) => ({ name: l.name, aliases: l.aliases, description: l.parentLocation ? `in ${l.parentLocation}` : l.kind })),
          ]}
          onSelect={(name) => {
            const move = setParentLocation(moving.name, name === NOWHERE ? undefined : name);
            onResultEdit(move(currentResult), move);
            setMoving(null);
            setSelected(null);
          }}
          onClose={() => setMoving(null)}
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
