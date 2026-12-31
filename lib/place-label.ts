/** Fits a place's name into its box on the map: whole words, on as many lines as there is room for, a little smaller if need be. */

export interface Label { lines: string[]; size: number; height: number }

export const LABEL_SIZES = [13, 12, 11];
/** Space left and right of the words. */
export const LABEL_PAD = 6;
const LINE = 1.15;

/** Lines of whole words, or null if a word is wider than `width`. "water-recycling" may break after its hyphen. */
function wrap(name: string, width: number, widthOf: (s: string) => number): string[] | null {
  const lines: string[] = [];
  let line = '';
  for (const part of name.match(/[^\s-]+-*|-+|\s+/g) ?? []) {
    if (!part.trim()) { if (line) line += ' '; continue; }
    if (widthOf(line + part) <= width) { line += part; continue; }
    if (widthOf(part) > width) return null;
    lines.push(line.trimEnd());
    line = part;
  }
  return [...lines, line.trimEnd()].filter(Boolean);
}

/** `measure` gives the width of a text at 1px. Null if the whole name can't be shown in `w` by `h` pixels. */
export function fitLabel(name: string, w: number, h: number, measure: (s: string) => number): Label | null {
  let best: Label | null = null;
  for (const size of LABEL_SIZES) {
    const lines = wrap(name, w - 2 * LABEL_PAD, (s) => measure(s) * size);
    if (!lines) continue;
    const height = lines.length * size * LINE + 6;
    if (height > h) continue;
    // A bit smaller is better than another line.
    if (!best || lines.length < best.lines.length) best = { lines, size, height };
  }
  return best;
}
