'use client';

import { createContext, useContext } from 'react';
import type { Character } from '@/types';

/** Dark enough for white letters. */
const COLORS = ['#2f6f9f', '#a8482f', '#3d7a4e', '#7a4f9a', '#96650f', '#1f7a7a', '#a63d6b', '#4f5bab', '#6b6f1e', '#8a5a44'];
const MINOR = '#75695a';

/** `cast` is in order of importance, so the most prominent people get the most distinct colors. Minor ones are gray. */
export function faceColors(cast: Character[]): Map<string, string> {
  let next = 0;
  return new Map(cast.map((c) => [c.name, c.importance === 'minor' ? MINOR : COLORS[next++ % COLORS.length]]));
}

/** Set once per book, so a person has the same color on every screen. */
export const FaceColors = createContext<Map<string, string>>(new Map());

export const initials = (name: string) =>
  name.replace(/^(the|dr\.?|mr\.?|mrs\.?|miss)\s+/i, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

interface Props {
  name: string;
  size?: number;
  dead?: boolean;
  /** Not certain they are here. */
  faint?: boolean;
  /** Not in this chapter, so shown where they last were. */
  away?: boolean;
  selected?: boolean;
  /** Number of others standing behind them. */
  extra?: number;
}

export default function Face({ name, size = 40, dead = false, faint = false, away = false, selected = false, extra }: Props) {
  const color = useContext(FaceColors).get(name) ?? MINOR;
  return (
    <span
      aria-hidden
      className={`relative flex flex-shrink-0 select-none items-center justify-center rounded-full font-semibold text-white ${dead ? 'grayscale' : ''} ${selected ? 'ring-[3px] ring-rust ring-offset-2 ring-offset-paper' : ''}`}
      style={{
        width: size, height: size, fontSize: size * 0.36, background: color, opacity: away && !selected ? 0.45 : faint || dead ? 0.62 : 1,
        border: `2px ${faint ? 'dashed' : 'solid'} var(--paper-raised)`, boxShadow: '0 1px 2px rgb(0 0 0 / .25)',
      }}
    >
      {initials(name)}
      {dead && <span className="absolute -bottom-1 -right-1 flex items-center justify-center rounded-full bg-danger leading-none" style={{ width: size * 0.44, height: size * 0.44, fontSize: size * 0.28 }}>✕</span>}
      {!!extra && <span className="absolute -right-2 -top-1.5 rounded-full bg-ink px-1 text-[10px] leading-4 text-paper">+{extra}</span>}
    </span>
  );
}

/** A few faces overlapping, then how many more there are. */
export function FaceRow({ names, max = 5 }: { names: string[]; max?: number }) {
  if (names.length === 0) return null;
  return (
    <span className="flex items-center" role="img" aria-label={names.join(', ')}>
      {names.slice(0, max).map((n, i) => <span key={n} className={i ? '-ml-2' : ''}><Face name={n} size={28} /></span>)}
      {names.length > max && <span className="ml-1.5 text-xs text-ink-soft">+{names.length - max}</span>}
    </span>
  );
}
