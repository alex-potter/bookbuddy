/** Sends a finished book to the library without an account (`server/library-inbox`). */

import type { BookExport } from '@/types';

/** Written by scripts/setup-inbox.sh. */
export const INBOX = process.env.NEXT_PUBLIC_LIBRARY_INBOX ?? 'https://cast-atlas-inbox.library-inbox.workers.dev';

const PROBLEMS: Record<number, string> = {
  413: 'This book is too large to send.',
  429: 'That was a lot of books at once. Try again in a minute.',
  503: 'Many books are waiting to be checked right now. Try again in a few days.',
};

export async function sendToLibrary(book: BookExport): Promise<void> {
  const packed = new Blob([JSON.stringify(book)]).stream().pipeThrough(new CompressionStream('gzip'));
  // As a whole rather than a stream, so its size is known.
  const body = await new Response(packed).arrayBuffer();
  let res: Response;
  try {
    res = await fetch(INBOX, { method: 'POST', headers: { 'Content-Type': 'application/gzip' }, body });
  } catch {
    throw new Error('The library can’t be reached. Check your connection, then try again.');
  }
  if (!res.ok) throw new Error(PROBLEMS[res.status] ?? 'The library didn’t accept the book. Try again later.');
}
