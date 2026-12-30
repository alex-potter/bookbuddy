import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Box } from '@/lib/place-layout';

/**
 * Map point at the middle of the screen, and pixels per map unit across. Down the
 * screen it is `k * tall`: boxes aren't real geography, so the view may stretch
 * them to fill the screen with whatever it is showing.
 */
export interface Camera { x: number; y: number; k: number; tall: number }

const FLY_MS = 650;
/** Height of the buttons over the top of the map. */
export const TOP_BAR = 50;
const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const calm = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Pull back, travel, then close in, so a long trip shows where it goes (van Wijk & Nuij). */
function flight(from: Camera, to: Camera, view: number): (t: number) => Camera {
  const w0 = view / from.k, w1 = view / to.k;
  const dx = to.x - from.x, dy = to.y - from.y;
  const d = Math.hypot(dx, dy);
  const tall = (t: number) => from.tall * (to.tall / from.tall) ** t;
  const rho = 1.3, rho2 = rho * rho;
  if (d < 1e-6 * w0 || d < 0.01) return (t) => ({ x: from.x + dx * t, y: from.y + dy * t, k: from.k * (to.k / from.k) ** t, tall: tall(t) });
  const b0 = (w1 * w1 - w0 * w0 + rho2 * rho2 * d * d) / (2 * w0 * rho2 * d);
  const b1 = (w1 * w1 - w0 * w0 - rho2 * rho2 * d * d) / (2 * w1 * rho2 * d);
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
  const S = (r1 - r0) / rho;
  return (t) => {
    if (t >= 1) return to;
    const s = t * S;
    const u = (w0 / (rho2 * d)) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0));
    return { x: from.x + u * dx, y: from.y + u * dy, k: (view * Math.cosh(rho * s + r0)) / (w0 * Math.cosh(r0)), tall: tall(t) };
  };
}

/**
 * Camera, gestures and the animation loop. `onFrame` moves anything else that is
 * animated and returns true while it still needs frames.
 */
export function useMapCamera(
  ref: RefObject<HTMLDivElement | null>,
  { onTap, onFrame, range }: {
    onTap: (x: number, y: number) => void;
    onFrame: (dt: number, camera: Camera) => boolean;
    range: { min: number; max: number };
  },
) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [, redraw] = useState(0);
  const camera = useRef<Camera>({ x: 0, y: 0, k: 1, tall: 1 });
  const fly = useRef<{ at: (t: number) => Camera; start: number } | null>(null);
  const raf = useRef(0);
  const last = useRef(0);
  const live = useRef({ onTap, onFrame, range, size });
  useLayoutEffect(() => { live.current = { onTap, onFrame, range, size }; });

  const step = useCallback((now: number) => {
    const dt = Math.min(50, now - last.current || 16);
    last.current = now;
    let busy = false;
    if (fly.current) {
      const t = Math.min(1, (now - fly.current.start) / FLY_MS);
      camera.current = fly.current.at(ease(t));
      if (t < 1) busy = true; else fly.current = null;
    }
    if (live.current.onFrame(dt, camera.current)) busy = true;
    redraw((n) => n + 1);
    raf.current = busy ? requestAnimationFrame(step) : 0;
  }, []);

  /** Draw again, and keep going while something moves. */
  const wake = useCallback(() => {
    if (raf.current) return;
    last.current = performance.now();
    raf.current = requestAnimationFrame(step);
  }, [step]);
  useEffect(() => () => { cancelAnimationFrame(raf.current); raf.current = 0; }, []);

  const flyTo = useCallback((to: Camera, instant = false) => {
    if (instant || calm()) { fly.current = null; camera.current = to; }
    else fly.current = { at: flight(camera.current, to, Math.min(live.current.size.w, live.current.size.h) || 1), start: performance.now() };
    wake();
  }, [wake]);

  /** Fill the space under the top buttons with a box. `fill` is the share to use, and `shape` a box whose stretch to copy. */
  const flyToBox = useCallback((b: Box, { fill = 1, instant = false, shape = b }: { fill?: number; instant?: boolean; shape?: Box } = {}) => {
    const { w, h } = live.current.size;
    if (!w) return;
    const across = w - 12, down = h - TOP_BAR - 8;
    const tall = Math.max(0.4, Math.min(2.5, (down / shape.h) / (across / shape.w)));
    const k = fill * Math.min(across / b.w, down / (b.h * tall));
    flyTo({ x: b.x, y: b.y - (TOP_BAR - 6) / 2 / (k * tall), k, tall }, instant);
  }, [flyTo]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fingers = new Map<number, { x: number; y: number }>();
    let travelled = 0;
    const local = (e: { clientX: number; clientY: number }) => {
      const box = el.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };
    /** Zoom so the map point under (px, py) stays there. */
    const zoom = (factor: number, px: number, py: number) => {
      const { range: { min, max }, size: { w, h } } = live.current;
      const c = camera.current;
      const k = Math.max(min, Math.min(max, c.k * factor));
      const ox = px - w / 2, oy = py - h / 2;
      camera.current = { ...c, x: c.x + ox / c.k - ox / k, y: c.y + (oy / c.k - oy / k) / c.tall, k };
    };
    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('[data-map-control]')) return;
      el.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, local(e));
      if (fingers.size === 1) travelled = 0; else travelled = Infinity;
      fly.current = null;
    };
    const move = (e: PointerEvent) => {
      const was = fingers.get(e.pointerId);
      if (!was) return;
      const now = local(e);
      travelled += Math.hypot(now.x - was.x, now.y - was.y);
      if (fingers.size === 1 && travelled < 6) return;
      const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1];
      if (other) {
        const factor = Math.hypot(now.x - other.x, now.y - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y));
        zoom(factor, (now.x + other.x) / 2, (now.y + other.y) / 2);
      }
      // With two fingers down, each one's movement shifts the middle by half as much.
      const share = (other ? 0.5 : 1) / camera.current.k;
      camera.current = { ...camera.current, x: camera.current.x - (now.x - was.x) * share, y: camera.current.y - ((now.y - was.y) * share) / camera.current.tall };
      fingers.set(e.pointerId, now);
      wake();
    };
    const up = (e: PointerEvent) => {
      const at = fingers.get(e.pointerId);
      fingers.delete(e.pointerId);
      if (at && e.type === 'pointerup' && travelled < 6) live.current.onTap(at.x, at.y);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      fly.current = null;
      const p = local(e);
      zoom(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0018)), p.x, p.y);
      wake();
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
    };
  }, [ref, wake]);

  return { camera, size, wake, flyTo, flyToBox };
}
