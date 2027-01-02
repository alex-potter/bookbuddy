// Plain JavaScript, because the scripts that build the library use it too.

/** The lists that every chapter repeats, although few people or places change in one. */
const IN_RESULT = ['characters', 'locations', 'arcs'];
const IN_EVENT = ['characterSnapshots', 'locationSnapshots', 'arcSnapshots'];
/** From this many chapters on, a file stores each entry once. Shorter ones stay readable for older versions of the app. */
const LONG = 150;

const mapLists = (o, fields, change) => o && ({ ...o, ...Object.fromEntries(fields.filter((f) => Array.isArray(o[f])).map((f) => [f, o[f].map(change)])) });
const mapSnapshot = (s, change) => ({ ...s, result: mapLists(s.result, IN_RESULT, change), ...(s.events && { events: s.events.map((e) => mapLists(e, IN_EVENT, change)) }) });

/**
 * Every person, place and storyline once, and numbers in the chapters. All nine books of The Expanse
 * take 120 MB otherwise, more than GitHub takes and far more than a phone should have to load.
 */
function storeOnce(book) {
  const entries = [], byText = new Map(), seen = new Map();
  const number = (entry) => {
    if (seen.has(entry)) return seen.get(entry);
    const text = JSON.stringify(entry);
    if (!byText.has(text)) byText.set(text, entries.push(entry) - 1);
    seen.set(entry, byText.get(text));
    return byText.get(text);
  };
  return { ...book, snapshots: book.snapshots.map((s) => mapSnapshot(s, number)), result: mapLists(book.result, IN_RESULT, number), entries };
}

/** The book as it was. Entries that are the same are one object, which the database stores once. */
function spreadOut({ entries, ...book }) {
  if (!entries) return book;
  const entry = (n) => { if (!entries[n]) throw new Error('This file is damaged.'); return entries[n]; };
  return { ...book, snapshots: book.snapshots.map((s) => mapSnapshot(s, entry)), result: mapLists(book.result, IN_RESULT, entry) };
}

/** A book as it goes into a file: version 4 if it is long. */
const forFile = (book) => (book.snapshots.length < LONG ? book : { ...storeOnce(book), version: 4 });
/** And as the app knows it, whichever version it was. */
const fromFile = (file) => (file?.version === 4 ? { ...spreadOut(file), version: 3 } : file);

module.exports = { storeOnce, spreadOut, forFile, fromFile };
