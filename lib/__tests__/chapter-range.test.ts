import { describe, expect, it } from 'vitest';
import { detectChapterRange } from '../chapter-range';
import { shortTitle } from '../normalize-title';

const long = 'word '.repeat(2000);
const find = (...titles: string[]) => {
  const sections = titles.map((t) => ({ title: t.replace(/^~/, ''), text: t.startsWith('~') ? 'short' : long }));
  const { start, end, skip } = detectChapterRange(sections);
  return sections.flatMap((s, i) => (i >= start && i <= end && !skip.includes(i) ? [s.title] : []));
};

describe('detectChapterRange', () => {
  it('uses numbered chapters, keeping a prologue and epilogue and skipping title pages', () => {
    expect(find('NOTE ON THE TEXT', 'FOREWORD TO THE SECOND EDITION', 'PROLOGUE', '~BOOK ONE', 'Chapter 1: A Party', 'Chapter 2: The Past', '~BOOK TWO', 'Chapter 1: Meetings', 'Epilogue', 'APPENDIX A: ANNALS', 'Works by the Author', 'Section 83'))
      .toEqual(['PROLOGUE', 'Chapter 1: A Party', 'Chapter 2: The Past', 'Chapter 1: Meetings', 'Epilogue']);
  });

  it('finds an untitled prologue and skips part pages, covers and unpunctuated numbers', () => {
    expect(find('Cover Page', 'Dramatis Personae', 'Section 3', '~Book One: Pale', '1 The Hook', '2 A Wish', '3 Practice', 'GLOSSARY'))
      .toEqual(['Section 3', '1 The Hook', '2 A Wish', '3 Practice']);
  });

  it('keeps unnumbered chapters that sit between numbered ones', () => {
    expect(find('Chapter One', 'Interlude', 'Chapter Two', 'Chapter Three')).toHaveLength(4);
  });

  it('trims known front and back matter when chapters only have names', () => {
    expect(find('~Cover', 'Preface', 'The Shadow', 'The Hunt', 'Appendix B', 'About the Author')).toEqual(['The Shadow', 'The Hunt']);
  });

  it('does not let a few numbers hide most of the book', () => {
    expect(find('The Shadow', 'The Hunt', 'Iffish', 'The Open Sea', 'The Tombs', 'The Ring', 'The Voyage', 'Chapter 1', 'Chapter 2', 'Chapter 3')).toHaveLength(10);
  });

  it('never leaves a book empty', () => {
    expect(find('~One', '~Two')).toEqual(['One', 'Two']);
    expect(detectChapterRange([])).toMatchObject({ start: 0, skip: [] });
  });
});

describe('shortTitle', () => {
  it('drops the number but never the whole title', () => {
    expect(['Chapter 10: STRIDER', 'Chapter 1: A LONG-EXPECTED PARTY', '5. Rejoining', 'PROLOGUE', 'Chapter 4', 'Chapter Two - The Hunt', '1984'].map(shortTitle))
      .toEqual(['Strider', 'A Long-Expected Party', 'Rejoining', 'Prologue', 'Chapter 4', 'The Hunt', '1984']);
  });
});

it('leaves out the pages Standard Ebooks and Project Gutenberg add', () => {
  const text = 'word '.repeat(900);
  const range = (...titles: string[]) => { const { start, end } = detectChapterRange(titles.map((title) => ({ title, text }))); return titles.slice(start, end + 1); };
  expect(range('Imprint', 'The Red House', 'The Well', 'Endnotes', 'Colophon', 'Uncopyright')).toEqual(['The Red House', 'The Well']);
  expect(range('The Project Gutenberg eBook of Tides', 'The Red House', 'The Well', 'THE FULL PROJECT GUTENBERG™ LICENSE')).toEqual(['The Red House', 'The Well']);
  expect(range('Section 1', 'Section 2', 'Section 3')).toEqual(['Section 1', 'Section 2', 'Section 3']);
});

it('leaves out the pages between two books in one file', () => {
  const long = 'word '.repeat(900), short = 'word '.repeat(200);
  const sections = [['Chapter 1', long], ['Chapter 2', long], ['About the Author', short], ['Copyright', short], ['Contents', short], ['Chapter 1', long], ['A Note from the King', long], ['Chapter 2', long]].map(([title, text]) => ({ title, text }));
  expect(detectChapterRange(sections)).toEqual({ start: 0, end: 7, skip: [2, 3, 4] });
});

it('leaves out an introduction that only says so in its text', () => {
  const long = 'word '.repeat(1200);
  const find = (...texts: string[]) => detectChapterRange(texts.map((text, i) => ({ title: `Section ${i + 1}`, text }))).start;
  expect(find(`CONTENTS\nTitle Page ${long}`, `INTRODUCTION\n\nBY BRIAN HERBERT\n\n${long}`, long, long)).toBe(2);
  // A story can begin with such a word.
  expect(find(`Introduction to the Duke came first. ${long}`, long, long)).toBe(0);
});

it('knows chapters called ONE, TWO and Twenty-One', () => {
  const long = 'word '.repeat(1200), blurb = 'Are you happy with your life? '.repeat(30);
  const find = (titles: string[]) => { const { start, end } = detectChapterRange(titles.map((title, i) => ({ title, text: i ? long : blurb }))); return titles.slice(start, end + 1); };
  expect(find(['Section 1', 'ONE', 'TWO', 'THREE', 'Acknowledgments'])).toEqual(['ONE', 'TWO', 'THREE']);
  expect(find(['Praise', 'Twenty', 'Twenty-One', 'Twenty-Two'])).toEqual(['Twenty', 'Twenty-One', 'Twenty-Two']);
});
