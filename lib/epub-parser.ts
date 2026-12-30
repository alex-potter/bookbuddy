import type { EbookChapter, ParsedEbook } from '@/types';
import { splitFile, tidySections, type Section, type TocEntry } from './epub-sections';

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
  const toc = await readToc(zip, opfDir, opfXml);

  // 4. Extract chapter text in spine order
  const sections: Section[] = [];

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
        html = await entry.async('text');
        break;
      }
    }
    if (!html) continue;

    const entries = toc.get(href.split('/').pop()!) ?? [];
    splitFile(html, entries).forEach((piece, i, pieces) => {
      const text = extractText(piece.html).trim();
      if (text.length < 100) return; // skip nav/toc/empty files
      // The table of contents is the most reliable name, then a heading.
      const label = pieces.length > 1 ? piece.title : entries.filter((e) => !isGenericTitle(e.label)).pop()?.label;
      const heading = piece.html.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1];
      sections.push({
        id: i === 0 ? itemId : `${itemId}~${i + 1}`,
        title: label || (heading && extractText(heading).trim()) || extractExtendedHeading(piece.html) || undefined,
        text,
        href: candidates[0],
        head: piece.html.slice(0, 1024),
      });
    });
  }

  const chapters = tidySections(sections).map((s, order) => {
    // Not "Part N", which looks like the start of a new book.
    const title = s.title ?? `Section ${order + 1}`;
    return {
      id: s.id, title, text: s.text, order,
      preview: extractPreview(s.text),
      contentType: detectContentType(title, s.text.length),
      _href: s.href,
      _htmlHead: s.head,
    } as EbookChapter & { _href: string; _htmlHead?: string };
  });

  if (chapters.length === 0) {
    throw new Error('Could not extract any chapters from this EPUB. The file may be DRM-protected or use an unsupported format.');
  }

  // 5. Detect omnibus structure (NCX hierarchy or title patterns)
  const bookMap = await detectOmnibusStructure(zip, opfDir, opfXml, chapters);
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

  // Clean up the internal _href field (_htmlHead is kept for page.tsx to read during saveChapters)
  for (const ch of chapters) delete (ch as unknown as Record<string, unknown>)._href;

  return { title, author, chapters, books: books.length > 0 ? books : [title] };
}

// ---- Chapter title extraction from NCX / EPUB3 nav ----

type ZipLike = { file: (name: string) => ({ async: (type: 'text') => Promise<string> } | null) };

/** Entries of the EPUB3 nav, or else the NCX, by the name of the file they point into. */
async function readToc(zip: ZipLike, opfDir: string, opfXml: string): Promise<Map<string, TocEntry[]>> {
  const result = new Map<string, TocEntry[]>();
  const add = (label: string, src: string) => {
    const [path, fragment] = src.trim().split('#');
    const file = path.split('/').pop()!;
    if (label && file) result.set(file, [...(result.get(file) ?? []), { label, fragment: fragment || undefined }]);
  };

  const navMatch =
    opfXml.match(/<item[^>]+properties="[^"]*nav[^"]*"[^>]+href="([^"]+)"/i) ||
    opfXml.match(/<item[^>]+href="([^"]+)"[^>]+properties="[^"]*nav[^"]*"/i);
  if (navMatch) {
    const navHtml = await zip.file(opfDir + navMatch[1])?.async('text');
    if (navHtml) {
      // Parse <nav epub:type="toc"> … <a href="…">Title</a> …
      const tocSection = navHtml.match(/<nav[^>]*epub:type="toc"[^>]*>([\s\S]*?)<\/nav>/i)?.[1] ?? navHtml;
      for (const m of tocSection.matchAll(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) add(extractText(m[2]).trim(), m[1]);
      if (result.size > 0) return result;
    }
  }

  const ncxMatch =
    opfXml.match(/<item[^>]+media-type="application\/x-dtbncx\+xml"[^>]+href="([^"]+)"/i) ||
    opfXml.match(/<item[^>]+href="([^"]+)"[^>]+media-type="application\/x-dtbncx\+xml"/i);
  const ncxXml = ncxMatch && await zip.file(opfDir + ncxMatch[1])?.async('text');
  if (ncxXml) for (const item of parseNcxItems(ncxXml)) add(item.label.trim(), item.fragment ? `${item.src}#${item.fragment}` : item.src);
  return result;
}

/** Returns true for generic/useless titles we should skip in favour of HTML heading or Part N. */
function isGenericTitle(title: string): boolean {
  return /^(chapter|part|section|ch\.?|p\.?)\s*\d+$/i.test(title.trim());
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
): Promise<Map<string, { bookIndex: number; bookTitle: string }>> {
  // Try NCX first (EPUB2)
  const ncxResult = await tryNcxDetection(zip, opfDir, opfXml, chapters);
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

  // Build a lookup: basename of src → chapter id
  const hrefToId = new Map<string, string>();
  for (const ch of chapters) {
    const basename = ch._href.split('/').pop()!;
    // A file cut into several chapters is known by its first.
    if (hrefToId.has(basename)) continue;
    hrefToId.set(basename, ch.id);
    hrefToId.set(ch._href, ch.id);
  }

  const result = new Map<string, { bookIndex: number; bookTitle: string }>();
  let bookIndex = 0;
  let currentBookTitle = '';
  let currentBookIndex = 0;

  for (const item of items) {
    if (item.depth === 1) {
      currentBookTitle = item.label;
      currentBookIndex = bookIndex++;
      // Map the depth-1 entry's own content file (title page) to this book
      const id = hrefToId.get(item.src) ?? hrefToId.get(item.src.split('/').pop()!);
      if (id) result.set(id, { bookIndex: currentBookIndex, bookTitle: currentBookTitle });
    } else if (item.depth === 2) {
      const id = hrefToId.get(item.src) ?? hrefToId.get(item.src.split('/').pop()!);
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

export function extractText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/div>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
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
