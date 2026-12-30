import 'fake-indexeddb/auto';
import { beforeEach, expect, it, vi } from 'vitest';
import type { StoredBookState } from '@/types';
import { deleteBookState, listSavedBooks, restoreIndex, saveBookState } from '../book-storage';

const store = new Map<string, string>();
beforeEach(() => { vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) }); });
const book = (lastAnalyzedIndex: number) => ({ lastAnalyzedIndex, snapshots: [], result: { characters: [], summary: '' }, bookMeta: { books: [], chapters: [{}, {}, {}] }, container: { books: [], unassignedChapters: [] } }) as unknown as StoredBookState;

it('finds books again when the list of them is lost, but not deleted ones', async () => {
  await saveBookState('Dune: Part 1', 'Frank Herbert', book(2));
  await saveBookState('Emma', 'Jane Austen', book(0));
  await saveBookState('Gone', 'Someone', book(0));
  await deleteBookState('Gone', 'Someone');
  const before = listSavedBooks();
  expect(before).toHaveLength(2);
  expect(await restoreIndex()).toBe(0);
  store.clear();
  expect(listSavedBooks()).toEqual([]);
  expect(await restoreIndex()).toBe(2);
  expect(listSavedBooks()).toEqual(before);
});
