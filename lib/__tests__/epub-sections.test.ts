import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { parseEpub } from '../epub-parser';
import { countWords, LONG } from '../epub-sections';

const prose = (words: number, word = 'sea') => Array.from({ length: Math.ceil(words / 50) }, () => `<p>${`${word} `.repeat(49)}end.</p>`).join('\n');
type File = { name: string; html: string };

/** An EPUB with these files, and a table of contents linking to `toc`. */
async function book(files: File[], toc: Array<[label: string, src: string]> = []) {
  const zip = new JSZip();
  zip.file('META-INF/container.xml', '<rootfile full-path="OPS/book.opf"/>');
  zip.file('OPS/book.opf', `<dc:title>T</dc:title><dc:creator>A</dc:creator><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    ${files.map((f) => `<item id="${f.name}" href="${f.name}.html"/>`).join('')}<spine>${files.map((f) => `<itemref idref="${f.name}"/>`).join('')}</spine>`);
  zip.file('OPS/toc.ncx', toc.map(([label, src]) => `<navPoint><navLabel><text>${label}</text></navLabel><content src="${src}"/></navPoint>`).join(''));
  for (const f of files) zip.file(`OPS/${f.name}.html`, `<html><body>${f.html}</body></html>`);
  const data = await zip.generateAsync({ type: 'arraybuffer' });
  const { chapters } = await parseEpub({ name: 'b.epub', arrayBuffer: async () => data } as unknown as globalThis.File);
  expect(new Set(chapters.map((c) => c.id)).size).toBe(chapters.length); // text is stored by id
  return chapters;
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

  it('cuts a huge section even without paragraphs', async () => {
    const chapters = await book([{ name: 'all', html: 'The sea was calm and grey. '.repeat(5000) }]);
    expect(chapters.length).toBeGreaterThan(3);
  });
});
