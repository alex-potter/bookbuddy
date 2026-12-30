/**
 * Books opened from other Android apps: "Open with BookBuddy" on a file, or
 * Share. MainActivity turns a share into the same kind of request as an open.
 */

import { Capacitor } from '@capacitor/core';

const LAUNCH_SEEN = 'bookbuddy-launch-url';

/** Read a content:// address into a file, or throw a message fit for the reader. */
export async function fetchBook(url: string, get: typeof fetch = fetch): Promise<File> {
  let bytes: ArrayBuffer;
  try {
    const res = await get(Capacitor.convertFileSrc(url));
    if (!res.ok) throw new Error(String(res.status));
    bytes = await res.arrayBuffer();
  } catch {
    throw new Error("BookBuddy couldn't read that file. Try saving it to your phone first, then open it from there.");
  }
  // EPUBs are zip files, which start with "PK". Other apps don't always label files correctly.
  const [a, b] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  if (a !== 0x50 || b !== 0x4b) throw new Error("That file isn't an EPUB.");
  return new File([bytes], 'book.epub', { type: 'application/epub+zip' });
}

/** Call `onOpen` with each address the app is asked to open. Does nothing outside Android. Returns a cleanup function. */
export function listenForBooks(onOpen: (url: string) => void): () => void {
  if (!Capacitor.isNativePlatform()) return () => {};
  let stopped = false;
  let remove = () => {};
  void import('@capacitor/app').then(async ({ App }) => {
    const accept = (url: string) => { if (!stopped && url.startsWith('content://')) onOpen(url); };
    const handle = await App.addListener('appUrlOpen', ({ url }) => accept(url));
    if (stopped) return void handle.remove();
    remove = () => void handle.remove();
    // The request that started the app is reported again after a page reload, so only act on it once.
    const launch = await App.getLaunchUrl();
    if (launch?.url && sessionStorage.getItem(LAUNCH_SEEN) !== launch.url) {
      sessionStorage.setItem(LAUNCH_SEEN, launch.url);
      accept(launch.url);
    }
  });
  return () => { stopped = true; remove(); };
}
