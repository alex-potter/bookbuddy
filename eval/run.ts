/**
 * Accuracy test. Analyzes labelled chapters with a real model and scores the result.
 *
 *   npm run eval -- --model qwen3.5:4b
 *   npm run eval -- --provider gemini --book wizard-of-oz # key from .env.local
 *   npm run eval -- --model qwen3.5:4b --verify           # with fact checking
 *   npm run eval -- --model qwen3.5:4b --from <file>      # fact-check saved results only
 *   npm run eval -- --replay eval/results/<file>.json     # today's rules on the answers of an earlier run, no requests
 *   npm run eval -- --rescore eval/results/<file>.json    # repeat --rescore to score several files together
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import type { Claim } from '../lib/claims';
import type { AnalysisResult } from '../types';
import { nextChapter, replayed, type Reply } from './replay';
import { scoreChapter, summarize, TREE_CATEGORIES, type BookLabels, type Finding } from './score';

const { values: opts } = parseArgs({
  options: {
    provider: { type: 'string', default: 'ollama' },
    model: { type: 'string' },
    url: { type: 'string', default: 'http://localhost:11434/v1' },
    context: { type: 'string' },
    book: { type: 'string' },
    verify: { type: 'boolean', default: false },
    from: { type: 'string' },
    replay: { type: 'string', multiple: true },
    rescore: { type: 'string', multiple: true },
    verbose: { type: 'boolean', default: false },
  },
});

interface Run { config: Record<string, unknown>; books: Record<string, Array<{ seconds: number; result: AnalysisResult; claims?: Claim[]; replies?: Reply[] }>> }

const root = import.meta.dirname ?? __dirname;
const fixtures = join(root, 'fixtures');
const loadLabels = (book: string): BookLabels => JSON.parse(readFileSync(join(fixtures, book, 'labels.json'), 'utf8'));

async function analyze(labels: BookLabels, index: number, text: string, previous: AnalysisResult | null, saved?: AnalysisResult): Promise<{ result: AnalysisResult; claims?: Claim[] }> {
  const chapter = { title: labels.chapters[index].title, text };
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
  const total = summarize(all.filter((f) => !TREE_CATEGORIES.includes(f.category)));
  console.log(`\nPrecision ${pct(total.precision)} (of what it said, how much was right)\nRecall    ${pct(total.recall)} (of what it should have said, how much it got right)\n(${TREE_CATEGORIES.join(', ')} are not part of these totals)`);
}

async function main() {
  if (opts.rescore) {
    // Books run in parallel are saved in separate files; several can be scored as one.
    const runs = opts.rescore.map((f): Run => JSON.parse(readFileSync(f, 'utf8')));
    return report({ config: runs[0].config, books: Object.assign({}, ...runs.map((r) => r.books)) });
  }
  const recorded: Run['books'] | undefined = opts.replay && Object.assign({}, ...opts.replay.map((f) => (JSON.parse(readFileSync(f, 'utf8')) as Run).books));
  if (recorded) { opts.provider = 'gemini'; process.env.GEMINI_API_KEY ??= 'replay'; }
  if (!opts.model && opts.provider !== 'gemini') throw new Error('Pass --model.');
  if (!opts.verbose) for (const k of ['warn', 'debug'] as const) console[k] = () => {};
  const log = console.log;

  const run: Run = { config: { provider: opts.provider, model: opts.model ?? 'default', verify: opts.verify, from: opts.from, context: opts.context ?? 'auto' }, books: {} };
  const file = join(root, 'results', `${new Date().toISOString().slice(0, 19).replace(/:/g, '')}-${(opts.model ?? opts.provider)!.replace(/[^\w.-]/g, '_')}${opts.verify || opts.from ? '-verified' : ''}-${opts.book ?? 'all'}.json`);
  if (!existsSync(join(root, 'results'))) mkdirSync(join(root, 'results'));

  const saved: Run | undefined = opts.from ? JSON.parse(readFileSync(opts.from, 'utf8')) : undefined;
  for (const book of opts.book ? [opts.book] : recorded ? Object.keys(recorded) : Object.keys(saved?.books ?? {}).length ? Object.keys(saved!.books) : readdirSync(fixtures)) {
    const labels = loadLabels(book);
    run.books[book] = [];
    let previous: AnalysisResult | null = null;
    for (let i = 0; i < labels.chapters.length; i++) {
      const text = readFileSync(join(fixtures, book, labels.chapters[i].text), 'utf8');
      const start = Date.now();
      if (!opts.verbose) console.log = () => {};
      let claims: Claim[] | undefined;
      nextChapter(recorded?.[book][i].replies);
      try { ({ result: previous, claims } = await analyze(labels, i, text, previous, saved?.books[book][i].result)); } finally { console.log = log; }
      run.books[book].push({ seconds: (Date.now() - start) / 1000, result: previous, claims, replies: recorded ? undefined : nextChapter() });
      if (!recorded) writeFileSync(file, JSON.stringify(run, null, 1)); // keep progress if a later chapter fails
      if (!recorded) log(`${labels.title} ch ${i + 1} done in ${Math.round((Date.now() - start) / 1000)}s`);
    }
  }
  report(run);
  console.log(recorded ? `\nReplayed ${replayed().played} answers; ${replayed().absent} questions had none` : `\nSaved ${file}`);
}

main().then(() => process.exit(0), (err) => { console.error(err); process.exit(1); });
