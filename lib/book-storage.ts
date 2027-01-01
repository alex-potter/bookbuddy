/**
 * IndexedDB persistence for book analysis state.
 * Replaces localStorage to avoid silent quota failures that caused data loss
 * when accumulated snapshots exceeded the ~5 MB localStorage limit.
 *
 * A lightweight localStorage index (bookbuddy-index) is maintained for
 * synchronous listing on the "My Books" tab.  Actual state lives in IDB.
 */

import { keepCopy, listCopies, readCopy, removeCopy } from './book-copy';
import { spoilerCeiling } from './reading-place';
import { shareUnchanged } from './share-unchanged';
import type { StoredBookState, SavedBookEntry } from '@/types';

// The app was called BookBuddy. Storage keeps that name everywhere, or readers would lose their books.
const DB_NAME = 'bookbuddy-state';
const DB_VERSION = 2;
const STATE_STORE = 'book-state';
const MAP_STORE = 'map-state'; // held imported map images; no longer used, kept so existing databases still open
const ENTITY_STORE = 'entity-graph';
const INDEX_KEY = 'bookbuddy-index';

function dbKey(title: string, author: string) {
  return `${title}::${author}`;
}

let dbInstance: IDBDatabase | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbInstance) return Promise.resolve(dbInstance);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STATE_STORE)) db.createObjectStore(STATE_STORE);
      if (!db.objectStoreNames.contains(MAP_STORE)) db.createObjectStore(MAP_STORE);
      if (!db.objectStoreNames.contains(ENTITY_STORE)) {
        const store = db.createObjectStore(ENTITY_STORE);
        store.createIndex('containerId', 'containerId', { unique: false });
      }
    };
    req.onsuccess = () => {
      dbInstance = req.result;
      dbInstance.onclose = () => { dbInstance = null; };
      resolve(dbInstance);
    };
    req.onerror = () => reject(req.error);
  });
}

export { ENTITY_STORE };

// ---------------------------------------------------------------------------
// Sync localStorage index  (tiny — just title/author/progress per book)
// ---------------------------------------------------------------------------

function readIndex(): SavedBookEntry[] {
  try {
    const raw = localStorage.getItem(INDEX_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function writeIndex(entries: SavedBookEntry[]) {
  try { localStorage.setItem(INDEX_KEY, JSON.stringify(entries)); } catch { /* index is tiny */ }
}

function updateIndex(title: string, author: string, state: StoredBookState) {
  const { lastAnalyzedIndex, bookMeta, library } = state;
  const entries = readIndex();
  const idx = entries.findIndex((e) => e.title === title && e.author === author);
  const entry: SavedBookEntry = { title, author, lastAnalyzedIndex, chapterCount: bookMeta?.chapters.length, read: spoilerCeiling(state), ...(library && { library }) };
  if (idx >= 0) entries[idx] = entry; else entries.push(entry);
  writeIndex(entries);
}

const LAST_KEY = 'bookbuddy::last-open';

/** The book to reopen when the app starts. `null` when the reader leaves it. */
export function rememberOpenBook(book: { title: string; author: string } | null): void {
  try { if (book) localStorage.setItem(LAST_KEY, JSON.stringify(book)); else localStorage.removeItem(LAST_KEY); } catch { /* only a convenience */ }
}

export function lastOpenBook(): { title: string; author: string } | null {
  try {
    const last = JSON.parse(localStorage.getItem(LAST_KEY) ?? 'null');
    return last && readIndex().some((e) => e.title === last.title && e.author === last.author) ? last : null;
  } catch { return null; }
}

function removeFromIndex(title: string, author: string) {
  writeIndex(readIndex().filter((e) => !(e.title === title && e.author === author)));
}

async function storedKeys(): Promise<string[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STATE_STORE, 'readonly').objectStore(STATE_STORE).getAllKeys();
    req.onsuccess = () => resolve(req.result.filter((k): k is string => typeof k === 'string'));
    req.onerror = () => reject(req.error);
  });
}

const partsOf = (key: string) => { const at = key.lastIndexOf('::'); return at > 0 ? [key.slice(0, at), key.slice(at + 2)] as const : null; };

/** Books the browser has lost come back from their second copy, and those without one get it. */
async function restoreLost(): Promise<void> {
  const [stored, copies] = [new Set(await storedKeys()), new Set(await listCopies())];
  for (const key of copies) {
    const parts = stored.has(key) ? null : partsOf(key), state = parts && await readCopy(key);
    if (parts && state) await saveBookState(...parts, state).catch(() => {});
  }
  // One after another and later on, since the app is just starting.
  const without = [...stored].filter((key) => !copies.has(key));
  if (without.length) setTimeout(async () => {
    for (const key of without) {
      const parts = partsOf(key), state = parts && await loadBookState(...parts).catch(() => null);
      if (state && (await storedKeys()).includes(key)) keepCopy(key, state);
    }
  }, 10_000);
}

/** A book, from its second copy if the browser can't read it any more. */
export async function openBookState(title: string, author: string): Promise<StoredBookState | null> {
  const state = await loadBookState(title, author).catch(() => null);
  if (state) return state;
  const copy = await readCopy(dbKey(title, author));
  if (copy) await saveBookState(title, author, copy).catch(() => {});
  return copy;
}

/**
 * Put back books that are stored but missing from the list. The two are kept apart, and a
 * phone that loses the list would otherwise seem to have lost the books.
 */
export async function restoreIndex(): Promise<number> {
  await restoreLost().catch((err) => console.warn('[storage] Could not look for lost books:', err));
  const listed = new Set(readIndex().map((e) => dbKey(e.title, e.author)));
  const keys = await storedKeys();
  let found = 0;
  for (const key of keys) {
    if (listed.has(key)) continue;
    const at = key.lastIndexOf('::');
    const [title, author] = [key.slice(0, at), key.slice(at + 2)];
    // One that can't be read mustn't keep the others off the list.
    const state = at > 0 ? await loadBookState(title, author).catch(() => null) : null;
    if (!state) continue;
    updateIndex(title, author, state);
    found++;
  }
  return found;
}

/** Synchronous read from the localStorage index — safe to call in render. */
export function listSavedBooks(excludeTitle?: string, excludeAuthor?: string): SavedBookEntry[] {
  return readIndex()
    .filter((e) => !(e.title === excludeTitle && e.author === excludeAuthor))
    .sort((a, b) => b.lastAnalyzedIndex - a.lastAnalyzedIndex);
}

// ---------------------------------------------------------------------------
// Cross-tab sync via BroadcastChannel
// ---------------------------------------------------------------------------

let syncChannel: BroadcastChannel | null = null;
try { syncChannel = new BroadcastChannel('bookbuddy-sync'); } catch { /* SSR / unsupported */ }

// ---------------------------------------------------------------------------
// Book state  (IndexedDB — practically unlimited storage)
// ---------------------------------------------------------------------------

export async function loadBookState(title: string, author: string): Promise<StoredBookState | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STATE_STORE, 'readonly');
    const req = tx.objectStore(STATE_STORE).get(dbKey(title, author));
    req.onsuccess = () => {
      const val = req.result as StoredBookState | undefined;
      if (val && !val.snapshots) val.snapshots = []; // back-compat
      resolve(val ?? null);
    };
    req.onerror = () => reject(req.error);
  });
}

let askedToKeep = false;
/** Ask the browser not to clear the books when it runs short of space. It may say no, and there is nothing to do about that. */
function keepBooks() {
  if (askedToKeep || typeof navigator === 'undefined') return;
  askedToKeep = true;
  void navigator.storage?.persist?.().catch(() => {});
}

export async function saveBookState(title: string, author: string, state: StoredBookState): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    // Strict: written to the disk before it counts as saved, or a phone that dies takes the book with it.
    const tx = db.transaction(STATE_STORE, 'readwrite', { durability: 'strict' });
    tx.objectStore(STATE_STORE).put({ ...state, snapshots: shareUnchanged(state.snapshots ?? []) }, dbKey(title, author));
    tx.oncomplete = () => {
      updateIndex(title, author, state);
      keepBooks();
      keepCopy(dbKey(title, author), state);
      syncChannel?.postMessage({ type: 'state', title, author });
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteBookState(title: string, author: string): Promise<void> {
  const db = await openDB();
  const { deleteChapters } = await import('./chapter-storage');
  await removeCopy(dbKey(title, author));
  return new Promise((resolve, reject) => {
    const tx = db.transaction([STATE_STORE, MAP_STORE, ENTITY_STORE], 'readwrite');
    const containerId = dbKey(title, author);
    tx.objectStore(STATE_STORE).delete(containerId);
    tx.objectStore(MAP_STORE).delete(containerId);

    // Cascade-delete entity-graph records for this container so orphans
    // don't accumulate across delete-and-re-add cycles.
    const entityStore = tx.objectStore(ENTITY_STORE);
    const cursorReq = entityStore.index('containerId').openCursor(IDBKeyRange.only(containerId));
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (cursor) { cursor.delete(); cursor.continue(); }
    };

    tx.oncomplete = () => {
      removeFromIndex(title, author);
      deleteChapters(title, author).catch(() => {});
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

// ---------------------------------------------------------------------------
// Migration from localStorage → IndexedDB  (runs once)
// ---------------------------------------------------------------------------

export async function migrateFromLocalStorage(): Promise<void> {
  if (localStorage.getItem('bookbuddy-migrated') === '1') return;

  // Already have an index built from a prior session — nothing to migrate
  const existingIndex = readIndex();

  // Collect keys to migrate
  const stateKeys: Array<{ key: string; title: string; author: string }> = [];

  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key) continue;
    if (key.startsWith('bookbuddy::') || key.startsWith('ebook-tracker::')) {
      const parts = key.split('::');
      if (parts.length >= 3) stateKeys.push({ key, title: parts[1], author: parts.slice(2).join('::') });
    }
  }

  if (stateKeys.length === 0 && existingIndex.length === 0) {
    localStorage.setItem('bookbuddy-migrated', '1');
    return;
  }

  const db = await openDB();

  // Migrate book state
  for (const { key, title, author } of stateKeys) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const state = JSON.parse(raw) as StoredBookState;
      if (!state.snapshots) state.snapshots = [];
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STATE_STORE, 'readwrite');
        tx.objectStore(STATE_STORE).put(state, dbKey(title, author));
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      updateIndex(title, author, state);
      localStorage.removeItem(key);
    } catch { /* skip corrupted entries */ }
  }

  localStorage.setItem('bookbuddy-migrated', '1');
}

/** Subscribe to cross-tab state changes. Returns a cleanup function. */
export function onCrossTabSync(
  handler: (msg: { type: 'state'; title: string; author: string }) => void,
): () => void {
  // The channel this tab sends on is the only one that doesn't hear this tab. With a second one, every save
  // here looked like another tab's.
  const channel = syncChannel;
  if (!channel) return () => {};
  const listen = (e: MessageEvent) => handler(e.data);
  channel.addEventListener('message', listen);
  return () => channel.removeEventListener('message', listen);
}
