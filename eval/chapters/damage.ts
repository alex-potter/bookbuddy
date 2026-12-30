/** Clean books, and the ways real files are messier than them. */
import JSZip from 'jszip';
import { extractText } from '../../lib/epub-parser';

export interface CleanPage { heading: string[]; headingHtml: string; body: string; story: boolean }
export interface CleanBook { title: string; pages: CleanPage[] }

const HEADER = /^\s*(?:<section\b[^>]*>\s*)*(<header\b[\s\S]*?<\/header>|<hgroup\b[\s\S]*?<\/hgroup>|<h[1-6]\b[\s\S]*?<\/h[1-6]>)/i;
export const wordsOf = (html: string) => extractText(html).toLowerCase().replace(/[’‘]/g, "'").match(/[\p{L}\p{N}']+/gu) ?? [];

/** Standard Ebooks marks every file, so what is a chapter needs no guessing. */
export async function readClean(data: Uint8Array): Promise<CleanBook> {
  const zip = await JSZip.loadAsync(data);
  const opf = await zip.file('epub/content.opf')!.async('text');
  const href = new Map([...opf.matchAll(/<item\b[^>]*>/g)].map(([t]) => [t.match(/\bid="([^"]+)"/)![1], t.match(/\bhref="([^"]+)"/)![1]]));
  const pages: CleanPage[] = [];
  for (const [, id] of opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)) {
    const html = await zip.file(`epub/${href.get(id)}`)?.async('text');
    if (!html) continue;
    const inner = html.match(/<body\b[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? '';
    const headingHtml = inner.match(HEADER)?.[1] ?? '';
    const body = inner.replace(headingHtml, '');
    const heading = [...headingHtml.matchAll(/<(h[1-6]|p)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => extractText(m[2]).replace(/\s+/g, ' ')).filter(Boolean);
    pages.push({ heading, headingHtml, body, story: /<body\b[^>]*bodymatter/i.test(html) && wordsOf(body).length >= 150 });
  }
  return { title: extractText(opf.match(/<dc:title[^>]*>([^<]*)/)?.[1] ?? ''), pages };
}

interface Entry { label: string; src: string }
interface File { name: string; html: string }

/** Drop everything only Standard Ebooks adds: marks, classes and sections. */
const strip = (html: string) => html.replace(/<\/?(section|header|hgroup|article)\b[^>]*>/gi, '').replace(/<(\w+)\s[^>]*?(\/?)>/g, '<$1$2>');
const tagged = (p: CleanPage) => p.heading.map((h, i) => `<h${i + 2}>${h}</h${i + 2}>`).join('\n');
const plain = (p: CleanPage) => p.heading.map((h) => `<p>${h}</p>`).join('\n');
const bold = (p: CleanPage) => p.heading.map((h) => `<p class="calibre3"><b>${h}</b></p>`).join('\n');
const label = (p: CleanPage) => p.heading.join(': ') || 'Untitled';
const paragraphs = (html: string) => strip(html).split(/(?<=<\/(?:p|blockquote|h[1-6]|table|ul|ol)>)/i);

/** All text in one stream, cut after about `size` words wherever that falls. */
function bySize(book: CleanBook, size: number, head: (p: CleanPage) => string): File[] {
  const files: File[] = [];
  let html = '', words = 0;
  for (const block of book.pages.flatMap((p) => [head(p), ...paragraphs(p.body)])) {
    html += `${block}\n`;
    words += wordsOf(block).length;
    if (words >= size) { files.push({ name: `part${files.length + 1}`, html }); html = ''; words = 0; }
  }
  if (html) files.push({ name: `part${files.length + 1}`, html });
  return files;
}
const each = (book: CleanBook, head: (p: CleanPage) => string): File[] => book.pages.map((p, i) => ({ name: `f${i + 1}`, html: `${head(p)}\n${strip(p.body)}` }));

export const DAMAGE: Record<string, (book: CleanBook) => { files: File[]; toc: Entry[] }> = {
  'good file': (b) => ({ files: each(b, tagged), toc: b.pages.map((p, i) => ({ label: label(p), src: `f${i + 1}.html` })) }),
  'no contents list': (b) => ({ files: each(b, tagged), toc: [] }),
  'headings are plain text': (b) => ({ files: each(b, plain), toc: [] }),
  'headings are bold text': (b) => ({ files: each(b, bold), toc: [] }),
  'no titles anywhere': (b) => ({ files: each(b, () => ''), toc: [] }),
  'useless contents list': (b) => ({ files: each(b, tagged), toc: [{ label: 'Cover', src: 'f1.html' }, { label: 'Start', src: 'f2.html' }] }),
  'one file, contents list': (b) => ({
    files: [{ name: 'all', html: b.pages.map((p, i) => `<a id="c${i + 1}"></a>${tagged(p)}\n${strip(p.body)}`).join('\n') }],
    toc: b.pages.map((p, i) => ({ label: label(p), src: `all.html#c${i + 1}` })),
  }),
  'one file, headings': (b) => ({ files: [{ name: 'all', html: b.pages.map((p) => `${tagged(p)}\n${strip(p.body)}`).join('\n') }], toc: [] }),
  'one file, plain headings': (b) => ({ files: [{ name: 'all', html: b.pages.map((p) => `${plain(p)}\n${strip(p.body)}`).join('\n') }], toc: [] }),
  'cut by size, headings': (b) => ({ files: bySize(b, 5000, tagged), toc: [] }),
  'cut by size, plain headings': (b) => ({ files: bySize(b, 5000, plain), toc: [] }),
  'a file for every page': (b) => ({ files: bySize(b, 280, tagged), toc: [] }),
};

export async function pack(title: string, { files, toc }: { files: File[]; toc: Entry[] }): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file('META-INF/container.xml', '<rootfile full-path="book.opf"/>');
  zip.file('book.opf', `<dc:title>${title.replace(/&/g, '&amp;')}</dc:title><dc:creator>A</dc:creator><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>${files.map((f) => `<item id="${f.name}" href="${f.name}.html"/>`).join('')}<spine>${files.map((f) => `<itemref idref="${f.name}"/>`).join('')}</spine>`);
  zip.file('toc.ncx', toc.map((e) => `<navPoint><navLabel><text>${e.label.replace(/&/g, '&amp;')}</text></navLabel><content src="${e.src}"/></navPoint>`).join(''));
  for (const f of files) zip.file(`${f.name}.html`, `<html><body>${f.html}</body></html>`);
  return zip.generateAsync({ type: 'arraybuffer', compression: 'STORE' });
}
