/**
 * On Android, a second copy of each book outside the browser's database (`BookCopyPlugin.java`). The browser
 * once found its database damaged and threw every book away. The copy has everything but the chapters' text,
 * which the reader can add again from the book's file.
 */

import { Capacitor, registerPlugin } from '@capacitor/core';
import type { StoredBookState } from '@/types';
import { spreadOut, storeOnce } from './compact-book';

interface BookCopyPlugin {
  write(o: { key: string; data: string }): Promise<void>;
  read(o: { key: string }): Promise<{ data?: string }>;
  list(): Promise<{ keys: string[] }>;
  remove(o: { key: string }): Promise<void>;
}
const BookCopy = registerPlugin<BookCopyPlugin>('BookCopy');

const isThere = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('BookCopy') && typeof CompressionStream !== 'undefined';

async function through(bytes: BlobPart, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

export async function pack(state: StoredBookState): Promise<string> {
  const bytes = await through(JSON.stringify(storeOnce(state)), new CompressionStream('gzip'));
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export async function unpack(data: string): Promise<StoredBookState> {
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return spreadOut(JSON.parse(new TextDecoder().decode(await through(bytes, new DecompressionStream('gzip')))) as StoredBookState);
}

/** While chapters are read one after another, a copy every few seconds is enough. */
const PAUSE = 5000;
/** Deleted while its copy was being made. Written after that, the copy would bring the book back. */
const deleted = new Set<string>();
const waiting = new Map<string, { state: StoredBookState; timer: ReturnType<typeof setTimeout> }>();

async function write(key: string): Promise<void> {
  const next = waiting.get(key);
  if (!next) return;
  clearTimeout(next.timer);
  waiting.delete(key);
  try {
    const data = await pack(next.state);
    if (!deleted.has(key)) await BookCopy.write({ key, data });
  } catch (err) {
    console.warn('[copy] No second copy of', key, err);
  }
}

let listens = false;

/** Call after each save. */
export function keepCopy(key: string, state: StoredBookState): void {
  if (!isThere()) return;
  deleted.delete(key);
  const before = waiting.get(key);
  // The first one's time counts, or saving often would put it off for good.
  waiting.set(key, { state, timer: before?.timer ?? setTimeout(() => void write(key), PAUSE) });
  if (listens) return;
  listens = true;
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') for (const k of [...waiting.keys()]) void write(k); });
}

export async function readCopy(key: string): Promise<StoredBookState | null> {
  if (!isThere()) return null;
  try {
    const { data } = await BookCopy.read({ key });
    return data ? await unpack(data) : null;
  } catch { return null; }
}

export async function listCopies(): Promise<string[]> {
  if (!isThere()) return [];
  try { return (await BookCopy.list()).keys; } catch { return []; }
}

export async function removeCopy(key: string): Promise<void> {
  deleted.add(key);
  const next = waiting.get(key);
  if (next) { clearTimeout(next.timer); waiting.delete(key); }
  if (isThere()) await BookCopy.remove({ key }).catch(() => {});
}
