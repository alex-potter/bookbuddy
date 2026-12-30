import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ native: true, launch: undefined as string | undefined, listeners: [] as Array<(e: { url: string }) => void> }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => app.native, convertFileSrc: (u: string) => u.replace('content:/', 'https://localhost/_capacitor_content_') } }));
vi.mock('@capacitor/app', () => ({ App: {
  addListener: async (_: string, fn: (e: { url: string }) => void) => { app.listeners.push(fn); return { remove: async () => { app.listeners = app.listeners.filter((l) => l !== fn); } }; },
  getLaunchUrl: async () => (app.launch ? { url: app.launch } : undefined),
} }));
import { fetchBook, listenForBooks } from '../open-with';

const reply = (body: string, status = 200) => (async () => new Response(body, { status })) as unknown as typeof fetch;
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
  const store = new Map<string, string>();
  vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  Object.assign(app, { native: true, launch: undefined, listeners: [] });
});
afterEach(() => vi.unstubAllGlobals());

describe('fetchBook', () => {
  it('reads an EPUB, and explains files it cannot use', async () => {
    expect((await fetchBook('content://x/1', reply('PK\u0003\u0004data'))).name).toBe('book.epub');
    await expect(fetchBook('content://x/1', reply('%PDF-1.7'))).rejects.toThrow("isn't an EPUB");
    await expect(fetchBook('content://x/1', reply(''))).rejects.toThrow("isn't an EPUB");
    await expect(fetchBook('content://x/1', reply('', 404))).rejects.toThrow("couldn't read");
  });
});

describe('listenForBooks', () => {
  it('opens the file that started the app once, even if the page reloads', async () => {
    app.launch = 'content://x/1';
    const opened: string[] = [];
    listenForBooks((u) => opened.push(u))();
    await settle();
    expect(opened).toEqual([]);
    listenForBooks((u) => opened.push(u));
    await settle();
    listenForBooks((u) => opened.push(u));
    await settle();
    expect(opened).toEqual(['content://x/1']);
  });

  it('opens the same file again when asked again, and ignores other links', async () => {
    const opened: string[] = [];
    const stop = listenForBooks((u) => opened.push(u));
    await settle();
    for (const url of ['content://x/1', 'content://x/1', 'https://example.com']) app.listeners.forEach((l) => l({ url }));
    expect(opened).toEqual(['content://x/1', 'content://x/1']);
    stop();
    expect(app.listeners).toEqual([]);
  });

  it('does nothing in a browser', async () => {
    app.native = false;
    listenForBooks(() => {});
    await settle();
    expect(app.listeners).toEqual([]);
  });
});
