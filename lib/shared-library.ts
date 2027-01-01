/** Books other readers have finished and shared, kept in this repository's `books` folder. */

import type { MadeWith } from '@/types';

const REPO = 'alex-potter/cast-atlas';
const BRANCH = 'main';

export interface SharedBook { path: string; /** Changes with the file. */ sha: string; title: string; author: string; downloadUrl: string; madeWith?: MadeWith; /** The books of a series that is shared as one. */ books?: string[]; /** Such as "Fantasy" (books/shelves.json). */ shelf?: string }

/** Made by scripts/library-index.js when the website is built. */
const DETAILS = 'https://alex-potter.github.io/cast-atlas/library.json';

// The address has the version in it, or the service worker would hand out last week's file as the update.
let listing: Promise<SharedBook[]> | undefined;

/** The list is fetched once per visit, unless that failed. */
export function sharedBooks(): Promise<SharedBook[]> {
  // Without the details the list still works; the app just can't tell which book is better.
  const details: Promise<Record<string, MadeWith & { books?: string[]; shelf?: string }>> = listing ? Promise.resolve({}) : fetch(DETAILS).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  listing ??= fetch(`https://api.github.com/repos/${REPO}/git/trees/${BRANCH}?recursive=1`)
    .then((r) => { if (!r.ok) throw new Error('The library couldn’t be loaded. Try again in a moment.'); return r.json(); })
    .then(async (data: { tree: Array<{ path: string; type: string; sha: string }> }) => { const made = await details; return data.tree
      .filter((f) => f.type === 'blob' && /^books\/.+\.(castatlas|bookbuddy|etbook)$/.test(f.path))
      .map(({ path, sha }) => {
        const parts = path.split('/');
        const author = parts.length > 2 ? parts[parts.length - 2] : 'Unknown';
        const file = parts[parts.length - 1].replace(/\.\w+$/, '');
        return { path, sha, author, madeWith: made[path], books: made[path]?.books, shelf: made[path]?.shelf, title: file.replace(` — ${author}`, ''), downloadUrl: `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${path.split('/').map(encodeURIComponent).join('/')}?v=${sha}` };
      }); });
  listing.catch(() => { listing = undefined; });
  return listing;
}

const plain = (s: string) => s.toLowerCase().replace(/^(the|a|an) /, '').replace(/[^\p{L}\p{N}]+/gu, '');
/** The same title, and an author with a name in common: files write "J.R.R. Tolkien" in many ways. */
export function isSameTitle(a: { title: string; author: string }, b: { title: string; author: string }): boolean {
  if (plain(a.title) !== plain(b.title)) return false;
  const words = (s: string): string[] => s.toLowerCase().match(/\p{L}{3,}/gu) ?? [];
  const [x, y] = [words(a.author), words(b.author)];
  return !x.length || !y.length || x.includes('unknown') || y.includes('unknown') || x.some((w) => y.includes(w));
}

/** By title alone, since files write the same author in many ways. A book may be part of a series. */
export const findShared = (title: string, books: SharedBook[]) => books.find((b) => plain(b.title) === plain(title)) ?? books.find((b) => b.books?.some((t) => plain(t) === plain(title)));
export const isShared = (title: string, books: SharedBook[]) => !!findShared(title, books);
