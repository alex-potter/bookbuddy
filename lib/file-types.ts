import { useEffect, useState } from 'react';
import { isAppleTouch } from './pwa/install-prompt';

/**
 * `accept` for file pickers. Android only understands types it knows, and shows
 * an empty picker when asked for ".castatlas", so the Android app allows any file.
 * iPhones likewise gray out types they don't know, such as FB2. What was picked is checked when it is read.
 */
const allowAll = process.env.NEXT_PUBLIC_CAPACITOR === 'true';

/** Books exported from this app. The older two endings are from when it had other names. */
const ENDINGS = ['.castatlas', '.bookbuddy', '.etbook'];
export const BOOK_FILES = ENDINGS.join(',');
export const isBookFile = (name: string) => ENDINGS.some((e) => name.toLowerCase().endsWith(e));

export function useAccept(types: string): string | undefined {
  // The page is built ahead of time, so which phone this is only shows once it runs.
  const [any, setAny] = useState(allowAll);
  useEffect(() => { if (isAppleTouch()) setAny(true); }, []);
  return any ? undefined : types;
}
