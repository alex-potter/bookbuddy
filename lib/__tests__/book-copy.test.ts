import { beforeEach, expect, it, vi } from 'vitest';
import type { StoredBookState } from '@/types';

const files = new Map<string, string>();
const plugin = {
  write: vi.fn(async ({ key, data }: { key: string; data: string }) => void files.set(key, data)),
  read: async ({ key }: { key: string }) => ({ data: files.get(key) }),
  list: async () => ({ keys: [...files.keys()] }),
  remove: async ({ key }: { key: string }) => void files.delete(key),
};
let native = true;
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native, isPluginAvailable: () => true }, registerPlugin: () => plugin }));
const { keepCopy, listCopies, pack, readCopy, removeCopy, unpack } = await import('../book-copy');

const state = (n: number) => ({ lastAnalyzedIndex: n, snapshots: [{ index: n, result: { characters: [], summary: 'Éowyn “rode” '.repeat(9000) } }] }) as unknown as StoredBookState;
let hide = () => {};
beforeEach(() => { files.clear(); plugin.write.mockClear(); native = true; });
vi.stubGlobal('document', { visibilityState: 'hidden', addEventListener: (_: string, f: () => void) => { hide = f; } });
const settle = () => new Promise((r) => setTimeout(r, 60));

it('packs a book small and gets the same one back', async () => {
  const data = await pack(state(3));
  expect(data.length).toBeLessThan(5000);
  expect(await unpack(data)).toEqual(state(3));
});

it('writes the last of several saves, at once when the app is left', async () => {
  keepCopy('Dune::Herbert', state(1));
  keepCopy('Dune::Herbert', state(2));
  hide();
  await settle();
  expect(plugin.write).toHaveBeenCalledTimes(1);
  expect((await readCopy('Dune::Herbert'))?.lastAnalyzedIndex).toBe(2);
  expect(await listCopies()).toEqual(['Dune::Herbert']);
});

it('never brings back a book that was deleted while its copy was made', async () => {
  keepCopy('Dune::Herbert', state(1));
  hide();
  await removeCopy('Dune::Herbert');
  await settle();
  expect(files.size).toBe(0);
  keepCopy('Dune::Herbert', state(4)); // opened again later
  hide();
  await settle();
  expect(files.size).toBe(1);
});

it('does nothing on the website', async () => {
  native = false;
  keepCopy('Dune::Herbert', state(1));
  expect(await readCopy('Dune::Herbert')).toBeNull();
  expect(await listCopies()).toEqual([]);
});
