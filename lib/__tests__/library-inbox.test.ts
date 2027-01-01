import { gzipSync } from 'node:zlib';
import { buildReport, buildRequest } from '@/lib/report';
import { beforeEach, describe, expect, it } from 'vitest';
import worker, { MAX_BYTES, MAX_WAITING } from '../../server/library-inbox/worker.js';
import { checkSubmission, clean, readReport } from '../../scripts/library-submission.js';

const site = 'https://alex-potter.github.io';
let kept: Map<string, ArrayBuffer>;
let env: Record<string, unknown>;
beforeEach(() => {
  kept = new Map();
  env = {
    INBOX_KEY: 'secret',
    INBOX: {
      list: async ({ prefix = '' }: { prefix?: string }) => ({ keys: [...kept.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }),
      put: async (k: string, v: ArrayBuffer) => void kept.set(k, v),
      get: async (k: string) => kept.get(k) ?? null,
      delete: async (k: string) => void kept.delete(k),
    },
  };
});
const ask = (path: string, init: RequestInit = {}): Promise<Response> => worker.fetch(new Request(`https://inbox.test${path}`, init), env);
const send = (body: Buffer, headers: Record<string, string> = {}) => ask('/', { method: 'POST', body: new Uint8Array(body), headers: { Origin: site, 'Content-Length': String(body.length), ...headers } });

const report = (body: string) => ask('/report', { method: 'POST', body, headers: { Origin: site, 'Content-Length': String(body.length) } });

describe('a report', () => {
  it('can’t mention people or leave its box', () => {
    const r = readReport(Buffer.from(JSON.stringify({ title: '[Problem] @alex', body: 'a\n```\n@alex' })));
    expect(r.title).toBe('[Problem] alex');
    expect(r.body).toBe('````text\na\n```\n@alex\n````');
  });
  it('fits in the inbox, however long the book', () => {
    const chapters = Array.from({ length: 900 }, () => ({ title: '第'.repeat(80), text: 'a b' }));
    const sent = JSON.stringify(buildReport({ title: 'T', author: 'A', chapters }, 'Wrong'));
    expect(new TextEncoder().encode(sent).length).toBeLessThan(20_000);
  });
});

it('a book request says which book, on one line', () => {
  expect(buildRequest(' The  Blade\nItself ', 'Joe Abercrombie').title).toBe('[Book request] The Blade Itself — Joe Abercrombie');
  expect(readReport(Buffer.from(JSON.stringify(buildRequest('Dune', '')))).title).toBe('[Book request] Dune');
});

describe('the inbox', () => {
  it('keeps a book until it is collected', async () => {
    const file = gzipSync('{}');
    const res = await send(file);
    expect([res.status, res.headers.get('Access-Control-Allow-Origin')]).toEqual([201, site]);
    const auth = { headers: { Authorization: 'Bearer secret' } };
    const { ids } = await (await ask('/inbox', auth)).json();
    const at = `/inbox/${encodeURIComponent(ids[0])}`;
    expect(Buffer.from(await (await ask(at, auth)).arrayBuffer()).equals(file)).toBe(true);
    await ask(at, { ...auth, method: 'DELETE' });
    expect(kept.size).toBe(0);
  });
  it('lets only the workflow read it', async () => {
    expect((await ask('/inbox')).status).toBe(401);
    expect((await ask('/inbox', { headers: { Authorization: 'Bearer wrong' } })).status).toBe(401);
    env.INBOX_KEY = undefined;
    expect((await ask('/inbox', { headers: { Authorization: 'Bearer undefined' } })).status).toBe(401);
  });
  it('refuses what isn’t a book from the app', async () => {
    expect((await send(Buffer.from('hello'))).status).toBe(400);
    expect((await send(gzipSync('{}'), { Origin: 'https://example.com' })).status).toBe(403);
    expect((await send(gzipSync('{}'), { 'Content-Length': String(MAX_BYTES + 1) })).status).toBe(413);
    env.RATE = { limit: async () => ({ success: false }) };
    expect((await send(gzipSync('{}'))).status).toBe(429);
  });
  it('stops when it is full', async () => {
    for (let i = 0; i < MAX_WAITING; i++) kept.set(`book-${i}`, new ArrayBuffer(1));
    expect((await send(gzipSync('{}'))).status).toBe(503);
    expect((await report('{"title":"a","body":"b"}')).status).toBe(201);
  });
  it('takes short reports', async () => {
    expect((await report('{"title":"a","body":"b"}')).status).toBe(201);
    expect([...kept.keys()][0]).toMatch(/^report-/);
    expect((await report('hello')).status).toBe(400);
    expect((await report(`{"body":"${'x'.repeat(30_000)}"}`)).status).toBe(413);
  });
});

describe('a submitted book', () => {
  const result = { characters: [], locations: [], summary: 'So it goes.' };
  const book = (more = {}) => ({
    version: 3, title: 'Dune', author: 'F. Herbert', result, snapshots: [{ index: 0, result }], bookMeta: { chapters: [{ id: 'a', title: 'One', order: 0 }] },
    container: { books: [{ title: 'Dune', chapterStart: 0, chapterEnd: 0, excludedChapters: [] }] }, ...more,
  });
  const check = (b: object, library: object[] = []) => checkSubmission(gzipSync(JSON.stringify(b)), library);
  it('goes beside the others, or in place of the same book', () => {
    expect(check(book()).target).toBe('books/F. Herbert/Dune — F. Herbert.castatlas');
    const before = { path: 'books/x', title: 'Dune', author: 'Frank Herbert', books: ['Dune'], madeWith: { chapters: 2 } };
    expect(check(book(), [before])).toMatchObject({ target: 'books/x', book: { author: 'Frank Herbert' }, warnings: [expect.stringMatching(/fewer/)] });
  });
  it('says what an improvement changes', () => {
    const at = (place: string) => ({ ...result, characters: [{ name: 'Paul', currentLocation: place, status: 'alive' }] });
    const mine = book({ result: at('Sietch'), snapshots: [{ index: 0, result: at('Sietch') }], note: 'He left @alex', basedOn: { path: 'books/x', sha: 'old' } });
    const before = { path: 'books/x', title: 'Dune', author: 'Frank Herbert', books: ['Dune'], sha: 'old', madeWith: { chapters: 1 }, load: () => book({ snapshots: [{ index: 0, result: at('Arrakeen') }] }) };
    const checked = check(mine, [before]);
    expect(checked).toMatchObject({ draft: false, note: 'He left @alex', changes: ['- `One`: `Paul`: `Arrakeen` → `Sietch`'] });
    expect(checked.book).not.toHaveProperty('note');
    expect(check(mine, [{ ...before, sha: 'new' }])).toMatchObject({ draft: true, warnings: [expect.stringMatching(/older version/)] });
    expect(() => check(mine, [{ ...before, load: () => mine }])).toThrow(/exactly this/);
  });
  it('can’t leave its folder', () => {
    expect(clean('../../.github/workflows')).toBe('github workflows');
    expect(check(book({ author: '../../x', title: 'a/../b' })).target).toBe('books/x/a .. b — x.castatlas');
    expect(() => check(book({ author: '../..' }))).toThrow(/author/);
  });
  it('holds none of the book’s text', () => {
    expect(() => check(book({ snapshots: [{ index: 0, result: { ...result, locations: [{ name: 'x', parentQuote: 'He went in.' }] } }] }))).toThrow(/quotes/);
    expect(() => check(book({ result: { ...result, summary: 'x'.repeat(5000) } }))).toThrow(/5000/);
  });
  it('has to be a whole book file', () => {
    expect(() => checkSubmission(Buffer.from('<html>'), [])).toThrow(/JSON/);
    expect(() => check(book({ snapshots: [{ index: 7, result }] }))).toThrow(/fit/);
    expect(() => check(book({ title: '' }))).toThrow(/title/);
  });
});
