'use client';

import { useEffect, useRef, useState } from 'react';
import { loadBookState } from '@/lib/book-storage';
import { hasUpdate, ownCopy } from '@/lib/library-copy';
import { downloadPublicBook, searchPublicBooks, STARTERS, type PublicBook } from '@/lib/public-books';
import { installPrompt } from '@/lib/pwa/install-prompt';
import { isShared, sharedBooks, type SharedBook } from '@/lib/shared-library';
import type { SavedBookEntry } from '@/types';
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
  const own = useRef<HTMLElement>(null);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<PublicBook[] | null>(null);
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

  async function search(e: React.FormEvent) {
    e.preventDefault();
    setPublicError('');
    if (!query.trim()) return setFound(null);
    setSearching(true);
    try {
      setFound(await searchPublicBooks(query));
    } catch (err) {
      setPublicError(messageOf(err));
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      {!saved.length && (
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Know where everyone is in your book</h1>
          <p className="mt-1 text-[15px] text-ink-soft">Pick it, say how far you’ve read, and nothing after that is shown.</p>
        </div>
      )}
      <section>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">Ready to explore</h2>
          <button onClick={() => own.current?.scrollIntoView({ behavior: 'smooth' })} className="-my-1 min-h-11 text-sm font-semibold text-rust">My book isn’t here</button>
        </div>
        <p className="mb-3 text-[13px] text-ink-soft">Shared by other readers, free, with nothing to set up.</p>
        {sharedError && <p role="alert" className="mb-2 text-[13px] text-danger">{sharedError}</p>}
        {!shared ? <p className="text-[13px] text-ink-soft">Loading…</p> : (
          <ul className="space-y-2">
            {shared.map((b) => {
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
        )}
      </section>

      <section ref={own}>
        <h2 className="text-base font-semibold text-ink">Open your own book</h2>
        <p className="mb-3 text-[13px] text-ink-soft">You need the book as a file, such as an EPUB. Most books bought for Kindle or borrowed in a library app are locked and can’t be opened. Google’s AI then reads along with you, for free, and never past where you are.</p>
        <OpenFile onFile={onFile} parsing={parsing} />
      </section>

      <section>
        <h2 className="text-base font-semibold text-ink">Public books to read</h2>
        <p className="mb-3 text-[13px] text-ink-soft">Free classics from Standard Ebooks. They are mapped as you read.</p>
        <form onSubmit={search} className="mb-3 flex gap-2">
          <input
            type="search" value={query} aria-label="Search by title or author" placeholder="Title or author"
            onChange={(e) => { setQuery(e.target.value); if (!e.target.value) setFound(null); }}
            className="min-h-11 min-w-0 flex-1 rounded-lg border border-border bg-paper-raised px-3 text-base text-ink placeholder:text-ink-dim"
          />
          <button type="submit" disabled={searching} className="min-h-11 rounded-lg bg-rust px-4 text-sm font-semibold text-white disabled:opacity-50">{searching ? 'Searching…' : 'Search'}</button>
        </form>
        {publicError && <p role="alert" className="mb-2 text-[13px] text-danger">{publicError}</p>}
        {found?.length === 0 ? <p className="text-[13px] text-ink-soft">No public book matches that.</p> : (
          <ul className="space-y-2">
            {(found ?? STARTERS).map((b) => (
              <BookRow
                key={b.repo} title={b.title} author={b.author} disabled={!!busy || parsing} onClick={() => openPublic(b)}
                note={busy?.id === b.repo ? busy.note : shared && isShared(b.title, shared) ? `${b.author} · already in the list above` : undefined}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
