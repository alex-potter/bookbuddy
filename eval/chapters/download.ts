/**
 * Downloads the public-domain books the chapter test uses, from Standard Ebooks. Their
 * files say which are chapters, so the right answer is known. Already downloaded books are kept.
 *
 *   npm run eval:chapters:download
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { downloadPublicBook } from '../../lib/public-books';
import { BOOKS } from './books';

async function main() {
  const dir = join(import.meta.dirname ?? __dirname, 'cache');
  mkdirSync(dir, { recursive: true });
  const waiting = BOOKS.filter((repo) => !existsSync(join(dir, `${repo}.epub`)));
  console.log(`${BOOKS.length - waiting.length} here, ${waiting.length} to download`);
  await Promise.all(Array.from({ length: 5 }, async () => {
    for (let repo = waiting.shift(); repo; repo = waiting.shift()) {
      try {
        const file = await downloadPublicBook({ repo, title: repo, author: '' });
        writeFileSync(join(dir, `${repo}.epub`), Buffer.from(await file.arrayBuffer()));
      } catch (err) {
        console.log(`${repo}: ${err instanceof Error ? err.message : err}`);
      }
    }
  }));
  console.log('done');
}

void main();
