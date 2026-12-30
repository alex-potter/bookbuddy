'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { AnalysisResult, Character, ParentArc, PlaceSize, Snapshot } from '@/types';
import type { SnapshotTransform } from '@/lib/propagate-edit';
import { buildCharacterMap, isPlaced, pathTo, type Circle, type MapFrame, type MapNode } from '@/lib/place-layout';
import CharacterModal from '@/components/CharacterModal';
import LocationModal from '@/components/LocationModal';
import NarrativeArcModal from '@/components/NarrativeArcModal';
import SubwayMap from '@/components/SubwayMap';
import { useMapCamera, type Camera } from './useMapCamera';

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
  parentArcs?: ParentArc[];
  locationAliasMap?: Map<string, string>;
}

type Selection = { type: 'character'; name: string } | { type: 'place'; id: string } | null;
type Details = { type: 'character' | 'location' | 'arc'; name: string } | null;

/** Below this radius in pixels, a place shows as one circle and its people gather in the middle. */
const OPEN_AT = 72;
const FACE = 36;
/** How far people shift up to leave space for the name under them. */
const LABEL_ROOM = 11;
/** Older moves are left out of the trail, which would otherwise become a tangle. */
const TRAIL_STOPS = 7;

const TINT: Record<PlaceSize, [color: string, percent: number]> = {
  cosmos: ['--ink', 5],
  world: ['--teal', 13],
  region: ['--teal', 20],
  settlement: ['--amber', 16],
  district: ['--amber', 24],
  site: ['--rust', 13],
  room: ['--rust', 22],
};

const initials = (name: string) => name.replace(/^(the|dr\.?|mr\.?|mrs\.?|miss)\s+/i, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('');
const faceColor = (i: number) => `hsl(${(i * 137.5 + 14) % 360} 42% ${i % 2 ? 38 : 46}%)`;

/** Offsets for people standing together, middle first. */
const HUDDLE = (() => {
  const spots: Array<{ x: number; y: number; d: number }> = [];
  for (let q = -5; q <= 5; q++) for (let r = -5; r <= 5; r++) {
    const x = q + r / 2, y = (r * Math.sqrt(3)) / 2;
    spots.push({ x, y, d: Math.hypot(x, y) });
  }
  return spots.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
})();

/** The spots to use for `n` people in a circle of radius `r` pixels: centred for small groups. */
function huddle(n: number, r: number, gap: number): Array<{ x: number; y: number }> {
  if (n === 2 && r >= gap) return [{ x: -gap / 2, y: 0 }, { x: gap / 2, y: 0 }];
  if (n === 3 && r >= gap * 1.1) return [{ x: -gap / 2, y: gap * 0.29 }, { x: gap / 2, y: gap * 0.29 }, { x: 0, y: -gap * 0.58 }];
  const fits = HUDDLE.filter((s) => s.d * gap + gap / 2 <= r);
  return (fits.length ? fits : HUDDLE.slice(0, 1)).slice(0, n).map((s) => ({ x: s.x * gap, y: s.y * gap }));
}

interface Spot { ax: number; ay: number; ox: number; oy: number; size: number; alpha: number }

function Face({ name, color, size, dead, faint, selected, extra }: {
  name: string; color: string; size: number; dead: boolean; faint: boolean; selected: boolean; extra?: number;
}) {
  return (
    <span
      className={`relative flex items-center justify-center rounded-full font-mono font-semibold text-white select-none ${dead ? 'grayscale' : ''} ${selected ? 'ring-[3px] ring-rust ring-offset-2 ring-offset-paper' : ''}`}
      style={{
        width: size, height: size, fontSize: size * 0.36, background: color, opacity: faint || dead ? 0.62 : 1,
        border: `2px ${faint ? 'dashed' : 'solid'} var(--paper-raised)`, boxShadow: '0 1px 4px rgb(0 0 0 / .35)',
      }}
    >
      {initials(name)}
      {dead && <span className="absolute -bottom-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-danger text-[10px] leading-none">✕</span>}
      {!!extra && <span className="absolute -right-2 -top-1.5 rounded-full bg-ink px-1 text-[10px] leading-4 text-paper">+{extra}</span>}
    </span>
  );
}

export default function CharacterMap({
  characters, snapshots, lastChapter, chapterIndex, chapterTitles, onChapterChange, currentResult, onResultEdit, onSearch, parentArcs, locationAliasMap,
}: Props) {
  const allowed = useMemo(() => snapshots.filter((s) => s.index <= lastChapter), [snapshots, lastChapter]);
  const map = useMemo(() => buildCharacterMap(allowed), [allowed]);
  const { frames, root, nodes, cast } = map;
  const colors = useMemo(() => new Map([...cast].sort((a, b) => a.name.localeCompare(b.name)).map((c, i) => [c.name, faceColor(i)])), [cast]);

  // ── Chapter ────────────────────────────────────────────────────────────────
  const frameFor = useCallback((chapter: number) => {
    let i = 0;
    frames.forEach((f, j) => { if (f.index <= chapter) i = j; });
    return i;
  }, [frames]);
  const [frameIndex, setFrameIndex] = useState(() => frameFor(chapterIndex));
  useEffect(() => { setFrameIndex(frameFor(chapterIndex)); }, [chapterIndex, frameFor]);
  const frame: MapFrame | undefined = frames[Math.min(frameIndex, frames.length - 1)];

  // Move the map at once, but tell the rest of the app only when the reader settles on a chapter.
  const tell = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(tell.current), []);
  const goTo = (i: number) => {
    const next = Math.max(0, Math.min(frames.length - 1, i));
    setFrameIndex(next);
    clearTimeout(tell.current);
    tell.current = setTimeout(() => onChapterChange(frames[next].index), 350);
  };

  // Kept stable: the journeys view lays itself out again whenever this changes.
  const soFar = useMemo(() => allowed.filter((s) => frame && s.index <= frame.index), [allowed, frame]);

  const [selected, setSelected] = useState<Selection>(null);
  const [details, setDetails] = useState<Details>(null);
  const [view, setView] = useState<'places' | 'journeys'>('places');

  // ── What to draw ───────────────────────────────────────────────────────────
  const kids = useCallback((n: MapNode) => n.children.filter((c) => frame?.visible.has(c.id)), [frame]);
  const isOpen = useCallback((n: MapNode, k: number): boolean =>
    n === root || (n.r * k > OPEN_AT && kids(n).length > 0 && isOpen(n.parent!, k)), [root, kids]);

  /** Everyone's place on screen, given how far in we are zoomed. */
  const arrange = useCallback((k: number) => {
    const groups = new Map<MapNode, string[]>();
    const order = selected?.type === 'character' ? [selected.name, ...cast.map((c) => c.name).filter((n) => n !== selected.name)] : cast.map((c) => c.name);
    for (const name of order) {
      const at = frame?.where.get(name);
      if (!at) continue;
      const shown = pathTo(at.node).find((n) => !isOpen(n, k)) ?? at.node;
      groups.set(shown, [...(groups.get(shown) ?? []), name]);
    }
    const spots = new Map<string, Spot & { extra?: number }>();
    for (const [node, names] of groups) {
      const open = isOpen(node, k);
      const area: Circle = open ? node.seats : node;
      const r = area.r * k;
      const named = !open && r > 30;
      const size = r < 20 ? 22 : r < 34 ? 28 : FACE;
      const places = huddle(names.length, named ? r - LABEL_ROOM : r, size + 5);
      names.forEach((name, i) => {
        const p = places[Math.min(i, places.length - 1)];
        const over = names.length - places.length;
        spots.set(name, {
          ax: area.x, ay: area.y, ox: p.x, oy: p.y - (named ? LABEL_ROOM : 0), size,
          alpha: i < places.length ? 1 : 0, extra: i === places.length - 1 && over > 0 ? over : undefined,
        });
      });
    }
    return spots;
  }, [frame, cast, selected, isOpen]);

  // ── Movement ───────────────────────────────────────────────────────────────
  const faces = useRef(new Map<string, Spot>());
  const onFrame = useCallback((dt: number, { k }: Camera) => {
    const still = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const targets = arrange(k);
    const pull = still ? 1 : 1 - Math.exp(-dt / 130);
    let moving = false;
    for (const name of [...faces.current.keys()]) if (!targets.has(name)) faces.current.delete(name);
    for (const [name, to] of targets) {
      const at = faces.current.get(name);
      if (!at) { faces.current.set(name, { ...to, alpha: still ? to.alpha : 0 }); moving = true; continue; }
      if (Math.hypot(to.ax - at.ax, to.ay - at.ay) * k + Math.hypot(to.ox - at.ox, to.oy - at.oy) + Math.abs(to.size - at.size) + Math.abs(to.alpha - at.alpha) * 20 < 0.4) {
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
  const range = useMemo(() => ({ min: root.r ? 100 / root.r : 0.1, max: 14 }), [root]);

  const tap = (px: number, py: number) => {
    const { x, y, k } = camera.current;
    const hit = [...faces.current].filter(([, s]) => s.alpha > 0.5)
      .map(([name, s]) => ({ name, d: Math.hypot((s.ax - x) * k + size.w / 2 + s.ox - px, (s.ay - y) * k + size.h / 2 + s.oy - py) }))
      .sort((a, b) => a.d - b.d)[0];
    if (hit && hit.d < 24) return setSelected({ type: 'character', name: hit.name });

    const wx = x + (px - size.w / 2) / k, wy = y + (py - size.h / 2) / k;
    let node = root;
    for (let next: MapNode | undefined = root; next; next = isOpen(node, k) ? kids(node).find((c) => Math.hypot(c.x - wx, c.y - wy) <= c.r) : undefined) node = next;
    // Tapping the place already filling the screen steps back out of it.
    if (node === centre) node = node.parent ?? root;
    showPlace(node);
  };

  const { camera, size, wake, flyTo, flyToCircle } = useMapCamera(holder, { onTap: tap, onFrame, range });

  /** Frame the smallest place that has everyone in it, to start where the story is. */
  const overview = useCallback((instant = false) => {
    if (!frame || !size.w) return;
    const paths = [...frame.where.values()].map((w) => pathTo(w.node)).filter((path) => isPlaced(path[0]));
    let top = root;
    for (let i = 0; paths.length && paths.every((path) => path[i] && path[i] === paths[0][i]); i++) top = paths[0][i];
    if (top !== root && !kids(top).length && top.parent) top = top.parent;
    if (top !== root) return flyToCircle(top, 0.92, instant);
    const shown = kids(root);
    if (!shown.length) return;
    const [x0, x1] = [Math.min(...shown.map((c) => c.x - c.r)), Math.max(...shown.map((c) => c.x + c.r))];
    const [y0, y1] = [Math.min(...shown.map((c) => c.y - c.r)), Math.max(...shown.map((c) => c.y + c.r))];
    flyTo({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: 0.94 * Math.min(size.w / (x1 - x0), (size.h - 40) / (y1 - y0)) }, instant);
  }, [frame, size, root, kids, flyTo, flyToCircle]);

  /** A place with others inside fills the screen; a single room leaves its surroundings in view. */
  const lookAt = useCallback((node: MapNode, instant = false) => {
    if (node === root) overview(instant);
    else flyToCircle(node, kids(node).length ? 0.94 : 0.42, instant);
  }, [root, kids, overview, flyToCircle]);

  function showPlace(node: MapNode) {
    setSelected(node === root ? null : { type: 'place', id: node.id });
    lookAt(node);
  }
  const find = (name: string) => {
    setSelected({ type: 'character', name });
    const at = frame?.where.get(name);
    if (at) lookAt(at.node);
  };

  // Stay with whoever is selected as chapters change; otherwise keep the whole story in view.
  const started = useRef<{ map: typeof map; w: number; h: number } | null>(null);
  useLayoutEffect(() => {
    if (!size.w || !frame) return;
    const instant = started.current?.map !== map || started.current.w !== size.w || started.current.h !== size.h;
    started.current = { map, w: size.w, h: size.h };
    if (instant) faces.current.clear();
    const at = selected?.type === 'character' ? frame.where.get(selected.name) : undefined;
    const place = selected?.type === 'place' ? nodes.get(selected.id) : undefined;
    if (at) lookAt(at.node, instant);
    else if (place && frame.visible.has(place.id)) lookAt(place, instant);
    else overview(instant);
  // Selecting someone doesn't move the camera by itself: tapping a face on the map shouldn't.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, size, map, view]);
  useEffect(() => { wake(); }, [selected, wake]);

  // ── Drawing ────────────────────────────────────────────────────────────────
  const cam = camera.current;
  const sx = (x: number) => (x - cam.x) * cam.k + size.w / 2;
  const sy = (y: number) => (y - cam.y) * cam.k + size.h / 2;

  const drawn: MapNode[] = [];
  const collect = (n: MapNode) => {
    for (const c of kids(n)) {
      const r = c.r * cam.k, x = sx(c.x), y = sy(c.y);
      if (r < 2 || x + r < 0 || x - r > size.w || y + r < 0 || y - r > size.h) continue;
      drawn.push(c);
      if (isOpen(c, cam.k)) collect(c);
    }
  };
  if (size.w) collect(root);

  // Where a place sits just inside another, their names would overlap. The inner one wins; the path above has the rest.
  const tops: Array<{ x: number; y: number; half: number }> = [];
  const labelled = [...drawn].reverse().filter((n) => {
    if (!isOpen(n, cam.k)) return true;
    const spot = { x: sx(n.x), y: sy(n.y) - n.r * cam.k, half: Math.min(n.r * cam.k * 0.7, n.name.length * 3.2 + 10) };
    if (tops.some((t) => Math.abs(t.y - spot.y) < 22 && Math.abs(t.x - spot.x) < t.half + spot.half)) return false;
    tops.push(spot);
    return true;
  });

  // The smallest place that takes up most of the view: where the reader is "looking".
  const centre = [...drawn].reverse().find((n) => n.r * cam.k > Math.min(size.w, size.h) * 0.4 && Math.hypot(n.x - cam.x, n.y - cam.y) < n.r) ?? root;
  const crumbs = pathTo(centre);

  const person = selected?.type === 'character' ? cast.find((c) => c.name === selected.name) : undefined;
  const whereabouts = person && frame?.where.get(person.name);
  const place = selected?.type === 'place' ? nodes.get(selected.id) : undefined;
  const peopleIn = (n: MapNode) => cast.filter((c) => { const at = frame?.where.get(c.name)?.node; return at && (at === n || at.id.startsWith(`${n.id}/`)); });

  const trail = useMemo(() => {
    if (!person) return [];
    const stops: MapNode[] = [];
    for (const f of frames.slice(0, frameIndex + 1)) {
      const n = f.where.get(person.name)?.node;
      if (n && stops[stops.length - 1] !== n) stops.push(n);
    }
    return stops.slice(-TRAIL_STOPS);
  }, [person, frames, frameIndex]);

  const spots = arrange(cam.k);
  const chapterName = (i: number) => chapterTitles[i] ?? `Chapter ${i + 1}`;
  const firstName = (name: string) => name.replace(/^the /i, '').split(/\s+/).slice(0, /^(dr|mr|mrs|miss|captain|inspector|sister|old|lord|lady|king|queen)\.?\s/i.test(name) ? 2 : 1).join(' ');

  if (!frame || cast.length === 0) {
    return <div className="flex flex-1 items-center justify-center p-8 text-center font-serif text-ink-soft lg:pl-20">Read a chapter to see where everyone is.</div>;
  }

  const railOrder = [...cast].filter((c) => frame.status.has(c.name));

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:pl-16">
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {view === 'journeys' ? (
          <div className="h-full overflow-auto bg-paper pt-12">
            <SubwayMap
              snapshots={soFar} currentCharacters={characters} currentLocations={currentResult?.locations}
              locationAliasMap={locationAliasMap} parentArcs={parentArcs}
              onCharacterClick={(name) => setDetails({ type: 'character', name })}
              onLocationClick={(name) => setDetails({ type: 'location', name })}
              onArcClick={(name) => setDetails({ type: 'arc', name })}
            />
          </div>
        ) : (
          <div ref={holder} className="absolute inset-0 cursor-grab touch-none overflow-hidden bg-paper active:cursor-grabbing" role="application" aria-label="Map of places and people. Use the list of people below to find someone.">
            <svg width={size.w} height={size.h} className="absolute inset-0" aria-hidden>
              {drawn.map((n) => {
                const [color, percent] = TINT[n.place.size ?? 'site'];
                const chosen = place === n || whereabouts?.node === n;
                return (
                  <circle
                    key={n.id} cx={sx(n.x)} cy={sy(n.y)} r={n.r * cam.k}
                    fill={`color-mix(in srgb, var(${color}) ${percent}%, var(--paper))`}
                    stroke={chosen ? 'var(--rust)' : `color-mix(in srgb, var(${color}) 45%, var(--border))`}
                    strokeWidth={chosen ? 2.5 : 1.25}
                    strokeDasharray={n.place.moves || !n.place.size ? '6 5' : undefined}
                  />
                );
              })}
              {trail.slice(1).map((to, i) => {
                const from = trail[i];
                const [x0, y0, x1, y1] = [sx(from.seats.x), sy(from.seats.y), sx(to.seats.x), sy(to.seats.y)];
                const bend = 0.18;
                return (
                  <g key={i} opacity={0.3 + (0.6 * (i + 1)) / trail.length}>
                    <path d={`M${x0} ${y0} Q${(x0 + x1) / 2 + (y1 - y0) * bend} ${(y0 + y1) / 2 - (x1 - x0) * bend} ${x1} ${y1}`} fill="none" stroke="var(--rust)" strokeWidth={2.5} strokeDasharray="1 7" strokeLinecap="round" />
                    <circle cx={x0} cy={y0} r={4} fill="var(--rust)" />
                  </g>
                );
              })}
            </svg>

            {labelled.map((n) => {
              const r = n.r * cam.k;
              const open = isOpen(n, cam.k);
              const feet = Math.max(-Infinity, ...[...spots.values()].filter((s) => s.ax === n.x && s.ay === n.y).map((s) => s.oy + s.size / 2));
              const y = open ? sy(n.y) - r : sy(n.y) + (feet > -Infinity ? Math.min(r - 9, feet + 13) : 0);
              if (r < 30 || y < -8) return null;
              return (
                <div
                  key={n.id}
                  className={`pointer-events-none absolute left-0 top-0 text-center font-serif leading-[1.1] ${open ? 'truncate rounded-full border border-border bg-paper-raised px-2 py-0.5 text-xs text-ink-soft' : 'line-clamp-2 text-ink'}`}
                  style={{ maxWidth: open ? r * 1.4 : r * 1.65, fontSize: open ? undefined : Math.max(10, Math.min(15, r * 0.25)), transform: `translate(${sx(n.x)}px, ${y}px) translate(-50%, -50%)` }}
                >
                  {n.name}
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
                  <Face name={c.name} color={colors.get(c.name)!} size={s.size} dead={frame.status.get(c.name) === 'dead'} faint={!at?.certain} selected={person === c} extra={spots.get(c.name)?.extra} />
                </div>
              );
            })}
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex items-start justify-between gap-2">
          {view === 'places' ? (
            <nav data-map-control aria-label="Where you are looking" className="pointer-events-auto flex min-w-0 items-center overflow-x-auto rounded-full border border-border bg-paper-raised px-1 text-xs shadow-sm">
              <button onClick={() => showPlace(root)} className="min-h-9 flex-shrink-0 px-2.5 text-ink-soft">All</button>
              {crumbs.slice(-2).map((n, i) => (
                <span key={n.id} className="flex min-w-0 items-center">
                  <span className="text-ink-dim">{i === 0 && crumbs.length > 2 ? '… ›' : '›'}</span>
                  <button onClick={() => showPlace(n)} className={`min-h-9 max-w-[7.5rem] truncate px-2 font-serif ${n === centre ? 'text-rust' : 'text-ink-soft'}`}>{n.name}</button>
                </span>
              ))}
            </nav>
          ) : <span />}
          <div data-map-control className="pointer-events-auto flex flex-shrink-0 gap-1.5">
            <button onClick={() => setView(view === 'places' ? 'journeys' : 'places')} className="min-h-9 rounded-full border border-border bg-paper-raised px-3 text-xs text-ink-soft shadow-sm">
              {view === 'places' ? 'Journeys' : 'Places'}
            </button>
            {onSearch && (
              <button onClick={onSearch} aria-label="Search" className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-paper-raised text-ink-soft shadow-sm">
                <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="9" cy="9" r="5.5" /><path d="m13.5 13.5 3.5 3.5" /></svg>
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex-shrink-0 border-t border-border bg-paper-raised">
        {/* Always the same height, so the map doesn't jump when someone is selected. */}
        <div className="flex h-[66px] items-center gap-3 px-4" aria-live="polite">
          {person ? (
            <>
              <div className="min-w-0 flex-1">
                <p className="truncate font-serif text-[15px] text-ink">
                  <span className="font-semibold">{person.name}</span>
                  <span className="text-ink-soft">{whereabouts ? (whereabouts.certain ? ' is in ' : ' was last in ') : ''}</span>
                  {whereabouts ? <span className="text-rust">{whereabouts.node.name}</span> : <span className="text-ink-soft"> · whereabouts unknown</span>}
                </p>
                <p className="truncate text-xs text-ink-soft">{whereabouts && [
                  pathTo(whereabouts.node).slice(0, -1).reverse().slice(0, 2).map((n) => n.name).join(', '),
                  `since ch. ${whereabouts.since + 1}`,
                ].filter(Boolean).join(' · ')}</p>
                <p className="truncate text-xs text-ink-dim">{whereabouts && (() => {
                  const company = cast.filter((c) => c !== person && frame.where.get(c.name)?.node === whereabouts.node).map((c) => firstName(c.name));
                  return company.length ? `With ${company.join(', ')}` : 'Alone here';
                })()}</p>
              </div>
              <button onClick={() => setDetails({ type: 'character', name: person.name })} className="min-h-10 flex-shrink-0 rounded-full border border-border px-3.5 text-xs text-ink-soft">Details</button>
            </>
          ) : place ? (
            <>
              <div className="min-w-0 flex-1">
                <p className="truncate font-serif text-[15px] font-semibold text-ink">{place.name}</p>
                <p className="truncate text-xs text-ink-soft">{[place.place.kind, place.parent?.parent ? `in ${place.parent.name}` : ''].filter(Boolean).join(' · ')}</p>
                <p className="truncate text-xs text-ink-dim">{peopleIn(place).map((c) => firstName(c.name)).join(', ') || 'Nobody here now'}</p>
              </div>
              {currentResult?.locations?.some((l) => l.name === place.name) && (
                <button onClick={() => setDetails({ type: 'location', name: place.name })} className="min-h-10 flex-shrink-0 rounded-full border border-border px-3.5 text-xs text-ink-soft">Details</button>
              )}
            </>
          ) : (
            <p className="font-serif text-sm text-ink-soft">Tap a face to find someone and follow them through the story.</p>
          )}
        </div>

        <ul className="flex gap-1 overflow-x-auto px-2 pb-1.5" style={{ scrollbarWidth: 'none' }}>
          {railOrder.map((c) => {
            const at = frame.where.get(c.name);
            return (
              <li key={c.name} className="flex-shrink-0">
                <button onClick={() => find(c.name)} aria-pressed={person === c} aria-label={`${c.name}, ${at ? at.node.name : 'whereabouts unknown'}`} className={`flex w-[74px] flex-col items-center rounded-xl px-1 pb-1 pt-2 ${person === c ? 'bg-rust/10' : ''}`}>
                  <Face name={c.name} color={colors.get(c.name)!} size={40} dead={frame.status.get(c.name) === 'dead'} faint={!at?.certain} selected={false} />
                  <span className="mt-1.5 w-full truncate text-center text-[11px] font-medium leading-tight text-ink">{firstName(c.name)}</span>
                  <span className="w-full truncate text-center text-[10px] leading-tight text-ink-soft">{at ? at.node.name : 'Unknown'}</span>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="flex items-center gap-1 border-t border-border px-1">
          <button onClick={() => goTo(frameIndex - 1)} disabled={frameIndex === 0} aria-label="Previous chapter" className="h-11 w-11 flex-shrink-0 text-xl text-ink-soft disabled:opacity-30">‹</button>
          <div className="min-w-0 flex-1 py-1">
            <p className="truncate text-center text-[11px] text-ink-soft"><span className="font-mono">Ch {frame.index + 1}</span> · <span className="font-serif">{chapterName(frame.index)}</span></p>
            <input
              type="range" min={0} max={Math.max(0, frames.length - 1)} value={Math.min(frameIndex, frames.length - 1)} disabled={frames.length < 2}
              onChange={(e) => goTo(Number(e.target.value))} aria-label="Chapter" aria-valuetext={`Chapter ${frame.index + 1}, ${chapterName(frame.index)}`}
              className="block h-6 w-full" style={{ accentColor: 'var(--rust)' }}
            />
          </div>
          <button onClick={() => goTo(frameIndex + 1)} disabled={frameIndex >= frames.length - 1} aria-label="Next chapter" className="h-11 w-11 flex-shrink-0 text-xl text-ink-soft disabled:opacity-30">›</button>
        </div>
      </div>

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
  );
}
