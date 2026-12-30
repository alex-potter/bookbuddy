import type { EbookChapter, ParsedEbook } from '@/types';
import { checkChapters, type Doubt } from './chapter-check';
import { chapterCandidates, type SourcePage } from './find-chapters';
import { countWords, cutOverlong, headingsIn, isAttribution, openingTitle, splitFile, tidySections, withName, type Section, type TocEntry } from './epub-sections';

// Runs entirely in the browser using JSZip
export async function parseEpub(file: File): Promise<ParsedEbook> {
  try {
    return await readEpub(file);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    // JSZip's own wording for broken archives means nothing to a reader.
    if (/zip|signature|compress|corrupt|crc|unexpected end|end of data/i.test(message)) {
      throw new Error('This EPUB is damaged, so parts of it can’t be read. Try downloading or copying it again.');
    }
    throw err;
  }
}

async function readEpub(file: File): Promise<ParsedEbook> {
  const JSZip = (await import('jszip')).default;
  const buffer = await file.arrayBuffer();
  const zip = await JSZip.loadAsync(buffer);

  // 1. Read container.xml to find the OPF file path
  const containerXml = await zip.file('META-INF/container.xml')?.async('text');
  if (!containerXml) throw new Error('Invalid EPUB: missing META-INF/container.xml');

  const opfMatch = containerXml.match(/full-path="([^"]+)"/);
  if (!opfMatch) throw new Error('Invalid EPUB: cannot find OPF path in container.xml');
  const opfPath = opfMatch[1];
  const opfDir = opfPath.includes('/') ? opfPath.substring(0, opfPath.lastIndexOf('/') + 1) : '';

  // 2. Parse OPF for metadata + manifest + spine
  const opfXml = await zip.file(opfPath)?.async('text');
  if (!opfXml) throw new Error('Invalid EPUB: missing OPF file');

  const titleMatch = opfXml.match(/<dc:title[^>]*>([^<]+)<\/dc:title>/i);
  const authorMatch = opfXml.match(/<dc:creator[^>]*>([^<]+)<\/dc:creator>/i);
  const title = titleMatch?.[1]?.trim() || file.name.replace('.epub', '');
  const author = authorMatch?.[1]?.trim() || 'Unknown Author';

  // Build manifest: id → href
  const manifestItems: Record<string, string> = {};
  for (const match of opfXml.matchAll(/<item\s[^>]*>/gi)) {
    const tag = match[0];
    const id = tag.match(/\bid="([^"]+)"/)?.[1];
    const href = tag.match(/\bhref="([^"]+)"/)?.[1];
    if (id && href) manifestItems[id] = href;
  }

  // Spine: ordered list of idref
  const spineMatches = [...opfXml.matchAll(/<itemref\s[^>]*idref="([^"]+)"[^>]*\/?>/gi)];

  // 3. Build a title map from NCX or EPUB3 nav before processing chapters
  const entriesFor = byPath(await readToc(zip, opfDir, opfXml));

  // 4. Extract chapter text in spine order
  const sections: Section[] = [];
  const pages: SourcePage[] = [];
  // Covers and other pages without text are skipped. A book's contents entry often points to
  // its cover, so remember which file came after each one.
  const after = new Map<string, string>();
  let blank: string[] = [];

  for (const spineMatch of spineMatches) {
    const itemId = spineMatch[1];
    const href = manifestItems[itemId];
    if (!href) continue;

    // Try both with and without the OPF directory prefix
    const candidates = [opfDir + href, href, href.replace(/^.*\//, '')];
    let html: string | null = null;
    for (const path of candidates) {
      const decoded = decodeURIComponent(path);
      const entry = zip.file(path) || zip.file(decoded);
      if (entry) {
        html = (await entry.async('text')).replace(/\r\n?/g, '\n');
        break;
      }
    }
    if (!html) continue;

    const path = pathFrom(opfPath, href);
    pages.push({ id: itemId, html, href: candidates[0] });
    const found = pageSections({ id: itemId, html, href: candidates[0], toc: entriesFor(path) }, blank.some((b) => entriesFor(b)?.length));
    sections.push(...found);
    if (!found.length) blank.push(path);
    else { for (const b of blank) after.set(b, path); blank = []; }
  }

  // 5. Detect omnibus structure (NCX hierarchy or title patterns)
  return assembleBook(title, author, sections, (chapters) => detectOmnibusStructure(zip, opfDir, opfXml, chapters, after), pages);
}

/** One file of a book, or one part of it in formats that keep everything in a single file. */
export interface Page { id: string; html: string; href: string; toc?: TocEntry[] }
type Chapter = EbookChapter & { _href: string; _htmlHead?: string; _headings?: Section['headings'] };
type BookMap = Map<string, { bookIndex: number; bookTitle: string }>;

/** The chapters, or pieces of one, in a page. None if it has no text worth keeping. */
export function pageSections({ id, html, href, toc = [] }: Page, opens = false): Section[] {
  return splitFile(html, toc).flatMap((piece, i, pieces) => {
    const text = extractText(piece.html).trim();
    if (text.length < 100) return []; // skip nav/toc/empty files
    // The table of contents is the most reliable name, then a heading.
    const label = pieces.length > 1 ? piece.title : toc.filter((e) => !isGenericTitle(e.label)).pop()?.label;
    const heading = piece.html.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1];
    return [{
      id: i === 0 ? id : `${id}~${i + 1}`,
      title: piece.continues ? undefined : [label, heading && extractText(heading).replace(/\s+/g, ' ').trim(), openingTitle(piece.html), notProse(extractExtendedHeading(piece.html))].find((t) => t && !isAttribution(t)) || undefined,
      text,
      href,
      head: piece.html.slice(0, 1024),
      headings: headingsIn(piece.html),
      continues: piece.continues,
      opens: i === 0 && opens,
    }];
  });
}

const toChapters = (sections: Section[]): Chapter[] => sections.map((s, order) => {
    // Not "Part N", which looks like the start of a new book.
    const title = s.title ? withName(s.title, s.text) : `Section ${order + 1}`;
    return {
      id: s.id, title, text: s.text, order,
      preview: extractPreview(s.text),
      contentType: detectContentType(title, s.text.length),
      _href: s.href,
      _htmlHead: s.head,
    _headings: s.headings,
    } as Chapter;
});

/**
 * The book's own files and contents list are right most of the time, and then nothing else is
 * tried. When the result looks wrong, find the chapters in other ways and keep the best.
 */
function mostPlausible(given: Chapter[], pages: SourcePage[]): { chapters: Chapter[]; doubts: Doubt[] } {
  const first = checkChapters(given);
  let best = { chapters: given, ...first };
  // Names from the book itself are good evidence, so it takes a clearly better result to replace them.
  const named = given.filter((c) => !/^Section \d+$/.test(c.title)).length / (given.length || 1);
  let toBeat = first.score + 0.05 + 0.15 * named;
  if (first.doubts.length && pages.length) {
    // Headings can lose their spaces ("THEHOPEOFELANTRIS"), so use the book's own spelling of the same name.
    const letters = (text: string) => text.replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();
    const names = new Map(given.map((c) => [letters(c.title), c.title]));
    for (const { sections } of chapterCandidates(pages)) {
      const chapters = toChapters(cutOverlong(sections.map((s) => ({ ...s, text: extractText(s.text).trim(), headings: headingsIn(s.text) })).filter((s) => s.text.length >= 100)));
      for (const c of chapters) c.title = names.get(letters(c.title)) ?? c.title;
      const check = checkChapters(chapters);
      if (check.score > toBeat) { best = { chapters, ...check }; toBeat = check.score; }
    }
  }
  return best;
}

/** Tidy the sections into chapters and sort them into books. Every format ends here. */
export async function assembleBook(
  title: string, author: string, sections: Section[],
  findBooks: (chapters: Chapter[]) => BookMap | Promise<BookMap> = titlePatternDetection,
  /** The files as they came, to look for chapters in another way if these don't look right. */
  pages: SourcePage[] = [],
): Promise<ParsedEbook> {
  const { chapters, doubts } = mostPlausible(toChapters(tidySections(sections)), pages);

  if (chapters.length === 0) {
    throw new Error('No chapters could be found in this book. It may be copy-protected, or have pictures instead of text.');
  }

  const bookMap = await findBooks(chapters);
  const books: string[] = [];
  if (bookMap.size > 0) {
    for (const ch of chapters) {
      const info = bookMap.get(ch.id);
      if (info) {
        ch.bookIndex = info.bookIndex;
        ch.bookTitle = info.bookTitle;
        if (!books[info.bookIndex]) books[info.bookIndex] = info.bookTitle;
      }
    }
    // Fill forward: chapters without an explicit mapping inherit the last seen bookIndex
    let lastBookIndex = 0;
    let lastBookTitle = books[0] ?? '';
    for (const ch of chapters) {
      if (ch.bookIndex !== undefined) {
        lastBookIndex = ch.bookIndex;
        lastBookTitle = ch.bookTitle ?? lastBookTitle;
      } else {
        ch.bookIndex = lastBookIndex;
        ch.bookTitle = lastBookTitle;
      }
    }
  }

  dropFakeBooks(chapters, books);
  splitJoinedBooks(chapters, books, title);
  numberRepeats(chapters);

  // Clean up the internal _href field (_htmlHead is kept for page.tsx to read during saveChapters)
  for (const ch of chapters) { delete (ch as Partial<Chapter>)._href; delete ch._headings; }

  return { title, author, chapters, books: books.length > 0 ? books : [title], ...(doubts.length && { doubts }) };
}

const ENDING = /^\s*(epilogue|afterword|glossary|index|appendix|about\s+the\s+author)/i;
const NOT_STORY = /^\s*(cover|title\s+page|copyright|contents|table\s+of|praise|maps?\b|dedication|epigraph|f\s?oreword|preface|acknowledge?ments?|about\s+the|also\s+by|works\s+by|dramatis|glossary|index|appendix|afterword|epilogue)/i;

/**
 * Some collections name only a few of their books, so one "book" holds two or
 * three. When a story has ended and a whole other one follows, that's the next book.
 */
function splitJoinedBooks(chapters: EbookChapter[], books: string[], title: string): void {
  const isStory = (c: EbookChapter) => !NOT_STORY.test(c.title) && countWords(c.text) > 700;
  const runs: Array<{ title: string; chapters: EbookChapter[]; found?: boolean }> = [];
  const groups = books.length ? books.map((name, i) => ({ name, list: chapters.filter((c) => c.bookIndex === i) })) : [{ name: title, list: chapters }];
  for (const { name, list } of groups) {
    let start = 0, story = 0;
    list.forEach((c, i) => {
      if (isStory(c)) story++;
      if (i < start || story < 5 || !ENDING.test(c.title) || (list[i + 1] && ENDING.test(list[i + 1].title))) return;
      const rest = list.slice(i + 1);
      const next = rest.filter(isStory);
      if (next.length < 5 || next.reduce((n, x) => n + countWords(x.text), 0) < 30_000) return;
      runs.push({ title: name, chapters: list.slice(start, i + 1), found: start > 0 });
      start = i + 1;
      story = 0;
    });
    const last = { title: name, chapters: list.slice(start), found: start > 0 };
    const before = runs[runs.length - 1];
    // The name was attached to the back pages, and the story itself was left with the book before.
    if (before?.found && !list.some(isStory)) { before.title = name; before.found = false; before.chapters.push(...list); } else runs.push(last);
  }
  if (runs.length === groups.length && books.length) return;
  if (runs.length < 2) return;
  books.splice(0, books.length, ...runs.map((r, i) => {
    const part = runs.slice(0, i + 1).filter((x) => x.title === r.title).length;
    return part > 1 ? `${r.title}, part ${part}` : r.title;
  }));
  runs.forEach((r, i) => r.chapters.forEach((c) => { c.bookIndex = i; c.bookTitle = books[i]; }));
}

/** Some books style a chapter's first line like a heading: "He never even saw the spear that impaled his neck." */
const notProse = (title: string) => (/^\p{Ll}|\w{2}[.,;:]["”’']?$/u.test(title) && title.split(/\s+/).length > 5 ? '' : title);

/** Tables of contents often list the title page and "About the Author" next to the books of a series. */
function dropFakeBooks(chapters: EbookChapter[], books: string[]): void {
  if (!books.length) return;
  const sizes = books.map((_, i) => chapters.filter((c) => c.bookIndex === i).reduce((n, c) => n + countWords(c.text), 0));
  const kept = books.map((_, i) => i).filter((i) => sizes[i] >= 3_000 && !NOT_STORY.test(books[i])); // a novella counts
  // One book left is just a book.
  const real = kept.length > 1 ? kept : [];
  for (const ch of chapters) {
    const at = real.indexOf(ch.bookIndex ?? -1);
    if (at >= 0) ch.bookIndex = at;
    else { delete ch.bookIndex; delete ch.bookTitle; }
  }
  books.splice(0, books.length, ...real.map((i) => books[i]));
}

/**
 * Tell apart chapters that share a title, as when each is named after whoever it
 * follows: "Bran I", "Bran II". Each book in an omnibus counts for itself.
 */
export function numberRepeats(chapters: Array<{ title: string; bookIndex?: number }>): void {
  const byTitle = new Map<string, typeof chapters>();
  for (const ch of chapters) {
    const key = `${ch.bookIndex ?? 0}/${ch.title.toLowerCase().trim()}`;
    byTitle.set(key, [...(byTitle.get(key) ?? []), ch]);
  }
  for (const same of byTitle.values()) {
    if (same.length > 1) same.forEach((ch, i) => { ch.title = /\d/.test(ch.title) ? `${ch.title} (${i + 1})` : `${ch.title} ${roman(i + 1)}`; });
  }
}

function roman(n: number): string {
  let result = '';
  for (const [value, letters] of [[100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const) {
    for (; n >= value; n -= value) result += letters;
  }
  return result;
}

// ---- Chapter title extraction from NCX / EPUB3 nav ----

type ZipLike = { file: (name: string) => ({ async: (type: 'text') => Promise<string> } | null) };

/** Where a link in one file of the EPUB leads, as a path from its top. */
function pathFrom(file: string, href: string): string {
  const parts = file.split('/').slice(0, -1);
  let link = href.split('#')[0];
  try { link = decodeURIComponent(link); } catch { /* a stray % */ }
  for (const part of link.split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

/**
 * Look things up by path. Some files link to the wrong folder, so the bare name
 * will do too, unless several files share it, as in a collection of several books.
 */
function byPath<T>(items: Map<string, T>): (path: string) => T | undefined {
  const nameOf = (path: string) => path.split('/').pop()!;
  const byName = new Map<string, T | undefined>();
  for (const [path, item] of items) byName.set(nameOf(path), byName.has(nameOf(path)) ? undefined : item);
  return (path) => items.get(path) ?? byName.get(nameOf(path));
}

/** Entries of the EPUB3 nav, or else the NCX, by the path of the file they point into. */
async function readToc(zip: ZipLike, opfDir: string, opfXml: string): Promise<Map<string, TocEntry[]>> {
  const result = new Map<string, TocEntry[]>();
  const add = (from: string, label: string, src: string) => {
    const [path, fragment] = src.trim().split('#');
    const file = path && pathFrom(from, path);
    if (label && file) result.set(file, [...(result.get(file) ?? []), { label, fragment: fragment || undefined }]);
  };

  const navMatch =
    opfXml.match(/<item[^>]+properties="[^"]*nav[^"]*"[^>]+href="([^"]+)"/i) ||
    opfXml.match(/<item[^>]+href="([^"]+)"[^>]+properties="[^"]*nav[^"]*"/i);
  if (navMatch) {
    const navPath = opfDir + navMatch[1];
    const navHtml = await zip.file(navPath)?.async('text');
    if (navHtml) {
      // Parse <nav epub:type="toc"> … <a href="…">Title</a> …
      const tocSection = navHtml.match(/<nav[^>]*epub:type="toc"[^>]*>([\s\S]*?)<\/nav>/i)?.[1] ?? navHtml;
      for (const m of tocSection.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) add(navPath, extractText(m[2]).trim(), m[1]);
      if (result.size > 0) return result;
    }
  }

  const ncxMatch =
    opfXml.match(/<item[^>]+media-type="application\/x-dtbncx\+xml"[^>]+href="([^"]+)"/i) ||
    opfXml.match(/<item[^>]+href="([^"]+)"[^>]+media-type="application\/x-dtbncx\+xml"/i);
  const ncxXml = ncxMatch && await zip.file(opfDir + ncxMatch[1])?.async('text');
  if (ncxXml) for (const item of parseNcxItems(ncxXml)) add(opfDir + ncxMatch![1], item.label.trim(), item.fragment ? `${item.src}#${item.fragment}` : item.src);
  return result;
}

/** Returns true for generic/useless titles we should skip in favour of HTML heading or Part N. */
function isGenericTitle(title: string): boolean {
  return /^((chapter|part|section|ch\.?|p\.?)\s*\d+|start(\s+(here|reading))?|begin(\s+reading|ning)?|(main\s+)?text|body|content|untitled|\S+\.x?html?)$/i.test(title.trim());
}

const FRONT_MATTER_TITLE_RE = /^\s*(acknowledgements?|acknowledgments?|foreword|fore\s*word|preface|dedication|about\s+the\s+author|author'?s?\s+note|note\s+(from|by)\s+the\s+author|copyright|contents|table\s+of\s+contents|cast\s+of\s+characters|dramatis\s+personae|maps?|epigraph|title\s+page)\s*$/i;

const BACK_MATTER_TITLE_RE = /^\s*(acknowledgements?|acknowledgments?|about\s+the\s+author|author'?s?\s+note|note\s+(from|by)\s+the\s+author|also\s+by|other\s+books|bibliography|glossary|index|appendix|afterword|bonus|excerpt|preview|sneak\s+peek|reading\s+group|book\s+club|discussion\s+questions?)\s*$/i;

export function detectContentType(
  title: string,
  textLength: number,
): 'story' | 'front-matter' | 'back-matter' | 'structural' {
  if (textLength < 50) return 'structural';
  if (FRONT_MATTER_TITLE_RE.test(title)) return 'front-matter';
  if (BACK_MATTER_TITLE_RE.test(title)) return 'back-matter';
  return 'story';
}

// ---- Omnibus detection ----

/** Attempt to detect individual books within an omnibus EPUB.
 *  Returns a map from chapter id → { bookIndex, bookTitle }, or empty map if not an omnibus. */
async function detectOmnibusStructure(
  zip: ZipLike,
  opfDir: string,
  opfXml: string,
  chapters: Array<EbookChapter & { _href: string }>,
  after: Map<string, string>,
): Promise<Map<string, { bookIndex: number; bookTitle: string }>> {
  // Try NCX first (EPUB2)
  const ncxResult = await tryNcxDetection(zip, opfDir, opfXml, chapters, after);
  if (ncxResult.size > 0) return ncxResult;

  // Fall back to chapter title pattern matching
  return titlePatternDetection(chapters);
}

interface NcxNavItem { depth: number; label: string; src: string; fragment?: string }

/** Parse NCX navPoints into a flat list with depth information. */
function parseNcxItems(ncxXml: string): NcxNavItem[] {
  const items: NcxNavItem[] = [];
  let pos = 0;
  let depth = 0;
  let pendingLabel = '';

  while (pos < ncxXml.length) {
    // Find the next relevant tag
    const candidates: Array<{ pos: number; type: string }> = [];
    const openPos = ncxXml.indexOf('<navPoint', pos);
    const closePos = ncxXml.indexOf('</navPoint', pos);
    const labelPos = ncxXml.indexOf('<navLabel', pos);
    const contentPos = ncxXml.indexOf('<content', pos);
    if (openPos >= 0) candidates.push({ pos: openPos, type: 'open' });
    if (closePos >= 0) candidates.push({ pos: closePos, type: 'close' });
    if (labelPos >= 0) candidates.push({ pos: labelPos, type: 'label' });
    if (contentPos >= 0) candidates.push({ pos: contentPos, type: 'content' });
    if (candidates.length === 0) break;
    candidates.sort((a, b) => a.pos - b.pos);
    const next = candidates[0];

    if (next.type === 'open') {
      depth++;
      pos = next.pos + 9;
    } else if (next.type === 'close') {
      depth--;
      pos = next.pos + 10;
    } else if (next.type === 'label') {
      const end = ncxXml.indexOf('</navLabel>', next.pos);
      if (end > 0) {
        const inner = ncxXml.slice(next.pos, end);
        const textMatch = inner.match(/<text[^>]*>([\s\S]*?)<\/text>/i);
        pendingLabel = textMatch ? extractText(textMatch[1]) : '';
        pos = end + 11;
      } else {
        pos = next.pos + 9;
      }
    } else if (next.type === 'content') {
      const tagEnd = ncxXml.indexOf('>', next.pos);
      if (tagEnd > 0) {
        const tag = ncxXml.slice(next.pos, tagEnd + 1);
        const srcMatch = tag.match(/src="([^"#]+)(?:#([^"]*))?/);
        if (srcMatch) {
          items.push({ depth, label: pendingLabel, src: srcMatch[1].trim(), fragment: srcMatch[2] });
          pendingLabel = '';
        }
        pos = tagEnd + 1;
      } else {
        pos = next.pos + 8;
      }
    }
  }
  return items;
}

async function tryNcxDetection(
  zip: ZipLike,
  opfDir: string,
  opfXml: string,
  chapters: Array<EbookChapter & { _href: string }>,
  after: Map<string, string>,
): Promise<Map<string, { bookIndex: number; bookTitle: string }>> {
  const empty = new Map<string, { bookIndex: number; bookTitle: string }>();

  // Find NCX href in manifest
  const ncxMatch =
    opfXml.match(/<item[^>]+media-type="application\/x-dtbncx\+xml"[^>]+href="([^"]+)"/i) ||
    opfXml.match(/<item[^>]+href="([^"]+)"[^>]+media-type="application\/x-dtbncx\+xml"/i);
  if (!ncxMatch) return empty;

  const ncxPath = opfDir + ncxMatch[1];
  const ncxXml = await zip.file(ncxPath)?.async('text');
  if (!ncxXml) return empty;

  const items = parseNcxItems(ncxXml);

  // Check if there are depth-1 entries that act as book headings (they have depth-2 children)
  const depth1Items = items.filter((it) => it.depth === 1);
  const depth2Items = items.filter((it) => it.depth === 2);
  // Require at least 2 top-level groups, each containing at least 2 children
  if (depth1Items.length < 2 || depth2Items.length < depth1Items.length * 2) return empty;

  // A file cut into several chapters is known by its first.
  const ids = new Map<string, string>();
  for (const ch of chapters) if (!ids.has(pathFrom('', ch._href))) ids.set(pathFrom('', ch._href), ch.id);
  for (const [blank, next] of after) if (!ids.has(blank) && ids.has(next)) ids.set(blank, ids.get(next)!);
  const chapterFor = byPath(ids);

  const result = new Map<string, { bookIndex: number; bookTitle: string }>();
  let bookIndex = 0;
  let currentBookTitle = '';
  let currentBookIndex = 0;

  for (const item of items) {
    if (item.depth === 1) {
      currentBookTitle = item.label;
      currentBookIndex = bookIndex++;
      // Map the depth-1 entry's own content file (title page) to this book
      const id = chapterFor(pathFrom(ncxPath, item.src));
      if (id) result.set(id, { bookIndex: currentBookIndex, bookTitle: currentBookTitle });
    } else if (item.depth === 2) {
      const id = chapterFor(pathFrom(ncxPath, item.src));
      if (id) result.set(id, { bookIndex: currentBookIndex, bookTitle: currentBookTitle });
    }
  }

  return result;
}

const BOOK_BOUNDARY_RE =
  /^(Book|Part|Volume|Bk\.?)\s+(One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|\d{1,2}|I{1,3}|IV|VI{0,3}|IX|X{0,2}I{0,3})([\s:—–-]|$)/i;

function titlePatternDetection(
  chapters: Array<EbookChapter & { _href: string }>,
): Map<string, { bookIndex: number; bookTitle: string }> {
  const empty = new Map<string, { bookIndex: number; bookTitle: string }>();
  const boundaries: Array<{ id: string; bookIndex: number; bookTitle: string }> = [];
  let bookIndex = 0;

  for (const ch of chapters) {
    if (BOOK_BOUNDARY_RE.test(ch.title)) {
      boundaries.push({ id: ch.id, bookIndex: bookIndex++, bookTitle: ch.title });
    }
  }

  if (boundaries.length < 2) return empty;

  const result = new Map<string, { bookIndex: number; bookTitle: string }>();
  for (const b of boundaries) result.set(b.id, { bookIndex: b.bookIndex, bookTitle: b.bookTitle });
  return result;
}

const ENTITIES: Record<string, string> = {
  nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", mdash: '—', ndash: '–', hellip: '…', copy: '©', reg: '®', trade: '™',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', laquo: '«', raquo: '»', shy: '', deg: '°', middot: '·',
  aelig: 'æ', AElig: 'Æ', oelig: 'œ', OElig: 'Œ', oslash: 'ø', Oslash: 'Ø', szlig: 'ß', eth: 'ð', thorn: 'þ',
};
const ACCENTS: Record<string, string> = { acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', uml: '\u0308', ring: '\u030a', cedil: '\u0327', caron: '\u030c' };

function decodeEntity(whole: string, name: string): string {
  if (name[0] === '#') {
    const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    if (code === 160) return ' ';
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  }
  if (Object.hasOwn(ENTITIES, name)) return ENTITIES[name];
  // "eacute" is an e with an accent.
  const accent = ACCENTS[name.slice(1)];
  return accent ? (name[0] + accent).normalize('NFC') : whole;
}

export function extractText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, decodeEntity)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Scan the first portion of HTML for heading-like elements beyond h1-h3.
 *  Looks for h4-h6, bold/strong-only paragraphs, and elements with title-like classes. */
export function extractExtendedHeading(html: string): string {
  const head = html.slice(0, 2000);

  // Try h4-h6
  const hMatch = head.match(/<h[4-6][^>]*>([\s\S]*?)<\/h[4-6]>/i);
  if (hMatch) {
    const t = extractText(hMatch[1]).trim();
    if (t.length > 0 && t.length < 100) return t;
  }

  // Look for a <p> or <div> whose only meaningful child is <b>, <strong>, or <em>
  const boldParaRe = /<(?:p|div)[^>]*>\s*<(?:b|strong|em)>([\s\S]*?)<\/(?:b|strong|em)>\s*<\/(?:p|div)>/gi;
  for (const m of head.matchAll(boldParaRe)) {
    const t = extractText(m[1]).trim();
    if (t.length > 0 && t.length < 100) return t;
  }

  // Look for elements with title-like class names
  const classRe = /<(?:p|div|span)[^>]+class="[^"]*(?:title|heading|chapter|ct)[^"]*"[^>]*>([\s\S]*?)<\/(?:p|div|span)>/gi;
  for (const m of head.matchAll(classRe)) {
    const t = extractText(m[1]).trim();
    if (t.length > 0 && t.length < 100 && !isGenericTitle(t)) return t;
  }

  return '';
}

/** Extract a short preview from the chapter's plain text — first non-empty line, capped at 80 chars. */
export function extractPreview(text: string): string {
  const lines = text.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length >= 10) {
      return trimmed.length <= 80 ? trimmed : trimmed.slice(0, 77) + '...';
    }
  }
  return '';
}
