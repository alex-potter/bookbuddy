'use client';

import { useEffect, useState } from 'react';
import { loadBookState } from '@/lib/book-storage';
import { hasUpdate, ownCopy } from '@/lib/library-copy';
import { findBooks } from '@/lib/find-books';
import { downloadPublicBook, searchPublicBooks, STARTERS, type PublicBook } from '@/lib/public-books';
import { installPrompt } from '@/lib/pwa/install-prompt';
import { isShared, sharedBooks, type SharedBook } from '@/lib/shared-library';
import type { SavedBookEntry } from '@/types';
import AskForBook from './AskForBook';
import OpenFile from './OpenFile';

interface Props {
  /** The reader's own books. */
  saved: SavedBookEntry[];
  /** An ebook, or an export. */
  onFile: (file: File) => void | Promise<void>;
  parsing: boolean;
  /** A book of the library was downloaded: a new one, or an update of `mine`. */
  onShared: (file: File, entry: SharedBook, mine?: SavedBookEntry) => void | Promise<void>;
  onOpen: (mine: SavedBookEntry) => void;
}

const CLASSICS = 'Classics';
const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'That didn’t work. Try again in a moment.');

function BookRow({ title, author, note, disabled, onClick, onUpdate }: { title: string; author: string; note?: string; disabled: boolean; onClick: () => void; onUpdate?: () => void }) {
  return (
    <li className="flex items-stretch overflow-hidden rounded-xl border border-border bg-paper-raised">
      <button onClick={onClick} disabled={disabled} className="block min-h-14 min-w-0 flex-1 px-4 py-2.5 text-left disabled:opacity-50">
        <span className="block text-base font-medium leading-snug text-ink">{title}</span>
        <span className="block text-[13px] text-ink-soft" aria-live="polite">{note ?? author}</span>
      </button>
      {onUpdate && <button onClick={onUpdate} disabled={disabled} aria-label={`Update ${title}`} className="flex-shrink-0 border-l border-border px-4 text-sm font-semibold text-rust disabled:opacity-50">Update</button>}
    </li>
  );
}

export default function GithubLibrary({ saved, onFile, parsing, onShared, onOpen }: Props) {
  const [shared, setShared] = useState<SharedBook[] | null>(null);
  const [sharedError, setSharedError] = useState('');
  /** The chosen shelf, or '' for all. */
  const [shelf, setShelf] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<PublicBook[]>([]);
  const [searching, setSearching] = useState(false);
  const [publicError, setPublicError] = useState('');
  /** What is downloading, and what to say about it. */
  const [busy, setBusy] = useState<{ id: string; note: string } | null>(null);

  useEffect(() => { sharedBooks().then(setShared, (e) => { setShared([]); setSharedError(messageOf(e)); }); }, []);

  // Which of the reader's copies the library has something newer for. Only books in both are looked at.
  const [updates, setUpdates] = useState<Set<string>>(new Set());
  const copies = shared?.flatMap((entry) => { const mine = ownCopy(entry, saved); return mine ? [{ entry, mine }] : []; }) ?? [];
  const copiesKey = copies.map(({ entry, mine }) => `${entry.path} ${entry.sha} ${mine.title} ${mine.library?.sha ?? ''} ${mine.lastAnalyzedIndex}`).join('\n');
  useEffect(() => {
    let current = true;
    void (async () => {
      const found = new Set<string>();
      for (const { entry, mine } of copies) {
        const state = await loadBookState(mine.title, mine.author).catch(() => null);
        if (state && hasUpdate(entry, state)) found.add(entry.path);
      }
      if (current) setUpdates(found);
    })();
    return () => { current = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copiesKey]);

  async function download(entry: SharedBook, mine?: SavedBookEntry) {
    installPrompt.maybeShow('book-tap');
    setBusy({ id: entry.path, note: 'Downloading…' });
    setSharedError('');
    try {
      const res = await fetch(entry.downloadUrl);
      if (!res.ok) throw new Error(`“${entry.title}” couldn’t be downloaded. Try again in a moment.`);
      await onShared(new File([await res.blob()], `${entry.title}.castatlas`, { type: 'application/json' }), entry, mine);
    } catch (e) {
      setSharedError(messageOf(e));
    } finally {
      setBusy(null);
    }
  }

  async function openPublic(entry: PublicBook) {
    installPrompt.maybeShow('book-tap');
    setBusy({ id: entry.repo, note: 'Downloading…' });
    setPublicError('');
    try {
      await onFile(await downloadPublicBook(entry, (done, total) => setBusy({ id: entry.repo, note: `Downloading… ${Math.round((done / total) * 100)}%` })));
    } catch (e) {
      setPublicError(messageOf(e));
    } finally {
      setBusy(null);
    }
  }

  const asked = query.trim();
  // The classics are searched online, where only about ten searches a minute are free: wait for a pause in the typing.
  useEffect(() => {
    setFound([]);
    setPublicError('');
    setSearching(asked.length > 2);
    if (asked.length < 3) return;
    let current = true;
    const timer = setTimeout(() => {
      searchPublicBooks(asked).then((books) => { if (current) setFound(books); }, (err) => { if (current) setPublicError(messageOf(err)); })
        .finally(() => { if (current) setSearching(false); });
    }, 900);
    return () => { current = false; clearTimeout(timer); };
  }, [asked]);

  const shelves = [...new Set(shared?.flatMap((b) => b.shelf ?? []))].sort();
  const ready = asked ? findBooks(asked, shared ?? [], (b) => [b.title, b.author, ...(b.books ?? [])].join(' ')) : (shared ?? []).filter((b) => !shelf || b.shelf === shelf);
  const starters = findBooks(asked, STARTERS, (b) => `${b.title} ${b.author}`);
  const classics = (asked ? [...starters, ...found.filter((b) => !starters.some((s) => s.repo === b.repo))] : !shelf || shelf === CLASSICS ? STARTERS : [])
    .filter((b) => !shared || !isShared(b.title, shared));
  const nothing = !!asked && !!shared && !searching && !ready.length && !classics.length;

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      {!saved.length && (
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Know where everyone is in your book</h1>
          <p className="mt-1 text-[15px] text-ink-soft">Pick it, say how far you’ve read, and nothing after that is shown.</p>
        </div>
      )}
      <div className="space-y-3">
        <form role="search" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }}>
          <input
            type="search" value={query} onChange={(e) => setQuery(e.target.value)} enterKeyHint="search" autoComplete="off"
            aria-label="Search for a book" placeholder="Which book are you reading?"
            className="min-h-12 w-full rounded-xl border border-border bg-paper-raised px-4 text-base text-ink placeholder:text-ink-dim"
          />
        </form>
        {!asked && shelves.length > 0 && (
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 scrollbar-none">
            {['', ...shelves, CLASSICS].map((s) => (
              <button
                key={s} onClick={() => setShelf(s)} aria-pressed={shelf === s}
                className={`min-h-11 flex-shrink-0 rounded-full border px-4 text-sm font-medium ${shelf === s ? 'border-rust bg-rust text-white' : 'border-border text-ink'}`}
              >{s || 'All'}</button>
            ))}
          </div>
        )}
      </div>

      {sharedError && <p role="alert" className="text-[13px] text-danger">{sharedError}</p>}
      {!shared && <p className="text-[13px] text-ink-soft">Loading…</p>}
      {ready.length > 0 && <section>
        <h2 className="text-base font-semibold text-ink">Ready to explore</h2>
        <p className="mb-3 text-[13px] text-ink-soft">Shared by other readers, free, with nothing to set up.</p>
          <ul className="space-y-2">
            {ready.map((b) => {
              const mine = ownCopy(b, saved);
              const about = b.books ? `${b.author} · ${b.books.length} books: ${b.books.join(', ')}` : b.author;
              return (
                <BookRow
                  key={b.path} title={b.title} author={mine ? `${about} · in My Books` : about} note={busy?.id === b.path ? busy.note : undefined} disabled={!!busy || parsing}
                  onClick={() => (mine ? onOpen(mine) : download(b))} onUpdate={mine && updates.has(b.path) ? () => download(b, mine) : undefined}
                />
              );
            })}
          </ul>
      </section>}

      {(classics.length > 0 || publicError) && <section>
        <h2 className="text-base font-semibold text-ink">Free classics</h2>
        <p className="mb-3 text-[13px] text-ink-soft">The whole book, from Standard Ebooks. Google’s AI reads along with you, which takes a free key.</p>
        {publicError && <p role="alert" className="mb-2 text-[13px] text-danger">{publicError}</p>}
        <ul className="space-y-2">
          {classics.map((b) => (
            <BookRow key={b.repo} title={b.title} author={b.author} disabled={!!busy || parsing} onClick={() => openPublic(b)} note={busy?.id === b.repo ? busy.note : undefined} />
          ))}
        </ul>
      </section>}
      {asked && searching && <p role="status" className="text-[13px] text-ink-soft">Looking in the classics…</p>}

      <section>
        <h2 className="text-base font-semibold text-ink">{nothing ? `“${asked}” isn’t here yet` : 'Is yours missing?'}</h2>
        <p className="mb-3 text-[13px] text-ink-soft">Tell us what you’re reading. The most wanted books come first.</p>
        <AskForBook searched={nothing ? asked : ''} shared={shared ?? []} onOpen={(b) => { const mine = ownCopy(b, saved); if (mine) onOpen(mine); else void download(b); }} />
      </section>

      <section>
        <h2 className="text-base font-semibold text-ink">Open your own book</h2>
        <p className="mb-3 text-[13px] text-ink-soft">You need the book as a file, such as an EPUB. Most books bought for Kindle or borrowed in a library app are locked and can’t be opened. Google’s AI then reads along with you, for free, and never past where you are.</p>
        <OpenFile onFile={onFile} parsing={parsing} />
      </section>

    </div>
  );
}
