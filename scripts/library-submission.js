/**
 * Turns books that readers shared into pull requests, and their problem reports into issues. Anybody can send anything, so nothing in a file is trusted:
 * not its size, its names (they become paths), nor that it holds no text of the book. A person merges.
 *
 *   node scripts/library-submission.js --inbox            collect from the inbox (LIBRARY_INBOX, LIBRARY_INBOX_KEY)
 *   node scripts/library-submission.js --inbox --check    only say what would happen
 *   node scripts/library-submission.js <file>             check one file
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
/** Assigned to everything, so GitHub tells them. */
const OWNER = 'alex-potter';
const MAX_UNPACKED = 80 * 1024 * 1024;
/** More wait for the next run, so nobody can flood the repository. */
const MAX_PER_RUN = 5;
/** Longer than anything the analysis writes, and shorter than a page of a book. */
const MAX_TEXT = 3000;
/** Fields that quote the book. The app takes them out (lib/share-book.ts). */
const QUOTES = ['parentQuote', 'textAnchor', 'preview', 'text', 'htmlHead'];

const plain = (s) => s.toLowerCase().replace(/^(the|a|an) /, '').replace(/[^\p{L}\p{N}]+/gu, '');
const words = (s) => s.toLowerCase().match(/\p{L}{3,}/gu) ?? [];
/** One line, and nothing that means something in a path. */
const clean = (s) => s.replace(/[\p{C}\\/:*?"<>|]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[. ]+/, '').trim();
/** For Markdown, where a name could otherwise hold links or mention people. */
const quoted = (s) => `\`${String(s).replace(/[`\p{C}]/gu, '').slice(0, 200)}\``;

/** What the library has: its files with their titles, authors and, for series, their books. */
function readLibrary(root = ROOT) {
  const books = path.join(root, 'books');
  return fs.readdirSync(books, { recursive: true }).map(String).filter((f) => /\.castatlas$/.test(f)).map((f) => {
    const { title, author, container, madeWith } = JSON.parse(fs.readFileSync(path.join(books, f), 'utf8'));
    return { path: `books/${f.split(path.sep).join('/')}`, title, author, madeWith, books: (container?.books ?? []).filter((b) => !b.excluded).map((b) => b.title) };
  });
}

/** Checks a file. Throws with the reason if it can't go in the library. */
function checkSubmission(bytes, library) {
  let raw;
  try { raw = bytes[0] === 0x1f && bytes[1] === 0x8b ? zlib.gunzipSync(bytes, { maxOutputLength: MAX_UNPACKED }) : bytes; } catch { throw new Error('it can’t be unpacked, or is too large'); }
  if (raw.length > MAX_UNPACKED) throw new Error('it is too large');
  let book;
  try { book = JSON.parse(raw.toString('utf8')); } catch { throw new Error('it isn’t valid JSON'); }

  const need = (ok, what) => { if (!ok) throw new Error(what); };
  need(book && book.version === 3, 'it isn’t a version 3 book file');
  for (const field of ['title', 'author']) {
    need(typeof book[field] === 'string' && book[field].length <= 150, `its ${field} is missing or too long`);
    book[field] = clean(book[field]);
    need(book[field], `its ${field} is empty`);
  }
  const chapters = book.bookMeta?.chapters;
  need(Array.isArray(chapters) && chapters.length, 'it has no chapters');
  need(Array.isArray(book.container?.books) && book.container.books.length, 'it has no list of books');
  need(Array.isArray(book.snapshots) && book.snapshots.length, 'nothing in it was analyzed');
  for (const r of [book.result, ...book.snapshots.map((s) => s?.result)]) need(Array.isArray(r?.characters) && typeof r.summary === 'string', 'an analysis in it is broken');
  const indexes = new Set(book.snapshots.map((s) => s.index));
  need([...indexes].every((i) => Number.isInteger(i) && i >= 0 && i < chapters.length), 'its chapters don’t fit its analysis');

  (function walk(value, key) {
    if (typeof value === 'string') need(value.length <= MAX_TEXT, `“${key}” is ${value.length} characters long, which may be text of the book`);
    else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) {
      need(Array.isArray(value) || !QUOTES.includes(k) || !v, `it has “${k}”, which quotes the book`);
      walk(v, Array.isArray(value) ? key : k);
    }
  })(book, 'file');

  const warnings = [];
  const story = book.container.books.filter((b) => !b.excluded).flatMap((b) => chapters.map((_, i) => i).filter((i) => i >= b.chapterStart && i <= b.chapterEnd && !(b.excludedChapters ?? []).includes(i)));
  const missing = story.filter((i) => !indexes.has(i)).length;
  if (missing) warnings.push(`${missing} of ${story.length} chapters aren’t analyzed.`);

  // Files write an author in many ways, and a second spelling mustn't make a second entry.
  const before = library.find((b) => plain(b.title) === plain(book.title) && words(b.author).some((w) => words(book.author).includes(w)));
  if (!before) warnings.push('After merging, put its title on a shelf in `books/shelves.json`.');
  if (before) {
    Object.assign(book, { title: before.title, author: before.author });
    if (book.snapshots.length < (before.madeWith?.chapters ?? 0)) warnings.push('It has fewer chapters than the one in the library.');
  } else {
    const series = library.find((b) => b.books.length > 1 && b.books.some((t) => plain(t) === plain(book.title)));
    if (series) warnings.push(`The library has this book as part of ${quoted(series.title)}. Merging makes a second entry.`);
  }
  return { book, target: before?.path ?? `books/${book.author}/${book.title} — ${book.author}.castatlas`, before, warnings };
}

const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
const made = (m) => (m ? quoted(`${m.model ?? 'unknown model'}, ${m.chapters} chapters, ${m.to ?? 'no date'}`) : 'unknown');

/** Opens a pull request, or returns null if the library has exactly this already. */
function openPullRequest({ book, target, before, warnings }, id) {
  const branch = `library/${plain(book.title).replace(/[^a-z0-9]/g, '').slice(0, 40) || 'book'}-${id}`;
  run('git', 'checkout', '-q', '-B', branch, 'origin/main');
  const file = path.join(ROOT, target);
  if (!file.startsWith(path.join(ROOT, 'books') + path.sep)) throw new Error('its name isn’t allowed');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(book));
  run('git', 'add', '--', target);
  if (!run('git', 'status', '--porcelain', '--', target)) return null;
  const title = `[Library] ${before ? 'Update' : 'Add'} ${book.title} by ${book.author}`;
  run('git', '-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit', '-q', '-m', title);
  run('git', 'push', '-q', '--force', 'origin', branch);
  const body = [
    `- **Title:** ${quoted(book.title)}`, `- **Author:** ${quoted(book.author)}`, `- **File:** ${quoted(target)}`,
    `- **Made with:** ${made(book.madeWith)}`, ...(before ? [`- **Now in the library:** ${made(before.madeWith)}`] : []),
    ...warnings.map((w) => `\n> **Check:** ${w}`), '', 'Sent from the app by a reader. Merging publishes it.',
  ].join('\n');
  return run('gh', 'pr', 'create', '--title', title, '--body', body, '--head', branch, '--base', 'main', '--assignee', OWNER);
}

/** A report, as text that can't hold links or mention people. */
function readReport(bytes) {
  const { title, body } = JSON.parse(bytes.toString('utf8'));
  if (typeof title !== 'string' || typeof body !== 'string' || !body.trim()) throw new Error('it isn’t a report');
  const fence = '`'.repeat(Math.max(3, ...[...body.matchAll(/`+/g)].map((m) => m[0].length + 1)));
  return { title: clean(title).replace(/@/g, '').slice(0, 150) || 'Problem', body: `${fence}text\n${body.slice(0, 20000)}\n${fence}` };
}

const REQUEST = '[Book request] ';
/** The title alone: the author is written in many ways, or left out. */
const wanted = (title) => plain(title.slice(REQUEST.length).split(' — ')[0]);

/** Opens an issue. A book that was asked for before gets a comment, so the most wanted have the most. */
function openIssue({ title, body }) {
  if (!title.startsWith(REQUEST)) return run('gh', 'issue', 'create', '--title', title, '--body', body, '--assignee', OWNER);
  const open = JSON.parse(run('gh', 'issue', 'list', '--label', 'book request', '--state', 'open', '--limit', '500', '--json', 'number,title'));
  const same = open.find((i) => i.title.startsWith(REQUEST) && wanted(i.title) === wanted(title));
  if (same) return run('gh', 'issue', 'comment', String(same.number), '--body', `Another reader asked for this.\n\n${body}`);
  return run('gh', 'issue', 'create', '--title', title, '--body', body, '--label', 'book request', '--assignee', OWNER);
}

async function collect(check) {
  const { LIBRARY_INBOX: inbox, LIBRARY_INBOX_KEY: key } = process.env;
  const ask = async (where, method = 'GET') => {
    const res = await fetch(`${inbox}/inbox${where}`, { method, headers: { Authorization: `Bearer ${key}` } });
    if (!res.ok) throw new Error(`The inbox answered ${res.status}`);
    return res;
  };
  const { ids } = await (await ask('')).json();
  console.log(`${ids.length} waiting`);
  let failed = false;
  const some = (kind) => ids.filter((id) => id.startsWith(kind)).slice(0, MAX_PER_RUN);
  for (const id of [...some('book-'), ...some('report-')]) {
    const isReport = id.startsWith('report-');
    const at = `/${encodeURIComponent(id)}`;
    // Each is compared with the library itself, not with the book before it.
    if (!check) run('git', 'checkout', '-q', '--detach', 'origin/main');
    const bytes = Buffer.from(await (await ask(at)).arrayBuffer());
    let checked;
    try { checked = isReport ? readReport(bytes) : checkSubmission(bytes, readLibrary()); } catch (err) {
      console.log(`${id}: refused, ${err.message}`);
      if (!check) await ask(at, 'DELETE');
      continue;
    }
    if (check) { console.log(`${id}: ${checked.target ?? checked.title}`, checked.warnings ?? ''); continue; }
    // If GitHub fails, the book stays in the inbox for the next run.
    try { console.log(`${id}: ${isReport ? openIssue(checked) : openPullRequest(checked, id.slice(-12)) ?? 'the library has it already'}`); await ask(at, 'DELETE'); } catch (err) { failed = true; console.error(`${id}: ${err.message}`); }
  }
  if (failed) process.exitCode = 1;
}

async function main(args) {
  const check = args.includes('--check');
  if (args.includes('--inbox')) return collect(check);
  const { target, warnings } = checkSubmission(fs.readFileSync(args[0]), readLibrary());
  console.log(target, warnings);
}

module.exports = { checkSubmission, clean, readLibrary, readReport };
if (require.main === module) main(process.argv.slice(2)).catch((err) => { console.error(err.message); process.exit(1); });
