'use client';

import { useEffect, useState } from 'react';
import { downloadPublicBook, searchPublicBooks, STARTERS, type PublicBook } from '@/lib/public-books';
import { installPrompt } from '@/lib/pwa/install-prompt';
import { isShared, sharedBooks, type SharedBook } from '@/lib/shared-library';

interface Props {
  onFile: (file: File) => void | Promise<void>;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'That didn’t work. Try again in a moment.');

function BookRow({ title, author, note, disabled, onClick }: { title: string; author: string; note?: string; disabled: boolean; onClick: () => void }) {
  return (
    <li>
      <button onClick={onClick} disabled={disabled} className="block min-h-14 w-full rounded-xl border border-border bg-paper-raised px-4 py-2.5 text-left disabled:opacity-50">
        <span className="block text-base font-medium leading-snug text-ink">{title}</span>
        <span className="block text-[13px] text-ink-soft" aria-live="polite">{note ?? author}</span>
      </button>
    </li>
  );
}

export default function GithubLibrary({ onFile }: Props) {
  const [shared, setShared] = useState<SharedBook[] | null>(null);
  const [sharedError, setSharedError] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<PublicBook[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [publicError, setPublicError] = useState('');
  /** What is downloading, and what to say about it. */
  const [busy, setBusy] = useState<{ id: string; note: string } | null>(null);

  useEffect(() => { sharedBooks().then(setShared, (e) => { setShared([]); setSharedError(messageOf(e)); }); }, []);

  async function openShared(entry: SharedBook) {
    installPrompt.maybeShow('book-tap');
    setBusy({ id: entry.path, note: 'Downloading…' });
    setSharedError('');
    try {
      const res = await fetch(entry.downloadUrl);
      if (!res.ok) throw new Error(`“${entry.title}” couldn’t be downloaded. Try again in a moment.`);
      await onFile(new File([await res.blob()], `${entry.title}.castatlas`, { type: 'application/json' }));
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
      <section>
        <h2 className="text-base font-semibold text-ink">Ready to explore</h2>
        <p className="mb-3 text-[13px] text-ink-soft">Finished and shared by other readers. No AI key needed.</p>
        {sharedError && <p role="alert" className="mb-2 text-[13px] text-danger">{sharedError}</p>}
        {!shared ? <p className="text-[13px] text-ink-soft">Loading…</p> : (
          <ul className="space-y-2">
            {shared.map((b) => <BookRow key={b.path} title={b.title} author={b.books ? `${b.author} · ${b.books.length} books: ${b.books.join(', ')}` : b.author} note={busy?.id === b.path ? busy.note : undefined} disabled={!!busy} onClick={() => openShared(b)} />)}
          </ul>
        )}
      </section>

      <section>
        <h2 className="text-base font-semibold text-ink">Public books to read</h2>
        <p className="mb-3 text-[13px] text-ink-soft">Free classics from Standard Ebooks, mapped as you read. When you finish one, you can add it to the list above.</p>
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
                key={b.repo} title={b.title} author={b.author} disabled={!!busy} onClick={() => openPublic(b)}
                note={busy?.id === b.repo ? busy.note : shared && isShared(b.title, shared) ? `${b.author} · already in the list above` : undefined}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
