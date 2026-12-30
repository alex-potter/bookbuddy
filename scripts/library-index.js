/** Lists what each shared book was made with, in public/library.json, so the app can tell when a reader has a better one. */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const BOOKS = path.join(ROOT, 'books');
const list = {};
for (const file of fs.readdirSync(BOOKS, { recursive: true })) {
  if (!/\.(castatlas|bookbuddy)$/.test(file)) continue;
  const { madeWith } = JSON.parse(fs.readFileSync(path.join(BOOKS, file), 'utf8'));
  if (madeWith) list[`books/${file.split(path.sep).join('/')}`] = madeWith;
}
fs.writeFileSync(path.join(ROOT, 'public/library.json'), JSON.stringify(list));
console.log(`library-index: ${Object.keys(list).length} books`);
