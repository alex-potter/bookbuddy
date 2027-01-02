/** Sends finished books and problem reports without an account (`server/library-inbox`). */

import type { BookExport } from '@/types';
import { forFile } from './compact-book';
import type { Report } from './report';

/** Written by scripts/setup-inbox.sh. */
export const INBOX = process.env.NEXT_PUBLIC_LIBRARY_INBOX ?? 'https://cast-atlas-inbox.library-inbox.workers.dev';

const PROBLEMS: Record<number, string> = {
  413: 'This is too large to send.',
  429: 'That was a lot at once. Try again in a minute.',
  503: 'Many are waiting to be looked at right now. Try again in a few days.',
};

async function send(path: string, type: string, body: ArrayBuffer | string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(INBOX + path, { method: 'POST', headers: { 'Content-Type': type }, body });
  } catch {
    throw new Error('That couldn’t be sent. Check your connection, then try again.');
  }
  if (!res.ok) throw new Error(PROBLEMS[res.status] ?? 'That couldn’t be sent. Try again later.');
}

export const sendReport = (report: Report) => send('/report', 'application/json', JSON.stringify(report));

export async function sendToLibrary(book: BookExport): Promise<void> {
  const packed = new Blob([JSON.stringify(forFile(book))]).stream().pipeThrough(new CompressionStream('gzip'));
  // As a whole rather than a stream, so its size is known.
  await send('/', 'application/gzip', await new Response(packed).arrayBuffer());
}
