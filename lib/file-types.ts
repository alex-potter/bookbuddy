/**
 * `accept` for file pickers. Android only understands types it knows, and shows
 * an empty picker when asked for ".bookbuddy", so the Android app allows any file.
 * What was picked is checked when it is read.
 */
export const accept = (types: string): string | undefined =>
  process.env.NEXT_PUBLIC_CAPACITOR === 'true' ? undefined : types;
