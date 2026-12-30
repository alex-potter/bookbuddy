/**
 * Opens a book in any format the app reads. What the file contains decides, not its
 * name, because downloads and other Android apps often get names and types wrong.
 */

import type { ParsedEbook } from '@/types';
import { assembleBook, extractText, pageSections, parseEpub, type Page } from './epub-parser';
import { countWords, type TocEntry } from './epub-sections';
import { isMobi, readMobi } from './mobi';

/** For file pickers and dropped files. */
export const BOOK_TYPES = '.epub,.fb2,.fbz,.zip,.mobi,.azw,.azw3,.prc,.html,.htm,.xhtml,.txt';

const NOT_A_BOOK = 'Cast Atlas can’t read that file. It opens EPUB, Kindle (MOBI, AZW3), FB2, HTML and plain text.';

export async function parseBook(file: File): Promise<ParsedEbook> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const starts = String.fromCharCode(...bytes.subarray(0, 8));
  if (starts.startsWith('PK')) return parseZip(file, bytes);
  if (starts.startsWith('%PDF')) throw new Error('Cast Atlas can’t read PDFs, because they don’t say where chapters and paragraphs start. Try an EPUB of this book.');
  if (isMobi(bytes)) {
    const { title, author, pages } = readMobi(bytes);
    return fromPages(title || nameOf(file).title, author, pages.map((p, i) => ({ ...p, id: `page${i + 1}`, href: `page${i + 1}` })));
  }
  return parseText(bytes, file);
}

async function parseZip(file: File, bytes: Uint8Array): Promise<ParsedEbook> {
  const JSZip = (await import('jszip')).default;
  let inner: string | undefined;
  try {
    const names = Object.values((await JSZip.loadAsync(bytes)).files).filter((f) => !f.dir && !/(^|\/)(__MACOSX|\.)/.test(f.name)).map((f) => f.name);
    if (!names.includes('META-INF/container.xml')) inner = names.find((n) => /\.(fb2|epub|mobi|azw3?|prc|html?|xhtml|txt)$/i.test(n));
    if (inner) {
      const data = await (await JSZip.loadAsync(bytes)).file(inner)!.async('arraybuffer');
      return parseBook(new File([data], inner.split('/').pop()!));
    }
  } catch (err) {
    if (inner) throw err;
  }
  return parseEpub(file); // it also explains damaged files
}

function parseText(bytes: Uint8Array, file: File): Promise<ParsedEbook> {
  // Pictures, music and programs are full of zeros, but so is text in UTF-16, which starts with a mark.
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : undefined;
  if (!bytes.length || (!wide && bytes.subarray(0, 4096).includes(0))) throw new Error(NOT_A_BOOK);
  const text = decode(bytes, wide).replace(/\r\n?/g, '\n');
  const opening = text.slice(0, 3000);
  if (/<FictionBook\b/i.test(opening)) return parseFb2(text, file);
  if (/<(!doctype html|html|head|body)\b/i.test(opening)) return parseHtml(text, file);
  return parsePlain(text, file);
}

/** Older files are often in a regional encoding. FB2 and HTML say which. */
function decode(bytes: Uint8Array, wide?: string): string {
  if (wide) return new TextDecoder(wide).decode(bytes);
  const declared = String.fromCharCode(...bytes.subarray(0, 1024)).match(/(?:encoding|charset)\s*=\s*["']?([\w-]+)/i)?.[1];
  try {
    return new TextDecoder(declared ?? 'utf-8', { fatal: true }).decode(bytes);
  } catch { /* wrong or unknown */ }
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

/** "Dune - Frank Herbert.txt" and "Dune (Frank Herbert).txt" name the author. */
function nameOf(file: File): { title: string; author: string } {
  const name = file.name.replace(/(\.\w{2,5}){1,2}$/, '').replace(/_/g, ' ').trim();
  const m = name.match(/^(.+?)\s*\(([^()]+)\)$/) ?? name.match(/^(.+?) - ([^-]+)$/);
  return m ? { title: m[1].trim(), author: m[2].trim() } : { title: name || 'Untitled book', author: '' };
}

type BookMap = Map<string, { bookIndex: number; bookTitle: string }>;

const fromPages = (title: string, author: string, pages: Page[], books: BookMap = booksInContents(pages)) =>
  assembleBook(title.trim(), author.trim() || 'Unknown Author', pages.flatMap((p) => pageSections(p)),
    // Chapters cut out of a page are named after it.
    books.size ? (chapters) => new Map(chapters.flatMap((c) => { const b = books.get(c.id.split('~')[0]); return b ? [[c.id, b] as const] : []; })) : undefined, pages);

/** A contents list with only a few names, each far from the next, lists the books of a collection. */
function booksInContents(pages: Page[]): BookMap {
  const map: BookMap = new Map();
  const starts = pages.flatMap((p, i) => (p.toc?.length === 1 ? [{ at: i, label: p.toc[0].label }] : []));
  if (starts.length < 2 || pages.length < 20 || pages.some((p) => (p.toc?.length ?? 0) > 1) || starts.length > pages.length / 8) return map;
  starts.forEach((s, bookIndex) => pages.slice(s.at, starts[bookIndex + 1]?.at).forEach((p) => map.set(p.id, { bookIndex, bookTitle: s.label })));
  return map;
}

// ─── FB2 ─────────────────────────────────────────────────────────────────────

interface Fb2Section { title: string; own: string; inside: Fb2Section[] }

/** Sections hold a title and either text or smaller sections: books, parts, chapters, scenes. */
function parseFb2(xml: string, file: File): Promise<ParsedEbook> {
  const info = xml.match(/<title-info\b[^>]*>([\s\S]*?)<\/title-info>/i)?.[1] ?? '';
  const tag = (from: string, name: string) => extractText(from.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i'))?.[1] ?? '');
  const authors = [...info.matchAll(/<author\b[^>]*>([\s\S]*?)<\/author>/gi)]
    .map(([, a]) => ['first-name', 'middle-name', 'last-name'].map((n) => tag(a, n)).filter(Boolean).join(' ') || tag(a, 'nickname'));

  // Other bodies hold footnotes.
  const body = xml.match(/<body\b(?![^>]*\bname=)[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? '';
  const top: Fb2Section = { title: '', own: '', inside: [] };
  const open = [top];
  for (const part of body.split(/(<section\b[^>]*>|<\/section>)/i)) {
    const now = open[open.length - 1];
    if (/^<section\b[^>]*\/>/i.test(part)) continue;
    if (/^<section\b/i.test(part)) { const s = { title: '', own: '', inside: [] }; now.inside.push(s); open.push(s); }
    else if (/^<\/section/i.test(part)) { if (open.length > 1) open.pop(); }
    else now.own += part;
  }

  const pages: Page[] = [];
  const books = new Map<string, { bookIndex: number; bookTitle: string }>();
  const html = (s: Fb2Section): string => fb2Html(s.own) + s.inside.map(html).join('\n');
  const titleOf = (s: Fb2Section) => extractText((s.own.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/<\/p>/gi, ' ')).replace(/\s+/g, ' ');
  const add = (s: Fb2Section, text: string, book?: { bookIndex: number; bookTitle: string }) => {
    const id = `section${pages.length + 1}`, title = titleOf(s);
    pages.push({ id, href: id, html: text, toc: title ? [{ label: title }] : undefined });
    if (book) books.set(id, book);
  };
  // Sections without titles inside a titled one are its scenes, so they stay together.
  const walk = (s: Fb2Section, book?: { bookIndex: number; bookTitle: string }) => {
    if (s !== top && !s.inside.some(titleOf)) return add(s, html(s), book);
    if (extractText(fb2Html(s.own)).length >= 100) add(s, fb2Html(s.own), book);
    for (const x of s.inside) walk(x, book);
  };
  // Like the contents list of an EPUB: groups of chapters at the top are books.
  const groups = top.inside.filter((s) => titleOf(s) && s.inside.filter(titleOf).length >= 2);
  if (groups.length >= 2) {
    let book = { bookIndex: 0, bookTitle: titleOf(groups[0]) };
    for (const s of top.inside) {
      if (groups.includes(s)) book = { bookIndex: groups.indexOf(s), bookTitle: titleOf(s) };
      walk(s, book);
    }
  } else walk(top);
  const named = nameOf(file);
  return fromPages(tag(info, 'book-title') || named.title, authors.filter(Boolean).join(', ') || named.author, pages, books.size ? books : undefined);
}

const fb2Html = (xml: string) => xml
  .replace(/<(image|empty-line)\b[^>]*>/gi, '')
  .replace(/<title\b[^>]*>([\s\S]*?)<\/title>/gi, (_, t: string) => `<h2>${t.replace(/<\/?p\b[^>]*>/gi, ' ')}</h2>\n`)
  .replace(/<(\/?)subtitle\b[^>]*>/gi, '<$1p>').replace(/<(\/?)v\b[^>]*>/gi, '<$1p>')
  .replace(/<(\/?)strong\b[^>]*>/gi, '<$1b>').replace(/<(\/?)emphasis\b[^>]*>/gi, '<$1i>');

// ─── HTML and plain text ─────────────────────────────────────────────────────

function parseHtml(html: string, file: File): Promise<ParsedEbook> {
  const meta = (name: string) => {
    const el = html.match(new RegExp(`<meta\\b[^>]*name=["'](?:dc\\.|dcterms\\.)?${name}["'][^>]*>`, 'i'))?.[0];
    return extractText(el?.match(/content="([^"]*)"|content='([^']*)'/i)?.slice(1).find(Boolean) ?? '');
  };
  const named = nameOf(file);
  const headed = extractText(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').replace(/\s+/g, ' ').replace(/^The Project Gutenberg eBook of |\s*\|\s*Project Gutenberg$/gi, '');
  const by = headed.match(/^(.+?),? by (.+)$/i);
  const body = withoutLicense(html);

  // The links of a contents list lead to the chapters, so use the first link to each place.
  const toc: TocEntry[] = [];
  const seen = new Set<string>();
  const ids = new Set([...body.matchAll(/\s(?:id|name)=["']([^"']+)["']/g)].map((m) => m[1]));
  for (const m of body.matchAll(/<a\b[^>]*\bhref=["']#([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = extractText(m[2]).replace(/\s+/g, ' ');
    if (!/\p{L}{2}|^[IVXLC]+\.?$/u.test(label) || seen.has(m[1]) || !ids.has(m[1])) continue;
    seen.add(m[1]);
    toc.push({ label, fragment: m[1] });
  }
  // Library catalogs write "Doyle, Arthur Conan, 1859-1930".
  const writer = (meta('creator') || meta('author')).replace(/,?\s*\(?\d{4}\??\s*-\s*(\d{4})?\??\)?\s*$/, '').replace(/^([^,]+), ([^,]+)$/, '$2 $1');
  return fromPages(meta('title') || by?.[1] || headed || named.title, writer || by?.[2] || named.author, [{ id: 'page1', href: 'page1', html: body, toc: toc.length > 1 ? toc : undefined }]);
}

const GUTENBERG = /\*\*\*\s*(START|END) OF TH(?:E|IS) PROJECT GUTENBERG[^*]*\*\*\*/gi;

/** Project Gutenberg wraps its books in several pages of license. */
function withoutLicense(text: string): string {
  const marks = [...text.matchAll(GUTENBERG)];
  const start = marks.find((m) => /start/i.test(m[1])), end = marks.find((m) => /end/i.test(m[1]));
  return text.slice(start ? start.index + start[0].length : 0, end?.index);
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };
const romanValue = (s: string) => [...s].reduce((n, c, i, all) => n + (ROMAN[c] < (ROMAN[all[i + 1]] ?? 0) ? -ROMAN[c] : ROMAN[c]), 0);

/**
 * Chapters headed only by a number: "II. THE RED-HEADED LEAGUE", or "II" with the name below.
 * They count up from 1 with a chapter's worth of text after each, which a contents list lacks.
 * "Chapter 2" is found without this.
 */
function numberedHeadings(paragraphs: string[]): Array<{ at: number; label: string }> {
  if (paragraphs.filter((p) => /^chapter\s+\w+/i.test(p) && p.length < 80).length > 2) return [];
  const words = [0];
  for (const p of paragraphs) words.push(words[words.length - 1] + countWords(p));
  const found = paragraphs.flatMap((p, at) => {
    const m = p.length <= 90 && p.match(/^([IVXLC]+|\d{1,3})(?:[.:)]?\s*$|(?:[.:)][ \t]+|[.:)]?[ \t]*\n\s*)(\S[\s\S]*)$)/);
    if (!m) return [];
    return [{ at, n: /\d/.test(m[1]) ? Number(m[1]) : romanValue(m[1]), named: !!m[2] }];
  });
  // Stories with names can have parts with only a number, so each style is counted by itself.
  let best: typeof found = [];
  for (const named of [true, false]) {
    const style = found.filter((f) => f.named === named);
    style.forEach((first, i) => {
      if (first.n !== 1) return;
      const run = [first];
      const rest = style.slice(i + 1);
      rest.forEach((f, k) => {
        const next = run[run.length - 1].n + 1;
        // A misprinted number still counts when the one after it is right.
        if (f.n === next) run.push(f);
        else if (rest[k + 1]?.n === next + 1) run.push({ ...f, n: next });
      });
      const gaps = run.map((f, k) => words[run[k + 1]?.at ?? paragraphs.length] - words[f.at]).sort((a, b) => a - b);
      if (run.length >= 3 && gaps[gaps.length >> 1] >= 500 && run.length > best.length) best = run;
    });
  }
  return best.map(({ at, named }) => {
    const below = paragraphs[at + 1] ?? '';
    const name = !named && below.length <= 80 && !/[.!?,;:]["”’]?$/.test(below) ? ` ${below}` : '';
    return { at, label: `${paragraphs[at]}${name}`.replace(/\s+/g, ' ') };
  });
}

function parsePlain(text: string, file: File): Promise<ParsedEbook> {
  const named = nameOf(file);
  const field = (name: string) => text.slice(0, 3000).match(new RegExp(`^${name}:[ \\t]*(.+)$`, 'im'))?.[1].trim();
  const body = withoutLicense(text).trim();
  if (countWords(body) < 50) throw new Error(NOT_A_BOOK);
  // Paragraphs are set apart by blank lines, unless the file has hardly any and each line is one.
  const gaps = body.match(/\n[ \t]*\n/g)?.length ?? 0, lines = body.match(/\n/g)?.length ?? 0;
  const paragraphs = body.split(gaps * 20 > lines ? /\n[ \t]*\n\s*/ : /\n/).map((p) => p.trim()).filter(Boolean);
  const toHtml = (list: string[]) => list.map((p) => `<p>${escapeHtml(p).replace(/\s*\n\s*/g, ' ')}</p>`).join('\n');
  const headings = numberedHeadings(paragraphs);
  const pages: Page[] = [{ id: 'page1', href: 'page1', html: toHtml(paragraphs.slice(0, headings[0]?.at)) }];
  headings.forEach(({ at, label }, i) => {
    const id = `page${i + 2}`;
    pages.push({ id, href: id, html: toHtml(paragraphs.slice(at, headings[i + 1]?.at)), toc: [{ label }] });
  });
  return fromPages(field('Title') ?? named.title, field('Author') ?? named.author, pages);
}
