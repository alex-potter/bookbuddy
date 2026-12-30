/**
 * Public-domain books from Standard Ebooks. They keep each book on GitHub, which lets
 * a web page download it, so this needs no server. (Project Gutenberg's site doesn't.)
 */

export interface PublicBook { repo: string; title: string; author: string }

const RAW = 'https://raw.githubusercontent.com/standardebooks';
const book = (repo: string, title: string, author: string): PublicBook => ({ repo, title, author });

/** Stories with many people and places, where a map helps most. */
export const STARTERS: PublicBook[] = [
  book('robert-louis-stevenson_treasure-island', 'Treasure Island', 'Robert Louis Stevenson'),
  book('bram-stoker_dracula', 'Dracula', 'Bram Stoker'),
  book('alexandre-dumas_the-three-musketeers_william-robson', 'The Three Musketeers', 'Alexandre Dumas'),
  book('jane-austen_pride-and-prejudice', 'Pride and Prejudice', 'Jane Austen'),
  book('jules-verne_around-the-world-in-eighty-days_george-makepeace-towle', 'Around the World in Eighty Days', 'Jules Verne'),
  book('alexandre-dumas_the-count-of-monte-cristo_chapman-and-hall', 'The Count of Monte Cristo', 'Alexandre Dumas'),
  book('leo-tolstoy_war-and-peace_louise-maude_aylmer-maude', 'War and Peace', 'Leo Tolstoy'),
  book('l-frank-baum_the-wonderful-wizard-of-oz', 'The Wonderful Wizard of Oz', 'L. Frank Baum'),
];

/** "Epub source for the Standard Ebooks edition of Emma, by Jane Austen. Translated by …" */
export function fromDescription(repo: string, description: string | null): PublicBook | null {
  const m = description?.match(/edition of (.+), by (.+?)(?:\.\s+(?:Translated|Edited|Illustrated)\b.*)?$/);
  return m ? { repo, title: m[1], author: m[2] } : null;
}

export async function searchPublicBooks(query: string, get: typeof fetch = fetch): Promise<PublicBook[]> {
  const words = query.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').trim();
  if (!words) return [];
  const res = await get(`https://api.github.com/search/repositories?q=${encodeURIComponent(`org:standardebooks in:name,description ${words}`)}&per_page=30`);
  if (res.status === 403 || res.status === 429) throw new Error('Too many searches just now. Try again in a minute.');
  if (!res.ok) throw new Error('The search didn’t work. Try again in a moment.');
  const { items } = await res.json() as { items: Array<{ name: string; description: string | null }> };
  return items.flatMap((r) => fromDescription(r.name, r.description) ?? []);
}

/** Download a book's pages and pack them as an EPUB, which then opens like any other. */
export async function downloadPublicBook({ repo, title }: PublicBook, onProgress: (done: number, total: number) => void = () => {}, get: typeof fetch = fetch): Promise<File> {
  const fetchText = async (path: string) => {
    for (let attempt = 0; ; attempt++) {
      const res = await get(`${RAW}/${repo}/HEAD/src/epub/${path}`).catch(() => null);
      if (res?.ok) return res.text();
      if (attempt >= 2 || res?.status === 404) throw new Error(`“${title}” couldn’t be downloaded. Check your connection and try again.`);
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  };
  const opf = await fetchText('content.opf');
  // Text only: no pictures, fonts or styles.
  const pages = [...opf.matchAll(/<item\b[^>]*\bhref="([^"]+\.xhtml)"/g)].map((m) => m[1]);
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  zip.file('META-INF/container.xml', '<container><rootfiles><rootfile full-path="epub/content.opf"/></rootfiles></container>');
  zip.file('epub/content.opf', opf);
  let done = 0;
  const waiting = [...pages];
  onProgress(0, pages.length);
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let path = waiting.shift(); path; path = waiting.shift()) {
      zip.file(`epub/${path}`, await fetchText(path));
      onProgress(++done, pages.length);
    }
  }));
  return new File([await zip.generateAsync({ type: 'arraybuffer' })], `${title}.epub`);
}
