/**
 * Whether a list of chapters looks like a real book's. Nobody can know for sure, but
 * bad results give themselves away: chapters of equal size, missing numbers, chapters
 * that begin mid-sentence, or headings left inside the text.
 */

import { detectChapterRange } from './chapter-range';
import { countWords } from './epub-sections';

export interface Heading { word: string; n: number; name: string }

const SPELLED = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const ORDINAL = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth', 'fourteenth', 'fifteenth', 'sixteenth', 'seventeenth', 'eighteenth', 'nineteenth'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };

/** 14, "XIV", "fourteen" and "the fourteenth" are all 14. */
export function toNumber(text: string): number | undefined {
  const t = text.toLowerCase().replace(/^the /, '').trim();
  if (/^\d{1,3}$/.test(t)) return Number(t);
  if (/^(?=[ivxlc])(c{0,3})(xc|xl|l?x{0,3})(ix|iv|v?i{0,3})$/.test(t)) return [...t].reduce((n, c, i, all) => n + (ROMAN[c] < (ROMAN[all[i + 1]] ?? 0) ? -ROMAN[c] : ROMAN[c]), 0);
  for (const list of [SPELLED, ORDINAL]) if (list.includes(t)) return list.indexOf(t) + 1;
  const [ten, unit] = t.split(/[\s-]+/);
  const tens = TENS.findIndex((w) => w === ten || w.replace(/y$/, 'ieth') === ten);
  if (tens < 0) return undefined;
  const rest = unit ? Math.max(SPELLED.indexOf(unit), ORDINAL.indexOf(unit)) + 1 : 0;
  return unit && (rest < 1 || rest > 9) ? undefined : (tens + 2) * 10 + rest;
}

const KIND = 'chapter|chap\\.?|ch\\.|book|part|volume|letter|canto|scene|act|section|stave|episode|day|night';
const NUM = '\\d{1,3}|[ivxlc]+|(?:the\\s+)?(?:twent|thirt|fort|fift|sixt|sevent|eight|ninet)(?:y|ieth)(?:[\\s-]\\w+)?|(?:the\\s+)?[a-z]{3,11}';
const WITH_KIND = new RegExp(`^(${KIND})\\s+(${NUM})(?:\\s*[.:)—–-]+\\s*|\\s+|$)(.*)$`, 'i');
const ALONE = /^(\d{1,3}|[IVXLC]+|[A-Z][a-z]+(?:[ -][a-z]+)?|[A-Z]{3,}(?:[ -][A-Z]+)?)\s*(?:$|[.:)—–-]+\s*(.*)$)/;

/** Reads "Chapter IV: The Well", "4. The Well", "IV" and "FOUR". */
export function readHeading(line: string): Heading | undefined {
  const text = line.replace(/\s+/g, ' ').trim();
  if (!text || text.length > 90) return undefined;
  const kind = text.match(WITH_KIND);
  if (kind) {
    const n = toNumber(kind[2]);
    if (n) return { word: kind[1].toLowerCase().replace(/^ch.*/, 'chapter'), n, name: kind[3].trim() };
  }
  const alone = text.match(ALONE) ?? text.match(/^([IVXLC]+)\s+(\p{Lu}[^.!?;,]*)$/u); // "IV The Sea-chest"
  const n = alone && toNumber(alone[1]);
  // "I. " can open a sentence, so a name after a number has to look like one.
  return n && !/[a-z][.!?;,]["”’']?$/.test(alone![2] ?? '') ? { word: '', n, name: (alone![2] ?? '').trim() } : undefined;
}

/**
 * The longest run that counts up with a chapter's worth of words after each number. It may start
 * again at 1, as in a book with parts. A contents list counts up too, but has nothing in between.
 */
export function longestRun<T extends { n: number; at: number }>(items: T[], end: number, least = 300): T[] {
  let best: T[] = [];
  for (let i = 0; i < items.length; i++) {
    if (items[i].n > 1 || (best.length && best.includes(items[i]))) continue;
    let run = [items[i]];
    let part = 0; // where the numbers last started again
    for (let j = i + 1; j < items.length; j++) {
      const last = run[run.length - 1];
      const next = items[j];
      if (next.n === last.n + 1) run.push(next);
      // A misprint, if the one after it is right.
      else if (next.n !== 1 && items[j + 1]?.n === last.n + 2) run.push({ ...next, n: last.n + 1 });
      else if (next.n === 1 && run.length - part >= 3) {
        const gaps = run.slice(part, -1).map((r, k) => run[part + k + 1].at - r.at).sort((a, b) => a - b);
        if (gaps[gaps.length >> 1] < least) run = run.slice(0, part); // that was a contents list
        else if (next.at - last.at < least) continue;
        part = run.length;
        run.push(next);
      }
    }
    const gaps = run.map((r, k) => (run[k + 1]?.at ?? end) - r.at).sort((a, b) => a - b);
    if (run.length >= 3 && gaps[gaps.length >> 1] >= least && run.length > best.length) best = run;
  }
  return best;
}

export type Doubt = 'one-huge' | 'cut-by-size' | 'numbers-missing' | 'mid-sentence' | 'headings-inside' | 'few' | 'untitled' | 'tiny';
export interface Check { score: number; doubts: Doubt[] }

const UNTITLED = /^section \d+( [ivxlc]+)?$|\(\d+ of \d+\)$/i;
const ENDS = /[.!?…:;—–*”"’')\]]\s*$/;

export function checkChapters(chapters: Array<{ title: string; text: string; _headings?: Array<{ level: number; first: boolean }> }>): Check {
  const { start, end, skip } = detectChapterRange(chapters);
  const story = chapters.filter((_, i) => i >= start && i <= end && !skip.includes(i));
  const words = story.map((c) => countWords(c.text));
  const total = words.reduce((a, b) => a + b, 0);
  const doubts: Doubt[] = [];
  let score = 1;
  const doubt = (d: Doubt, cost: number) => { if (cost > 0) { score -= cost; if (cost >= 0.08) doubts.push(d); } };
  if (!story.length || !total) return { score: 0, doubts: ['few'] };
  const share = (test: (c: { title: string; text: string }, i: number) => boolean) => story.filter(test).length / story.length;

  const sorted = [...words].sort((a, b) => a - b), median = sorted[sorted.length >> 1];
  if (story.length < 3 && total > 30_000) doubt('few', 0.5);
  // One very long chapter happens in real books, but not holding a quarter of the story.
  const huge = words.filter((w) => w > 15_000 && w > 5 * median).reduce((a, b) => a + b, 0) / total;
  if (story.length >= 3 && huge > 0.15) doubt('one-huge', Math.min(0.5, huge));

  const body = words.slice(0, -1), mean = body.reduce((a, b) => a + b, 0) / (body.length || 1);
  const spread = Math.sqrt(body.reduce((n, w) => n + (w - mean) ** 2, 0) / (body.length || 1)) / (mean || 1);
  // Some writers keep chapters very even (Trollope, within 7%), but not this even.
  if (body.length >= 4 && mean > 2000 && spread < 0.03) doubt('cut-by-size', 0.4);
  if (story.length > 30) doubt('tiny', (0.5 * words.filter((w) => w < 350).length) / words.length);

  const untitled = share((c) => UNTITLED.test(c.title));
  doubt('untitled', 0.25 * untitled);

  // Numbers should count up, starting again now and then.
  // "Section 12" is our own name for a chapter without one, and "Day Five" may be followed by "Day Twelve".
  const numbers = story.flatMap((c) => {
    const h = UNTITLED.test(c.title) ? undefined : readHeading(c.title.replace(/ \(\d+\)$/, ''));
    return h && (h.word === '' || h.word === 'chapter') ? h.n : [];
  });
  if (numbers.length >= 3) {
    // A misprint is one wrong number between two right ones.
    const misprint = (i: number) => i > 0 && numbers[i + 1] === numbers[i - 1] + 2;
    const jumps = numbers.filter((n, i) => i > 0 && n !== numbers[i - 1] + 1 && n !== 1 && n !== numbers[i - 1] && !misprint(i) && !misprint(i - 1)).length + (numbers[0] > 2 ? 1 : 0);
    doubt('numbers-missing', Math.min(0.5, (3 * jumps) / numbers.length));
  }

  const midway = share((c, i) => i > 0 && /^\s*\p{Ll}/u.test(c.text) && !ENDS.test(story[i - 1].text.slice(-60)));
  if (midway > 0.1) doubt('mid-sentence', Math.min(0.5, midway));

  // Headings that count up inside the chapters, where no chapter starts.
  const lines: Array<Heading & { at: number; first: boolean }> = [];
  let at = 0;
  for (const c of story) {
    const from = at;
    c.text.split(/\n+/).forEach((line) => {
      const h = line.length <= 90 ? readHeading(line) : undefined;
      if (h) lines.push({ ...h, at, first: at - from < 40 });
      at += countWords(line);
    });
  }
  const styles = [...new Set(lines.map((l) => l.word + (l.name ? '+' : '')))];
  const run = styles.map((s) => longestRun(lines.filter((l) => l.word + (l.name ? '+' : '') === s), at, 700)).reduce((a, b) => (b.length > a.length ? b : a), []);
  // A contents list left in the text has nothing between its lines.
  const inside = run.filter((l, i) => !l.first && (run[i + 1]?.at ?? at) - l.at >= 300).length;
  // Numbers that start again in chapter after chapter are its sections.
  const restarts = run.filter((l) => l.n === 1).length;
  const areSections = restarts >= 3 && (restarts >= story.length / 3 || run.length / restarts < 6);
  if (run.length >= 4 && inside > run.length / 3 && !areSections) doubt('headings-inside', Math.min(0.5, (0.6 * inside) / run.length));

  // The same for heading tags of the kind that opens chapters.
  const tags = story.flatMap((c) => c._headings ?? []);
  const opening = story.flatMap((c) => (c._headings?.[0]?.first ? [c._headings[0].level] : []));
  const usual = opening.sort((a, b) => opening.filter((l) => l === b).length - opening.filter((l) => l === a).length || a - b)[0] ?? Math.min(9, ...tags.map((h) => h.level));
  const buried = tags.filter((h) => !h.first && h.level <= usual).length;
  if (buried >= 3 && buried > story.length / 10 && !doubts.includes('headings-inside')) doubt('headings-inside', Math.min(0.5, 0.08 + (0.6 * buried) / (buried + opening.length)));

  // Between two that look right, names say more than bare numbers.
  score += 0.04 * share((c) => !UNTITLED.test(c.title) && (readHeading(c.title)?.name ?? c.title).length > 2);

  return { score: Math.max(0, score), doubts };
}
