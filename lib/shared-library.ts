/** Books other readers have finished and shared, kept in this repository's `books` folder. */

const REPO = 'alex-potter/cast-atlas';
const BRANCH = 'main';

export interface SharedBook { path: string; title: string; author: string; downloadUrl: string }

let listing: Promise<SharedBook[]> | undefined;

/** The list is fetched once per visit, unless that failed. */
export function sharedBooks(): Promise<SharedBook[]> {
  listing ??= fetch(`https://api.github.com/repos/${REPO}/git/trees/${BRANCH}?recursive=1`)
    .then((r) => { if (!r.ok) throw new Error('The library couldn’t be loaded. Try again in a moment.'); return r.json(); })
    .then((data: { tree: Array<{ path: string; type: string }> }) => data.tree
      .filter((f) => f.type === 'blob' && /^books\/.+\.(castatlas|bookbuddy|etbook)$/.test(f.path))
      .map(({ path }) => {
        const parts = path.split('/');
        const author = parts.length > 2 ? parts[parts.length - 2] : 'Unknown';
        const file = parts[parts.length - 1].replace(/\.\w+$/, '');
        return { path, author, title: file.replace(` — ${author}`, ''), downloadUrl: `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${path.split('/').map(encodeURIComponent).join('/')}` };
      }));
  listing.catch(() => { listing = undefined; });
  return listing;
}

const plain = (s: string) => s.toLowerCase().replace(/^(the|a|an) /, '').replace(/[^\p{L}\p{N}]+/gu, '');
/** By title alone, since files write the same author in many ways. */
export const isShared = (title: string, books: SharedBook[]) => books.some((b) => plain(b.title) === plain(title));
