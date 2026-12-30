/**
 * npm run eval:books:replay -- <reading.json> <replies.jsonl> <book.json> <out.json>
 * Reads a whole book again with today's rules, from the answers of an earlier reading.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { analyzeChapterClient, reconcileResultClient } from '../../lib/ai-client';
import { byChapter, nextChapter, replayed } from '../replay';

const [readingFile, repliesFile, bookFile, out] = process.argv.slice(2);
Object.assign(globalThis, { window: {}, localStorage: { getItem: () => JSON.stringify({ provider: 'gemini', geminiKey: 'replay' }), setItem() {} } });
const log = console.log;
console.log = console.warn = () => {};

async function main() {
  const { snapshots } = JSON.parse(readFileSync(readingFile, 'utf8')), book = JSON.parse(readFileSync(bookFile, 'utf8'));
  const read = snapshots.filter((s: { events: unknown[] }) => s.events.length);
  // A book that continues another starts from that one's last chapter.
  const before = snapshots.find((s: { events: unknown[] }) => !s.events.length);
  const replies = byChapter(readFileSync(repliesFile, 'utf8').trim().split('\n'), read.map((s: { result: { summary?: string } }) => s.result.summary ?? ''));
  let result = before?.result ?? null;
  const done = [];
  for (const [n, s] of read.entries()) {
    const chapter = book.chapters[s.index], events: unknown[] = [];
    nextChapter(replies[n]);
    result = await analyzeChapterClient(book.title, book.author, chapter, result, (e) => events.push(e), done.slice(-12).map((d) => d.title));
    if (replies[n].some((r) => r.kind === 'tidy')) result = await reconcileResultClient(book.title, book.author, result, chapter.text);
    done.push({ ...s, result, events });
  }
  writeFileSync(out, JSON.stringify({ snapshots: done }));
  log(`${done.length} chapters from ${replayed().played} answers; ${replayed().absent} questions had none; ${replies.filter((r) => !r.length).length} chapters without a recording`);
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
