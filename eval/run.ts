/**
 * Accuracy test. Analyzes labelled chapters with a real model and scores the result.
 *
 *   npm run eval -- --model qwen3.5:4b
 *   GEMINI_API_KEY=... npm run eval -- --provider gemini --book wizard-of-oz
 *   npm run eval -- --model qwen3.5:4b --verify           # with fact checking
 *   npm run eval -- --model qwen3.5:4b --from <file>      # fact-check saved results only
 *   npm run eval -- --rescore eval/results/<file>.json
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Claim } from '../lib/claims';
import type { AnalysisResult } from '../types';
import { scoreChapter, summarize, type BookLabels, type Finding } from './score';

const { values: opts } = parseArgs({
  options: {
    provider: { type: 'string', default: 'ollama' },
    model: { type: 'string' },
    url: { type: 'string', default: 'http://localhost:11434/v1' },
    context: { type: 'string' },
    book: { type: 'string' },
    path: { type: 'string', default: 'server' }, // server = multi-pass route, client = browser/Android
    verify: { type: 'boolean', default: false },
    from: { type: 'string' },
    rescore: { type: 'string' },
    verbose: { type: 'boolean', default: false },
  },
});

interface Run { config: Record<string, unknown>; books: Record<string, Array<{ seconds: number; result: AnalysisResult; claims?: Claim[] }>> }

const root = import.meta.dirname ?? __dirname;
const fixtures = join(root, 'fixtures');
const loadLabels = (book: string): BookLabels => JSON.parse(readFileSync(join(fixtures, book, 'labels.json'), 'utf8'));

async function analyze(labels: BookLabels, index: number, text: string, previous: AnalysisResult | null, saved?: AnalysisResult): Promise<{ result: AnalysisResult; claims?: Claim[] }> {
  const chapter = { title: labels.chapters[index].title, text };
  if (opts.path === 'client' || saved) {
    const settings = JSON.stringify({
      provider: opts.provider, model: opts.model, ollamaUrl: opts.url,
      geminiKey: process.env.GEMINI_API_KEY, anthropicKey: process.env.ANTHROPIC_API_KEY,
      openaiCompatibleUrl: opts.url, openaiCompatibleKey: process.env.OPENAI_COMPATIBLE_KEY,
      verifyFacts: opts.verify,
      ollamaContextLength: opts.context ? Number(opts.context) : undefined,
    });
    Object.assign(globalThis, { window: {}, localStorage: { getItem: () => settings } });
    const { analyzeChapterClient, verifyFactsClient } = await import('../lib/ai-client');
    if (saved) return verifyFactsClient(saved, previous, text);
    return { result: await analyzeChapterClient(labels.title, labels.author, chapter, previous) };
  }
  const { POST } = await import('../app/api/analyze/route');
  const { NextRequest } = await import('next/server');
  const res = await POST(new NextRequest('http://localhost/api/analyze', {
    method: 'POST',
    body: JSON.stringify({
      bookTitle: labels.title, bookAuthor: labels.author, currentChapterTitle: chapter.title,
      ...(previous ? { newChapters: [chapter], previousResult: previous } : { chaptersRead: [chapter] }),
      _provider: opts.provider, _model: opts.model, _ollamaUrl: opts.url, _openaiCompatibleUrl: opts.url,
      _openaiCompatibleKey: process.env.OPENAI_COMPATIBLE_KEY,
      _verifyFacts: opts.verify,
      _ollamaContextLength: opts.context ? Number(opts.context) : undefined,
    }),
  }));
  const body = await res.json();
  if (!res.ok) throw new Error(body.error);
  const { characters, locations, arcs, summary } = body;
  return { result: { characters, locations, arcs, summary }, claims: body._claims };
}

const pct = (n: number) => `${Math.round(n * 100)}%`.padStart(4);

function report(run: Run) {
  const all: Finding[] = [];
  for (const [book, chapters] of Object.entries(run.books)) {
    const labels = loadLabels(book);
    chapters.forEach(({ seconds, result }, i) => {
      const findings = scoreChapter(result, labels, i);
      all.push(...findings);
      const s = summarize(findings);
      console.log(`\n${labels.title} ch ${i + 1}: ${s.right} right, ${s.wrong} wrong, ${s.missed} missed (${Math.round(seconds)}s)`);
      for (const f of findings) if (f.outcome !== 'right') console.log(`  ${f.outcome.padEnd(6)} ${f.category}: ${f.detail}`);
    });
  }
  console.log(`\n${JSON.stringify(run.config)}\n${'category'.padEnd(20)} right wrong missed`);
  for (const category of [...new Set(all.map((f) => f.category))].sort()) {
    const s = summarize(all.filter((f) => f.category === category));
    console.log(`${category.padEnd(20)} ${String(s.right).padStart(5)} ${String(s.wrong).padStart(5)} ${String(s.missed).padStart(6)}`);
  }
  const total = summarize(all);
  console.log(`\nPrecision ${pct(total.precision)} (of what it said, how much was right)\nRecall    ${pct(total.recall)} (of what it should have said, how much it got right)`);
}

async function main() {
  if (opts.rescore) return report(JSON.parse(readFileSync(opts.rescore, 'utf8')));
  if (!opts.model && opts.provider !== 'gemini') throw new Error('Pass --model.');
  if (!opts.verbose) for (const k of ['warn', 'debug'] as const) console[k] = () => {};
  const log = console.log;

  const run: Run = { config: { provider: opts.provider, model: opts.model ?? 'default', path: opts.path, verify: opts.verify, from: opts.from, context: opts.context ?? 'auto' }, books: {} };
  const file = join(root, 'results', `${new Date().toISOString().slice(0, 19).replace(/:/g, '')}-${(opts.model ?? opts.provider)!.replace(/[^\w.-]/g, '_')}-${opts.path}${opts.verify || opts.from ? '-verified' : ''}-${opts.book ?? 'all'}.json`);
  if (!existsSync(join(root, 'results'))) mkdirSync(join(root, 'results'));

  const saved: Run | undefined = opts.from ? JSON.parse(readFileSync(opts.from, 'utf8')) : undefined;
  for (const book of opts.book ? [opts.book] : Object.keys(saved?.books ?? {}).length ? Object.keys(saved!.books) : readdirSync(fixtures)) {
    const labels = loadLabels(book);
    run.books[book] = [];
    let previous: AnalysisResult | null = null;
    for (let i = 0; i < labels.chapters.length; i++) {
      const text = readFileSync(join(fixtures, book, labels.chapters[i].text), 'utf8');
      const start = Date.now();
      if (!opts.verbose) console.log = () => {};
      let claims: Claim[] | undefined;
      try { ({ result: previous, claims } = await analyze(labels, i, text, previous, saved?.books[book][i].result)); } finally { console.log = log; }
      run.books[book].push({ seconds: (Date.now() - start) / 1000, result: previous, claims });
      writeFileSync(file, JSON.stringify(run, null, 1)); // keep progress if a later chapter fails
      log(`${labels.title} ch ${i + 1} done in ${Math.round((Date.now() - start) / 1000)}s`);
    }
  }
  report(run);
  console.log(`\nSaved ${file}`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
