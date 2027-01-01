/** A problem report about how a book was read. It holds chapter names and lengths, never the text. */

import type { LibraryVersion } from '@/types';
import { countWords } from './epub-sections';

/** The most the inbox takes is 20,000 bytes, and some letters need three. */
const MOST = 6000;

export interface Report { title: string; body: string }

export function buildReport(book: { title: string; author: string; chapters: Array<{ title: string; text: string }>; doubts?: string[] }, what: string, { chapter, library }: { /** Where the reader is looking. */ chapter?: string; library?: LibraryVersion } = {}): Report {
  let lines = book.chapters.map((c, i) => `${i + 1}. ${c.title.replace(/\s+/g, ' ').slice(0, 60)}${c.text ? ` (${countWords(c.text)} words)` : ''}`);
  const head = `${what.trim() || '(no description)'}\n\nBook: ${book.title}, by ${book.author}${chapter ? `\nLooking at: ${chapter.replace(/\s+/g, ' ').slice(0, 100)}` : ''}${library ? `\nFrom the library: version ${library.sha.slice(0, 7)}` : ''}\nApp: ${process.env.NEXT_PUBLIC_APP_VERSION ?? 'web'}${book.doubts?.length ? `\nThe app's own doubts: ${book.doubts.join(', ')}` : ''}\n\nChapters found:\n`;
  // A long chapter list loses its middle.
  while (head.length + lines.join('\n').length > MOST && lines.length > 12) {
    const middle = Math.floor(lines.length / 2);
    lines = [...lines.slice(0, middle - 2).filter((l) => l !== '…'), '…', ...lines.slice(middle + 2)];
  }
  return { title: `[Problem] ${book.title}`, body: (head + lines.join('\n')).slice(0, MOST) };
}

/** A book somebody would like to have in the library. The collecting script knows it by how the title starts. */
export function buildRequest(title: string, author: string): Report {
  const line = (s: string) => s.replace(/\s+/g, ' ').trim();
  return { title: `[Book request] ${line(title)}${line(author) ? ` — ${line(author)}` : ''}`, body: `Title: ${line(title)}\nAuthor: ${line(author) || 'not given'}` };
}
