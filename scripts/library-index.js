/** Lists what each shared book was made with, and the books of a series, in public/library.json, so the app can tell when a reader has a better one. */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BOOKS = path.join(ROOT, 'books');
const list = {};
for (const file of fs.readdirSync(BOOKS, { recursive: true })) {
  if (!/\.(castatlas|bookbuddy)$/.test(file)) continue;
  const { madeWith, container } = JSON.parse(fs.readFileSync(path.join(BOOKS, file), 'utf8'));
  const books = (container?.books ?? []).filter((b) => !b.excluded).map((b) => b.title);
  if (madeWith) list[`books/${file.split(path.sep).join('/')}`] = { ...madeWith, ...(books.length > 1 && { books }) };
}
fs.writeFileSync(path.join(ROOT, 'public/library.json'), JSON.stringify(list));
console.log(`library-index: ${Object.keys(list).length} books`);
