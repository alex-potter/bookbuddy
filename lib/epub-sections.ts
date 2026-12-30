/**
 * Turns an EPUB's files into chapters. Most books have one chapter in each file and
 * pass through unchanged. Others put the whole book in one file, or scatter a chapter
 * over many. The book's own headings decide first, and word counts only after that.
 */

/** Longer than any normal chapter. The Council of Elrond has about 15,000 words. */
export const LONG = 20_000;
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
export interface Piece { title?: string; html: string }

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
    const found = title.length <= 80 && (CHAPTER.test(title) || (/^h/i.test(m[1]) && BARE_NUMBER.test(title)));
    return found ? [{ at: m.index, title }] : [];
  });
  return cut(html, headings);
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
}

const join = (a: Section, b: Section): Section => ({ ...a, text: `${a.text}\n\n${b.text}` });
const fits = (a: Section, b: Section) => countWords(a.text) + countWords(b.text) <= LONG;
/** "part0007_split_001.html" and "part0007_split_002.html" were one file before a converter cut it. */
const stem = (href: string) => href.match(/^(.*)_split_\d+\.\w+$/)?.[1];

/** Join pieces of one chapter, and cut sections too long to be one. */
export function tidySections(sections: Section[]): Section[] {
  const unnamed = sections.filter((s) => !s.title);
  const lastNamed = sections.reduce((last, s, i) => (s.title ? i : last), -1);
  const mostlyNamed = sections.length - unnamed.length > unnamed.length;
  const lengths = unnamed.map((s) => countWords(s.text)).sort((a, b) => a - b);
  const areScraps = unnamed.length >= 20 && lengths[lengths.length >> 1] < PAGE;

  const joined: Section[] = [];
  sections.forEach((s, i) => {
    const last = joined[joined.length - 1];
    const belongs = last && !s.title && fits(last, s) && (
      (stem(s.href) !== undefined && stem(s.href) === stem(last.href))
      // In a book that names its chapters, an unnamed file carries on the chapter before it.
      || (mostlyNamed && last.title && i < lastNamed)
      || (areScraps && countWords(last.text) < PACK));
    if (belongs) joined[joined.length - 1] = join(last, s);
    else joined.push(s);
  });
  return joined.flatMap(cutLong);
}

// Never sent to the AI, so there's no need to cut them.
const REFERENCE = /^\s*(index|glossary|notes|bibliography|appendix|appendices)\b/i;
const SCENE_BREAK = /^\s*(?:[*#~•⁂—–-]\s*){1,7}$/;

function cutLong(section: Section): Section[] {
  const total = countWords(section.text);
  if (total <= LONG || REFERENCE.test(section.title ?? '')) return [section];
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
