/**
 * Turns an EPUB's files into chapters. Most books have one chapter in each file and
 * pass through unchanged. Others put the whole book in one file, or scatter a chapter
 * over many. The book's own headings decide first, and word counts only after that.
 */

/** Longer than most chapters. The Council of Elrond has about 15,000 words. */
export const LONG = 20_000;
/** Longer than any chapter. "The Last Battle", in The Wheel of Time, has 79,000 words. */
const HUGE = 100_000;
/** Size of each part when a long section has no headings to cut at. */
const PART = 6_000;
/** Shorter than this is a heading or title page, so it joins the text after it. */
const SCRAP = 150;
/** Unnamed files with fewer words than this are pages, not chapters. */
const PAGE = 800;
const PACK = 3_000;

const NUMBER = '(?:\\d+|[ivxlc]+|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[- ]?\\w*|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\\w+teen)';
const CHAPTER = new RegExp(`^\\s*(?:(?:chapter|ch\\.)\\s*(?:the\\s+)?${NUMBER}\\b|prologue\\b|epilogue\\b)`, 'i');
const BARE_NUMBER = new RegExp(`^\\s*${NUMBER}\\s*[.:]?\\s*$`, 'i');

export const countWords = (text: string) => text.match(/\S+/g)?.length ?? 0;

export interface TocEntry { label: string; fragment?: string }
export interface Piece {
  title?: string;
  html: string;
  /** Text before the first chapter heading in its file, so the end of the chapter before. */
  continues?: boolean;
}

const plain = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ').trim();

/** Cut a file that holds several chapters. Returns it whole if it doesn't. */
export function splitFile(html: string, toc: TocEntry[] = []): Piece[] {
  const byToc = toc.flatMap(({ label, fragment }) => {
    if (!fragment) return [{ at: 0, title: label }];
    const id = fragment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const at = html.search(new RegExp(`<[^<>]*\\s(?:id|name)=["']${id}["']`));
    return at < 0 ? [] : [{ at, title: label }];
  });
  const isChapter = (t: string) => CHAPTER.test(t) || BARE_NUMBER.test(t);
  const fromToc = cut(html, byToc);
  // Some tables of contents also list the scenes inside a chapter.
  const chapters = byToc.filter((c) => isChapter(c.title)).length;
  if (fromToc.length > 1 && (chapters > 1 || countWords(plain(html)) / fromToc.length >= 1000)) return fromToc;

  const headings = [...html.matchAll(/<(h[1-6]|p|div)\b[^>]*>((?:(?!<\/?(?:p|div|h[1-6])\b)[\s\S]){1,300}?)<\/\1>/gi)].flatMap((m) => {
    const title = plain(m[2]);
    // A line of dots leads to a page number in a printed contents list.
    if (title.length > 80 || /\.{4}|[.!?,;]$/.test(title)) return [];
    const found = CHAPTER.test(title) || /^chapter$/i.test(title) || (/^h/i.test(m[1]) && BARE_NUMBER.test(title));
    return found ? [{ at: m.index, title: openingTitle(html.slice(m.index, m.index + 6000)) ?? title }] : [];
  });
  if (!headings.length) return [{ html }];
  // Some files are cut by size, so one can open in the middle of a chapter and hold others after it.
  const before = html.slice(0, headings[0].at);
  if (countWords(plain(before.replace(/^[\s\S]*?<body[^>]*>/i, ''))) < SCRAP) return cut(html, headings);
  const rest = html.slice(headings[0].at);
  const pieces = cut(rest, headings.map((h) => ({ ...h, at: h.at - headings[0].at })));
  if (!pieces[0].title) pieces[0].title = headings[0].title;
  return [{ html: before, continues: true }, ...pieces];
}

/** Who said the quote above a chapter: "—from 'Manual of Muad'Dib'", or the tail of it, with a quote mark that was never opened. */
export const isAttribution = (t: string) => /^\s*[—–―-]+\s*\p{L}/u.test(t) || /^\s*from\s+[“"‘]/i.test(t) || (/[”]\s*$/.test(t) && !/[“"]/.test(t));

/**
 * A chapter heading set as plain paragraphs, often with the number on its own line:
 * "CHAPTER / 1 / To Keep the Bargain" gives "Chapter 1: To Keep the Bargain".
 */
export function openingTitle(html: string): string | undefined {
  const body = html.replace(/^[\s\S]*?<body[^>]*>/i, '').slice(0, 6000);
  const blocks = body.split(/<\/(?:p|div|h[1-6]|blockquote|li)>/i).map((b) => plain(b.replace(/<br\b[^>]*>/gi, ' '))).filter(Boolean).slice(0, 5);
  const isTitle = (t: string | undefined) => !!t && t.length <= 80 && !isAttribution(t) && !/[.!?,;:]["”’']?$/.test(t);
  let [first, second, third] = blocks;
  if (/^chapter$/i.test(first ?? '') && BARE_NUMBER.test(second ?? '')) [first, second, third] = [`${first} ${second}`, blocks[2], blocks[3]];
  // Two short lines in a row are a poem at the head of the chapter.
  const isNamed = isTitle(second) && !(third && third.length < 60 && !/[.!?]["”’']?$/.test(third));
  if (!first || first.length > 80) return undefined;
  if (!CHAPTER.test(first)) {
    // Just a name in bold over the text: "Embers Falling on Dry Grass".
    // Or in capitals: "TYRION", which has no need of bold.
    if (isTitle(first) && /\p{Lu}{2}/u.test(first) && !/\p{Ll}/u.test(first) && /\p{Ll}.*[.!?,;:]["”’']?$/u.test(second ?? '')) return first;
    const markup = body.slice(0, body.search(/<\/(?:p|div|h[1-6])>/i));
    return isTitle(first) && (second?.length ?? 0) > 120 && /<(b|strong)\b|class="[^"]*(bold|title|head)/i.test(markup) ? first : undefined;
  }
  const named = first.replace(/^(chapter)\s+(\S+)$/i, (_, word: string, n: string) => `${word[0].toUpperCase()}${word.slice(1).toLowerCase()} ${n}`);
  return named !== first || /^(prologue|epilogue|chapter\s+\S+)$/i.test(first) ? (isNamed ? `${named}: ${second}` : named) : first;
}

/**
 * Add the chapter's own name to a title that is only a number, from the lines above the
 * story: "Chapter 1" becomes "Chapter 1: Holden". Verse there is an epigraph, not a name.
 */
export function withName(title: string, text: string): string {
  if (!/^\s*(chapter\s+\S+|prologue|epilogue|interlude)\s*$/i.test(title)) return title;
  const lines = text.slice(0, 3000).split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 6);
  const at = lines.findIndex((l) => l.length < 40 && (CHAPTER.test(l) || /^interlude\b/i.test(l)));
  const [name, story] = [lines[at + 1], lines[at + 2]];
  const isName = at >= 0 && name && name.length <= 60 && /^\p{Lu}/u.test(name) && !/[.!?,;:]["”’']?$/.test(name) && (story?.length ?? 0) > 100;
  return isName ? `${title.trim()}: ${name}` : title;
}

function cut(html: string, cuts: Array<{ at: number; title: string }>): Piece[] {
  const sorted = [...cuts].sort((a, b) => a.at - b.at).filter((c, i, all) => i === 0 || c.at !== all[i - 1].at);
  if (sorted.length < 2) return [{ html }];
  const pieces: Piece[] = sorted.map((c, i) => ({ title: c.title, html: html.slice(c.at, sorted[i + 1]?.at) }));
  if (sorted[0].at > 0) pieces.unshift({ html: html.slice(0, sorted[0].at) });
  const result: Piece[] = [];
  let before = '';
  for (const p of pieces) {
    if (countWords(plain(p.html)) < SCRAP) { before += p.html; continue; }
    result.push({ ...p, html: before + p.html });
    before = '';
  }
  if (!result.length) return [{ html }];
  result[result.length - 1].html += before;
  return result.length > 1 ? result : [{ html }];
}

export interface Section {
  id: string;
  /** Absent when neither the table of contents nor a heading names it. */
  title?: string;
  text: string;
  href: string;
  head?: string;
  continues?: boolean;
  /** Comes after a cover that the table of contents names, so it starts something new. */
  opens?: boolean;
  /** Heading tags in it, and whether each comes before the story starts. */
  headings?: Array<{ level: number; first: boolean }>;
}

const join = (a: Section, b: Section): Section => ({
  ...a, text: `${a.text}\n\n${b.text}`,
  headings: [...(a.headings ?? []), ...(b.headings ?? []).map((h) => ({ ...h, first: false }))],
});

export function headingsIn(html: string): Array<{ level: number; first: boolean }> {
  let words = 0, last = 0;
  return [...html.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].flatMap((m) => {
    if (words < 40) words += countWords(plain(html.slice(last, m.index)));
    last = m.index + m[0].length;
    return plain(m[2]) ? [{ level: Number(m[1]), first: words < 40 }] : [];
  });
}
const fits = (a: Section, b: Section, most = LONG) => countWords(a.text) + countWords(b.text) <= most;
/** "part0007_split_001.html" and "part0007_split_002.html" were one file before a converter cut it. */
const stem = (href: string) => href.match(/^(.*)_split_\d+\.\w+$/)?.[1];

/** Join pieces of one chapter, and cut sections too long to be one. */
export function tidySections(sections: Section[]): Section[] {
  const unnamed = sections.filter((s) => !s.title);
  const lastNamed = sections.reduce((last, s, i) => (s.title ? i : last), -1);
  const mostlyNamed = sections.length - unnamed.length > unnamed.length;
  const lengths = unnamed.map((s) => countWords(s.text)).sort((a, b) => a - b);
  // Page after page as long as a chapter: this book just doesn't name them.
  const areChapters = unnamed.length >= 10 && lengths[lengths.length >> 1] >= 1500;
  const areScraps = unnamed.length >= 20 && lengths[lengths.length >> 1] < PAGE;

  // Some converters name every file in the book this way, which says nothing about chapters.
  const stems = new Map<string, number>();
  for (const s of sections) { const k = stem(s.href); if (k) stems.set(k, (stems.get(k) ?? 0) + 1); }
  const splitFrom = (s: Section) => { const k = stem(s.href); return k && stems.get(k)! <= Math.max(4, sections.length / 4) ? k : undefined; };

  const joined: Section[] = [];
  sections.forEach((s, i) => {
    const last = joined[joined.length - 1];
    const belongs = last && !s.title && !s.opens && (
      s.continues
      || (fits(last, s, HUGE) && splitFrom(s) !== undefined && splitFrom(s) === splitFrom(last))
      // In a book that names its chapters, an unnamed file carries on the chapter before it.
      || (mostlyNamed && !(areChapters && countWords(s.text) >= PAGE) && last.title && !ASIDE.test(last.title) && i < lastNamed && fits(last, s, HUGE))
      || (areScraps && countWords(last.text) < PACK && fits(last, s)));
    if (belongs) joined[joined.length - 1] = join(last, s);
    else joined.push(s);
  });
  return cutOverlong(joined);
}

/** Epic fantasy has real chapters over 20,000 words. Only cut one if it is most of a book, or a big part of it. */
export function cutOverlong(joined: Section[]): Section[] {
  const total = joined.reduce((n, s) => n + countWords(s.text), 0);
  return joined.flatMap((s) => {
    const words = countWords(s.text);
    return words > HUGE || (words > LONG && words > total / 5) ? cutLong(s) : [s];
  });
}

// Never sent to the AI, so there's no need to cut them.
const REFERENCE = /^\s*(index|glossary|notes|bibliography|appendix|appendices)\b/i;
/** Pages around a story. Whatever follows one without a name is something else, such as an untitled prologue. */
const ASIDE = /^\s*(cover|title\s+page|copyright|contents|table\s+of|dedication|epigraph|acknowledge?ments?|dramatis|cast\s+of|maps?\b|praise|also\s+by|about\s+the|(book|part|volume)\s+([ivxlc\d]+|[a-z]+)\b)/i;
const SCENE_BREAK = /^\s*(?:[*#~•⁂—–-]\s*){1,7}$/;

function cutLong(section: Section): Section[] {
  const total = countWords(section.text);
  if (REFERENCE.test(section.title ?? '')) return [section];
  const size = total / Math.round(total / PART);
  // Some files have no blank lines, so fall back to single lines, then sentences.
  let blocks = section.text.split(/\n\s*\n/);
  for (const by of [/\n/, /(?<=[.!?]["”’']?)\s+/]) if (blocks.some((b) => countWords(b) > size / 4)) blocks = blocks.flatMap((b) => (countWords(b) > size / 4 ? b.split(by) : [b]));

  const parts: string[] = [];
  let current: string[] = [], words = 0, left = total;
  for (const block of blocks) {
    const n = countWords(block);
    const enough = words >= size || (words >= size * 0.75 && SCENE_BREAK.test(block));
    if (enough && left >= size * 0.5) {
      parts.push(current.join('\n\n'));
      current = [];
      words = 0;
    }
    current.push(block);
    words += n;
    left -= n;
  }
  parts.push(current.join('\n\n'));
  return parts.map((text, i) => ({
    ...section, text,
    ...(i > 0 && { id: `${section.id}~part${i + 1}`, head: undefined }),
    title: section.title && `${section.title} (${i + 1} of ${parts.length})`,
  }));
}
