/** A problem report about how a book was read. It holds chapter names and lengths, never the text. */

import { countWords } from './epub-sections';

const REPO = 'https://github.com/alex-potter/cast-atlas/issues/new';
/** Longer addresses are refused by some browsers. */
const MOST = 7000;

export interface Report { title: string; body: string }

export function buildReport(book: { title: string; author: string; chapters: Array<{ title: string; text: string }>; doubts?: string[] }, what: string): Report {
  const lines = book.chapters.map((c, i) => `${i + 1}. ${c.title.replace(/\s+/g, ' ').slice(0, 60)}${c.text ? ` (${countWords(c.text)} words)` : ''}`);
  const head = `${what.trim() || '(no description)'}\n\n**Book:** ${book.title}, by ${book.author}\n**App:** ${process.env.NEXT_PUBLIC_APP_VERSION ?? 'web'}${book.doubts?.length ? `\n**The app's own doubts:** ${book.doubts.join(', ')}` : ''}\n\n**Chapters found:**\n`;
  return { title: `[Problem] ${book.title}`, body: head + lines.join('\n') };
}

/** GitHub's page for a new issue, filled in. A long chapter list loses its middle. */
export function reportUrl({ title, body }: Report): string {
  const url = (text: string) => `${REPO}?${new URLSearchParams({ title, body: text })}`;
  let lines = body.split('\n');
  while (url(lines.join('\n')).length > MOST && lines.length > 12) {
    const middle = Math.floor(lines.length / 2);
    lines = [...lines.slice(0, middle - 2).filter((l) => l !== '…'), '…', ...lines.slice(middle + 2)];
  }
  return url(lines.join('\n')).slice(0, MOST + 500);
}
