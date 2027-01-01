/** Finds the story in an EPUB, leaving out forewords, appendices, title pages and the like. */

interface Section { title: string; text: string }

// A title page or part heading, not worth a request to the AI.
const SHORT = 500;
const COUNT = '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?)';
/** A chapter called "ONE". "One Evening" is a title. */
const SPELLED = new RegExp(`^\\s*${COUNT}\\s*[.:]?\\s*$`, 'i');
const NUMBERED = /^\s*((chapter|ch\.)\s*[\divxlc]+\b|chapter\s+[a-z]+|\d{1,3}\s*([.:)—–-]|$)|\d{1,3}\s+(?=\D))/i;
const isNumbered = (title: string) => NUMBERED.test(title) || SPELLED.test(title);
const UNTITLED = /^section\s+\d+$/i;
const OPENING = /^\s*(prologue|prelude)\b/i;
const CLOSING = /^\s*(epilogue|coda|postlude)\b/i;
const FRONT = /^\s*(cover\b|imprint\s*$|half\s*-?title|the\s+project\s+gutenberg|\*{3}\s*start\s+of|acknowledge?ments?|fore\s*word|preface|introduction\s+(by|to)|dedication|epigraph|title\s+page|about\s+the|author'?s?\s+note|(a\s+)?note\s+(on|from|by|to)|copyright|contents|table\s+of\s+contents|cast\s+of\s+characters|dramatis\s+personae|maps?\b|list\s+of|praise\s+for|also\s+by|(books|works)\s+by)/i;
const BACK = /^\s*(list\s+of\b|(foot)?notes\s*$|imprint\s*$|colophon|uncopyright|endnotes\b|the\s+full\s+project\s+gutenberg|\*{3}\s*end\s+of|table\s+of\s+contents|acknowledge?ments?|about\s+the|author'?s?\s+note|(a\s+)?note\s+(on|from|by)|also\s+by|(books|works|other\s+books)\b|bibliography|glossary|index\b|appendix|appendices|afterword|bonus|excerpt|preview|sneak\s+peek|reading\s+group|book\s+club|discussion\s+questions?|copyright|maps?\b|section\s+\d+\s*$)/i;

// "Book Two: Darujhistan" with an epigraph: longer than a title page, but nothing happens in it.
const PART = /^\s*(book|part|volume)\s+([\divxlc]+|[a-z]+)\b/i;
// The heading of an untitled page is still in its text. In capitals, or a chapter could begin with such a word.
const HEADED = /^\s*(INTRODUCTION|FOREWORD|PREFACE|AFTERWORD|CONTENTS|TABLE\s+OF\s+CONTENTS|ACKNOWLEDGE?MENTS?|DEDICATION|ABOUT\s+THE\s+AUTHORS?)(?![\p{L}\p{N}'’])/u;
/** Untitled pages about the book itself, told by what they say, or notes with links back to the text. */
const isAboutBook = (s: Section) => UNTITLED.test(s.title) && (
  HEADED.test(s.text) ||
  (s.text.match(/\u21a9/g)?.length ?? 0) >= 2
  || (wordsIn(s) < 1500 && new Set(s.text.toLowerCase().match(/copyright|all rights reserved|isbn|public domain|e-?book|publish(?:ed|er|ing)|typeset|typefaces?|transcri(?:bed|ption)|proofread\w*|printed in|edition|cover (?:art|design)/g)).size >= 3));
const wordsIn = (s: Section) => s.text.trim().split(/\s+/).length;

const isShort = (s: Section) => s.text.trim().length < SHORT || (PART.test(s.title) && wordsIn(s) < 400);

/** First and last story section, and the ones between them to skip. All count from 0. */
export function detectChapterRange(sections: Section[]): { start: number; end: number; skip: number[] } {
  const numbered = sections.flatMap((s, i) => (isNumbered(s.title) && !isShort(s) ? [i] : []));
  const length = (from: number, to: number) => sections.slice(from, to + 1).reduce((n, s) => n + s.text.length, 0);
  let start = 0;
  let end = sections.length - 1;

  const [first, last] = [numbered[0], numbered[numbered.length - 1]];
  if (numbered.length >= 3 && length(first, last) >= 0.5 * length(0, end)) {
    // The book numbers its chapters, so trust that.
    start = first;
    end = last;
    // An untitled prologue sits right before the first chapter, perhaps with a part page or a poem between.
    for (let i = first - 1; i >= 0 && (UNTITLED.test(sections[i].title) || isShort(sections[i])); i--) {
      if (UNTITLED.test(sections[i].title) && wordsIn(sections[i]) >= 800 && !isAboutBook(sections[i])) start = i;
    }
    for (let i = first - 1; i >= 0; i--) if (OPENING.test(sections[i].title)) start = i;
    for (let i = last + 1; i < sections.length; i++) if (CLOSING.test(sections[i].title)) end = i;
  } else {
    while (start < end && (FRONT.test(sections[start].title) || isShort(sections[start]) || isAboutBook(sections[start]))) start++;
    // "Section 12" at the end of a book with titles is an extra, but some books have no titles at all.
    const untitled = sections.filter((x) => UNTITLED.test(x.title)).length > sections.length / 2;
    while (end > start && ((BACK.test(sections[end].title) && !(untitled && UNTITLED.test(sections[end].title))) || isShort(sections[end]) || isAboutBook(sections[end]))) end--;
    if (start === end && isShort(sections[start] ?? { title: '', text: '' })) { start = 0; end = sections.length - 1; }
  }

  // Among long chapters, a page of verse is an epigraph.
  const lengths = sections.slice(start, end + 1).map(wordsIn).sort((a, b) => a - b);
  const epigraph = lengths[lengths.length >> 1] > 3000 ? 250 : 0;

  const skip: number[] = [];
  // Between two books of one file: the copyright page, the author, and what else there is to buy.
  const isMatter = (s: Section) => !UNTITLED.test(s.title) && (FRONT.test(s.title) || BACK.test(s.title)) && wordsIn(s) < 400;
  for (let i = start + 1; i < end; i++) if ((isShort(sections[i]) || wordsIn(sections[i]) < epigraph || isMatter(sections[i])) && !isNumbered(sections[i].title) && !OPENING.test(sections[i].title) && !CLOSING.test(sections[i].title)) skip.push(i);
  return { start, end, skip };
}
