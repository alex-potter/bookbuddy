/**
 * How often are chapters found in messy books? Damages clean ones in the ways real files are
 * broken, and compares the result with the chapters they really have. Uses no AI.
 *
 *   npm run eval:chapters                    # totals, for both halves
 *   npm run eval:chapters -- --show          # also what went wrong, for the books to work on
 *   npm run eval:chapters -- --only "no titles" --book tarzan
 */
import { existsSync, readFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { BOOKS, HELD_OUT, WORK_ON } from './books';
import { DAMAGE, pack, readClean, wordsOf } from './damage';

interface Row { repo: string; damage: string; found: number; expected: number; chapters: number; right: number; warned: boolean; note: string }

async function test(repo: string, only?: string): Promise<Row[]> {
  const { parseBook } = await import('../../lib/book-parser');
  const { detectChapterRange } = await import('../../lib/chapter-range');
  const book = await readClean(readFileSync(join(import.meta.dirname ?? __dirname, 'cache', `${repo}.epub`)));
  // A chapter is known by its first words.
  const starts = book.pages.filter((p) => p.story).map((p) => wordsOf(p.body).slice(0, 10).join(' '));
  const rows: Row[] = [];
  for (const [damage, apply] of Object.entries(DAMAGE)) {
    if (only && !damage.includes(only)) continue;
    const parsed = await parseBook(new File([await pack(book.title, apply(book))], 'x.epub'));
    const { start, end, skip } = detectChapterRange(parsed.chapters);
    // A page with hardly any text does no harm.
    const story = parsed.chapters.filter((c, i) => i >= start && i <= end && !skip.includes(i) && c.text.split(/\s+/).length >= 150);
    const openings = story.map((c) => ` ${wordsOf(c.text.slice(0, 1500).replace(/</g, ' ')).slice(0, 60).join(' ')} `);
    const right = openings.filter((o) => starts.some((s) => o.includes(` ${s} `))).length;
    const found = starts.filter((s) => openings.some((o) => o.includes(` ${s} `))).length;
    const warned = !!(parsed as { doubts?: string[] }).doubts?.length;
    const sizes = story.map((c) => c.text.split(/\s+/).length);
    rows.push({ repo, damage, found, expected: starts.length, chapters: story.length, right, warned, note: `${story[0]?.title} … ${story[story.length - 1]?.title} | ${Math.min(...sizes)}–${Math.max(...sizes)} words` });
  }
  return rows;
}

/** Nearly every chapter found, and hardly any that isn't one. */
const good = (r: Row) => r.found >= 0.9 * r.expected && r.right >= 0.9 * r.chapters;

async function main() {
  const { values: opts } = parseArgs({ options: { show: { type: 'boolean' }, only: { type: 'string' }, book: { type: 'string' } } });
  const books = BOOKS.filter((b) => (!opts.book || b.includes(opts.book)) && existsSync(join(import.meta.dirname ?? __dirname, 'cache', `${b}.epub`)));
  if (!books.length) throw new Error('No books yet. Run: npm run eval:chapters:download');
  const waiting = [...books], rows: Row[] = [];
  await Promise.all(Array.from({ length: Math.min(4, cpus().length) }, () => new Promise<void>((done, fail) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { only: opts.only }, execArgv: ['--import', 'tsx'] });
    const next = () => { const b = waiting.shift(); if (b) worker.postMessage(b); else void worker.terminate().then(() => done()); };
    worker.on('message', (r: Row[]) => { rows.push(...r); next(); });
    worker.on('error', fail);
    next();
  })));
  const table = (name: string, set: string[]) => {
    const mine = rows.filter((r) => set.includes(r.repo));
    if (!mine.length) return;
    console.log(`\n${name}: ${new Set(mine.map((r) => r.repo)).size} books\n${''.padEnd(30)}  good   warned when bad   warned when good`);
    for (const d of [...Object.keys(DAMAGE), 'ALL']) {
      const of = mine.filter((r) => d === 'ALL' || r.damage === d), bad = of.filter((r) => !good(r));
      if (of.length) console.log(`${d.padEnd(30)} ${String(Math.round((100 * (of.length - bad.length)) / of.length)).padStart(4)}%   ${String(bad.filter((r) => r.warned).length).padStart(6)} of ${String(bad.length).padEnd(6)} ${String(of.filter((r) => good(r) && r.warned).length).padStart(8)} of ${of.length - bad.length}`);
    }
  };
  table('To work on', WORK_ON);
  table('Held out', HELD_OUT);
  if (opts.show) for (const r of rows.filter((x) => WORK_ON.includes(x.repo) && !good(x)).sort((a, b) => a.damage.localeCompare(b.damage))) console.log(`${r.damage} | ${r.repo.slice(0, 45)} | found ${r.found}/${r.expected}, ${r.right}/${r.chapters} right${r.warned ? ' (warned)' : ''} | ${r.note}`);
}

if (isMainThread) main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
else parentPort!.on('message', async (repo: string) => parentPort!.postMessage(await test(repo, workerData.only)));
