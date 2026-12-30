import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { parseEpub } from '../epub-parser';
import { countWords, LONG } from '../epub-sections';

const prose = (words: number, word = 'sea') => Array.from({ length: Math.ceil(words / 50) }, () => `<p>${`${word} `.repeat(49)}end.</p>`).join('\n');
type File = { name: string; html: string };

/** An EPUB with these files, and a table of contents linking to `toc`. */
async function book(files: File[], toc: Array<[label: string, src: string]> | string = []) {
  const zip = new JSZip();
  zip.file('META-INF/container.xml', '<rootfile full-path="OPS/book.opf"/>');
  zip.file('OPS/book.opf', `<dc:title>T</dc:title><dc:creator>A</dc:creator><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    ${files.map((f) => `<item id="${f.name}" href="${f.name}.html"/>`).join('')}<spine>${files.map((f) => `<itemref idref="${f.name}"/>`).join('')}</spine>`);
  zip.file('OPS/toc.ncx', typeof toc === 'string' ? toc : toc.map(([label, src]) => `<navPoint><navLabel><text>${label}</text></navLabel><content src="${src}"/></navPoint>`).join(''));
  for (const f of files) zip.file(`OPS/${f.name}.html`, `<html><body>${f.html}</body></html>`);
  const data = await zip.generateAsync({ type: 'arraybuffer' });
  const parsed = await parseEpub({ name: 'b.epub', arrayBuffer: async () => data } as unknown as globalThis.File);
  const { chapters } = parsed;
  expect(new Set(chapters.map((c) => c.id)).size).toBe(chapters.length); // text is stored by id
  return Object.assign(chapters, { books: parsed.books });
}
const titles = (chapters: Array<{ title: string }>) => chapters.map((c) => c.title);

describe('chapters from an EPUB', () => {
  it('leaves a well made book alone, whatever its chapter lengths', async () => {
    const files = [200, 900, 15_000].map((n, i) => ({ name: `c${i}`, html: `<h2>Tale ${i}</h2>${prose(n)}` }));
    expect(titles(await book(files))).toEqual(['Tale 0', 'Tale 1', 'Tale 2']);
  });

  it('cuts one big file where the table of contents points', async () => {
    const html = `<a id="a"></a><p>Dawn</p>${prose(1200, 'dawn')}<a id="b"></a><p>Dusk</p>${prose(1200, 'dusk')}`;
    const chapters = await book([{ name: 'all', html }], [['Dawn', 'all.html#a'], ['Dusk', 'all.html#b']]);
    expect(titles(chapters)).toEqual(['Dawn', 'Dusk']);
    expect(chapters[0].text).not.toContain('dusk');
    expect(chapters[1].text).not.toContain('dawn');
  });

  it('keeps a chapter whole when the table of contents lists its scenes', async () => {
    const html = `<h1>Arrival</h1><p id="a">x</p>${prose(400)}<p id="b">y</p>${prose(400)}`;
    expect(await book([{ name: 'c', html }], [['The dock', 'c.html#a'], ['The inn', 'c.html#b']])).toHaveLength(1);
  });

  it('cuts at chapter headings, ignoring a printed contents list', async () => {
    const list = ['One', 'Two', 'Three'].map((n) => `<p>Chapter ${n}</p>`).join('');
    const chapters = await book([{ name: 'all', html: list + ['One', 'Two', 'Three'].map((n) => `<p><b>Chapter ${n}</b></p>${prose(500, n.toLowerCase())}`).join('') }]);
    expect(titles(chapters)).toEqual(['Chapter One', 'Chapter Two', 'Chapter Three']);
  });

  it('puts a scattered chapter back together', async () => {
    const chapters = await book([
      { name: 'p1', html: `<h1>Dawn</h1>${prose(900)}` }, { name: 'p2', html: prose(900) },
      { name: 'p3', html: `<h1>Noon</h1>${prose(900)}` }, { name: 'p4', html: `<h1>Dusk</h1>${prose(900)}` }, { name: 'p5', html: prose(200) },
    ]);
    expect(titles(chapters)).toEqual(['Dawn', 'Noon', 'Dusk', 'Section 4']);
    expect(countWords(chapters[0].text)).toBeGreaterThan(1700);
  });

  it('does not hide an untitled prologue in the cast list before it', async () => {
    const files = [{ name: 'cast', html: `<h1>Dramatis Personae</h1>${prose(300)}` }, { name: 'pro', html: prose(2000) }, ...[1, 2, 3].map((n) => ({ name: `c${n}`, html: `<h1>Chapter ${n}</h1>${prose(900)}` }))];
    expect(titles(await book(files))).toEqual(['Dramatis Personae', 'Section 2', 'Chapter 1', 'Chapter 2', 'Chapter 3']);
  });

  it('keeps unnamed chapters apart, but packs single pages together', async () => {
    const unnamed = (count: number, words: number) => book(Array.from({ length: count }, (_, i) => ({ name: `p${i}`, html: prose(words) })));
    expect(await unnamed(25, 2500)).toHaveLength(25);
    const packed = await unnamed(100, 300);
    expect(packed).toHaveLength(10);
    expect(titles(packed).slice(0, 2)).toEqual(['Section 1', 'Section 2']);
  });

  it('cuts a huge section by length, at a scene break if there is one, losing nothing', async () => {
    const html = `<h1>The Whole Tale</h1>${prose(5500, 'first')}<p>* * *</p>${prose(24_500, 'second')}`;
    const chapters = await book([{ name: 'all', html }]);
    expect(titles(chapters)[0]).toBe('The Whole Tale (1 of 5)');
    expect(chapters[0].text).not.toContain('second');
    for (const c of chapters) expect(countWords(c.text)).toBeLessThan(LONG / 2);
    expect(chapters.reduce((n, c) => n + countWords(c.text), 0)).toBeGreaterThanOrEqual(30_000);
  });

  it('keeps a real chapter whole when it is long but one of many', async () => {
    const files = [8_000, 25_000, 30_000, 12_000, 30_000, 30_000, 30_000].map((n, i) => ({ name: `c${i}`, html: `<h2>Chapter ${i + 1}</h2>${prose(n)}` }));
    expect(await book(files)).toHaveLength(7);
  });

  it('cuts a huge section even without paragraphs', async () => {
    const chapters = await book([{ name: 'all', html: 'The sea was calm and grey. '.repeat(5000) }]);
    expect(chapters.length).toBeGreaterThan(3);
  });

  it('recovers chapters from a scan cut into files by size', async () => {
    const heading = (n: number, name: string) => `<p>CHAPTER</p><p><b>${n}</b></p><p>${name}</p>`;
    const chapters = await book([
      { name: 'x_split_1', html: `${heading(1, 'Apples First')}${prose(900, 'apple')}${heading(2, 'Questions')}${prose(900, 'question')}` },
      { name: 'x_split_2', html: `${prose(400, 'question')}${heading(3, 'Anger')}${prose(900, 'anger')}` },
      { name: 'x_split_3', html: `${prose(300, 'anger')}${heading(4, 'Writings')}${prose(900, 'write')}` },
    ]);
    expect(titles(chapters)).toEqual(['Chapter 1: Apples First', 'Chapter 2: Questions', 'Chapter 3: Anger', 'Chapter 4: Writings']);
    expect(chapters[1].text.match(/question/g)!.length).toBeGreaterThan(1200);
    expect(chapters[2].text).not.toContain('question');
  });

  it('names a chapter by the bold line above it, but not by a line of the story', async () => {
    const chapters = await book([
      { name: 'a', html: `<p><span class="bold">Embers Falling on Dry Grass</span></p>${prose(900)}` },
      { name: 'b', html: `<p class="chapter-first">He never even saw the spear that hit him.</p>${prose(900)}` },
    ]);
    expect(titles(chapters)).toEqual(['Embers Falling on Dry Grass', 'Section 2']);
  });

  it('names a chapter by a line in capitals above it', async () => {
    const chapters = await book([
      { name: 'a', html: `<p>PROLOGUE</p><p>\u00a0</p><p>The night was dark.</p>${prose(3000)}` },
      { name: 'b', html: `<p>TYRION</p><p>\u00a0</p><p>He drank his way across the sea.</p>${prose(3000)}` },
      { name: 'c', html: `<p>THE LOST LORD</p><p>It took too long.</p>${prose(3000)}` },
      { name: 'd', html: `<p>TYRION</p><p>The ship was small.</p>${prose(3000)}` },
    ]);
    expect(titles(chapters)).toEqual(['PROLOGUE', 'TYRION I', 'THE LOST LORD', 'TYRION II']);
  });

  it('separates books that a collection lists as one, and ignores its title pages', async () => {
    const novel = (id: string, count: number) => [
      ...Array.from({ length: count }, (_, i) => ({ name: `${id}${i}`, html: `<h2>${i + 1}: ${id}</h2>${prose(5000)}` })),
      { name: `${id}end`, html: `<h2>Glossary</h2>${prose(500)}` },
    ];
    const files = [{ name: 'front', html: `<h1>Title Page</h1>${prose(150)}` }, ...novel('Red', 8), ...novel('Green', 8), ...novel('Blue', 8)];
    const nav = (label: string, from: string, to: string[]) => `<navPoint><navLabel><text>${label}</text></navLabel><content src="${from}.html"/>${to.map((t) => `<navPoint><navLabel><text>${t}</text></navLabel><content src="${t}.html"/></navPoint>`).join('')}</navPoint>`;
    const chapters = await book(files, nav('Title Page', 'front', []) + nav('Red', 'Red0', ['Red1', 'Red2', 'Red3']) + nav('Green', 'Green0', ['Green1', 'Green2', 'Green3']));
    expect(chapters.books).toEqual(['Red', 'Green', 'Green, part 2']);
    expect(chapters.find((c) => c.title === '1: Blue')).toMatchObject({ bookIndex: 2 });
    expect(chapters[0].bookIndex).toBeUndefined();
  });

  it('tells apart books in one collection whose files have the same names', async () => {
    const story = (dir: string) => [
      { name: `${dir}/cover`, html: '<img src="c.jpg"/>' },
      ...[1, 2, 3, 4].map((n) => ({ name: `${dir}/part${n}`, html: prose(1500, dir) })),
    ];
    const entry = (label: string, dir: string, count: number) => `<navPoint><navLabel><text>${label}</text></navLabel><content src="${dir}/cover.html"/>${
      Array.from({ length: count }, (_, i) => `<navPoint><navLabel><text>${dir}: ${i + 1}</text></navLabel><content src="${dir}/part${i + 1}.html"/></navPoint>`).join('')}</navPoint>`;
    const chapters = await book([...story('one'), ...story('two'), ...story('three')], entry('The First', 'one', 4) + entry('A Novella', 'two', 0) + entry('The Last', 'three', 4));
    expect(chapters.books).toEqual(['The First', 'A Novella', 'The Last']);
    expect(chapters.filter((c) => c.bookIndex === 2).map((c) => c.title)).toEqual(['three: 1', 'three: 2', 'three: 3', 'three: 4']);
    expect(chapters.every((c) => c.text.startsWith(['one', 'two', 'three'][c.bookIndex!]))).toBe(true);
  });

  it('names a numbered chapter after whoever it follows, but not after a poem', async () => {
    const story = `<p>${'The station spun slowly around them. '.repeat(400)}</p>`;
    const chapters = await book([
      { name: 'a', html: `<p>Chapter One</p><p>Holden</p>${story}` },
      { name: 'b', html: `<p>Chapter Two</p><p>The old stones of this road</p><p>have rung with iron</p>${story}` },
      { name: 'c', html: `<p>Chapter Three</p>${story}` },
    ], [['Chapter 1', 'a.html'], ['Chapter 2', 'b.html'], ['Chapter 3', 'c.html']]);
    expect(titles(chapters)[0]).toMatch(/^Chapter (One|1): Holden$/);
    expect(titles(chapters)[1]).toMatch(/^Chapter (Two|2)$/);
    expect(titles(chapters)[2]).toMatch(/^Chapter (Three|3)$/);
  });
});
