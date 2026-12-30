/**
 * Finds chapters without trusting how the book is divided into files. The whole book is
 * read as one stream of paragraphs, and headings are looked for in several independent
 * ways. Each way gives a list of chapters; `chapter-check.ts` says which is most plausible.
 */

import { longestRun, readHeading } from './chapter-check';
import { countWords, isAttribution, openingTitle, type Section } from './epub-sections';

export interface SourcePage { id: string; html: string; href: string }

interface Block {
  page: number;
  /** Where it starts in its page's HTML. */
  at: number;
  text: string;
  /** Words in the book before it. */
  before: number;
  /** Tag and class, which headings of one kind share. */
  style: string;
  level: number;
  title: boolean;
}

const BLOCK = /<(\/?)(h[1-6]|p|div|blockquote|li|td|tr|table|ul|ol|pre|section|article|header|hgroup|body|hr|br)\b([^>]*)>/gi;
const ENTITY: Record<string, string> = { '&nbsp;': ' ', '&#160;': ' ', '&amp;': '&', '&quot;': '"', '&#8217;': '’', '&rsquo;': '’' };
const plain = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&(?:nbsp|#160|amp|quot|#8217|rsquo);/g, (e) => ENTITY[e]).replace(/\s+/g, ' ').trim();

/** Short, and not a sentence: a heading, or a line of verse. */
const isTitle = (t: string) => t.length > 0 && t.length <= 90 && /[\p{L}\p{N}]/u.test(t) && t.split(' ').length <= 14
  && !isAttribution(t) && (!/[.!?,;:]["”’')]*$/.test(t) || !!readHeading(t)) && !/^[“"‘\p{Ll}]/u.test(t) && !/\.{4}|(?:\. ){3}/.test(t);

function blocksOf(pages: SourcePage[]): { blocks: Block[]; words: number } {
  const blocks: Block[] = [];
  let words = 0;
  pages.forEach(({ html }, page) => {
    const from = html.search(/<body\b/i);
    let start = Math.max(0, from), style = '', level = 0, open = start;
    const flush = (to: number) => {
      const raw = html.slice(open, to), text = plain(raw);
      if (text) {
        const bold = /^\s*(?:<(?!b\b|strong\b)[^>]*>\s*)*<(?:b|strong)\b/i.test(raw) && !/<\/(?:b|strong)>[^<]*[\p{L}\p{N}]/iu.test(raw);
        const caps = /\p{Lu}{3}/u.test(text) && !/\p{Ll}/u.test(text);
        blocks.push({ page, at: start, text, before: words, level, title: isTitle(text), style: `${style}${bold ? ' bold' : ''}${caps ? ' caps' : ''}` });
        words += countWords(text);
      }
    };
    BLOCK.lastIndex = start;
    for (let m = BLOCK.exec(html); m; m = BLOCK.exec(html)) {
      const tag = m[2].toLowerCase();
      if (tag === 'br' && plain(html.slice(open, m.index)).length > 90) continue; // a line break inside a paragraph
      if (tag === 'br') continue;
      flush(m.index);
      open = m.index + m[0].length;
      start = m[1] ? open : m.index;
      level = !m[1] && tag[0] === 'h' && /\d/.test(tag) ? Number(tag[1]) : 0;
      style = m[1] ? '' : `${tag}.${m[3].match(/class=["']([^"']*)/)?.[1] ?? ''}`;
    }
    flush(html.length);
  });
  return { blocks, words };
}

/** Parts of a book with a fixed name, whatever the chapters are called. */
const NAMED = /^(prologue|epilogue|prelude|coda|postscript|introduction|introductory|preface|foreword|afterword|conclusion|dedication|epigraph|acknowledge?ments?|appendix(?: \w+)?|glossary|bibliography|index|(?:end|foot)?notes|contents|table of contents|list of illustrations|illustrations|copyright|imprint|colophon|uncopyright|about the author|the end)\.?$/i;

interface Cut { block: number; title: string }
/** Fewer words than this between two headings is a title page or a part heading. */
const SCRAP = 120;

/** Every list of chapters worth considering, by the clue it came from. */
export function chapterCandidates(pages: SourcePage[]): Array<{ clue: string; sections: Section[] }> {
  const { blocks, words } = blocksOf(pages);
  if (blocks.length < 20) return [];
  /** Headings often take several lines: "CHAPTER II", then "The Well". This is the first of them. */
  const opening = (i: number) => { while (i > 0 && blocks[i - 1].title && blocks[i].before - blocks[i - 1].before < 15 && (blocks[i - 1].level > 0 || NAMED.test(blocks[i - 1].text) || !!readHeading(blocks[i - 1].text))) i--; return i; };
  const titleAt = (i: number) => {
    const own = blocks[i].text;
    const heading = readHeading(own);
    const next = blocks[i + 1];
    // Only a number: the name may be on the next line. Two short lines after it are a poem.
    if (heading && !heading.name && next?.title && !readHeading(next.text) && !(blocks[i + 2]?.title && !blocks[i + 2].level)) return `${own.replace(/[.:]$/, '')}: ${next.text}`;
    return own;
  };
  const named: Cut[] = blocks.flatMap((b, i) => (b.title && NAMED.test(b.text) ? [{ block: i, title: b.text }] : []));

  const build = (clue: string, cuts: Cut[], withNamed = true) => {
    const all = [...cuts, ...(withNamed ? named : [])].sort((a, b) => a.block - b.block).filter((c, i, list) => !i || c.block !== list[i - 1].block);
    const sections: Section[] = [];
    const add = (from: number, to: number, title?: string) => {
      const a = blocks[from], z = blocks[to];
      if (!a) return;
      let html = '';
      for (let p = a.page; p <= (z ? z.page : pages.length - 1); p++) html += `${pages[p].html.slice(p === a.page ? a.at : 0, z && p === z.page ? z.at : undefined)}\n`;
      sections.push({ id: `${pages[a.page].id}~${from}`, title, text: html, href: pages[a.page].href, head: html.slice(0, 1024) });
    };
    // A heading with next to nothing after it belongs to what follows: "Part One", then "Chapter 1".
    const kept = all.filter((c, i) => ((all[i + 1] ? blocks[all[i + 1].block].before : words) - blocks[c.block].before) >= SCRAP);
    if (!kept.length) return undefined;
    const starts = kept.map((c) => { const k = all.indexOf(c); let first = k; while (first > 0 && !kept.includes(all[first - 1])) first--; return { from: all[first].block, title: c.title }; });
    if (blocks[starts[0].from].before >= SCRAP) add(0, starts[0].from, openingTitle(pages[0].html));
    starts.forEach((s, i) => add(s.from, starts[i + 1]?.from ?? blocks.length, s.title));
    return { clue, sections };
  };

  const candidates: Array<{ clue: string; sections: Section[] } | undefined> = [];
  // 1. Numbers that count up, each way of writing them by itself.
  const numbered = blocks.flatMap((b, i) => { const h = b.title ? readHeading(b.text) : undefined; return h ? [{ ...h, i, at: b.before, kind: `${h.word}${h.name ? '+' : ''}` }] : []; });
  for (const kind of new Set(numbered.map((h) => h.kind))) {
    const run = longestRun(numbered.filter((h) => h.kind === kind), words);
    if (run.length >= 3) candidates.push(build('numbers', run.map((h) => ({ block: opening(h.i), title: titleAt(h.i) }))));
  }
  // 2. Headings of one level, or of all levels.
  const levels = [...new Set(blocks.map((b) => b.level))].filter((l) => l > 0);
  for (const level of [...levels, 0]) {
    const cuts = blocks.flatMap((b, i) => (b.level && (level ? b.level === level : !blocks[i - 1]?.level) && b.text.length <= 200 ? [{ block: opening(i), title: titleAt(i) }] : []));
    if (cuts.length >= 3) candidates.push(build('headings', cuts));
  }
  // 3. Short lines in a style of their own, spread through the book.
  const styles = new Map<string, number[]>();
  blocks.forEach((b, i) => { if (b.title && !b.level && b.style && !/^(p|div|li|td|)\.$/.test(b.style)) styles.set(b.style, [...(styles.get(b.style) ?? []), i]); });
  for (const at of styles.values()) {
    if (at.length < 3 || at.length > 400) continue;
    const gaps = at.map((i, k) => (at[k + 1] === undefined ? words : blocks[at[k + 1]].before) - blocks[i].before).sort((a, b) => a - b);
    if (gaps[gaps.length >> 1] >= 500) candidates.push(build('style', at.map((i) => ({ block: opening(i), title: titleAt(i) }))));
  }
  // 4. Where each file starts.
  const firsts = blocks.flatMap((b, i) => (!i || blocks[i - 1].page !== b.page ? [i] : []));
  if (firsts.length >= 3 && firsts.length <= 600) candidates.push(build('files', firsts.map((i) => ({ block: i, title: blocks[i].title ? titleAt(i) : '' })), false));
  return candidates.filter((c): c is { clue: string; sections: Section[] } => !!c && c.sections.length >= 2);
}
