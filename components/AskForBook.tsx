'use client';

import { useEffect, useState } from 'react';
import { sendReport } from '@/lib/library-inbox';
import { buildRequest } from '@/lib/report';
import { findShared, type SharedBook } from '@/lib/shared-library';

/** Most readers' own books are locked, so the library is what they can use. This says which books it lacks. */
export default function AskForBook({ searched, shared, onOpen }: { /** What the reader looked for, as a start. */ searched: string; shared: SharedBook[]; onOpen: (book: SharedBook) => void }) {
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [step, setStep] = useState<'ask' | 'sending' | 'sent'>('ask');
  const [problem, setProblem] = useState('');
  useEffect(() => { setTitle(searched); setStep('ask'); }, [searched]);
  const there = title.trim() ? findShared(title, shared) : undefined;

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || there) return;
    setProblem('');
    setStep('sending');
    try { await sendReport(buildRequest(title, author)); setStep('sent'); } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That couldn’t be sent. Try again later.');
      setStep('ask');
    }
  }

  const field = 'min-h-12 w-full rounded-xl border border-border bg-paper-raised px-3 text-base text-ink placeholder:text-ink-dim';
  const button = 'min-h-12 w-full rounded-xl text-[15px] font-semibold';
  if (step === 'sent') return (
    <div role="status" className="rounded-xl border border-border bg-paper-raised p-4">
      <p className="text-[15px] text-ink">Thank you! We know now that you’d like “{title.trim()}”. Look here again in a while.</p>
      <button onClick={() => { setTitle(''); setAuthor(''); setStep('ask'); }} className="mt-1 min-h-11 text-sm font-semibold text-rust">Ask for another</button>
    </div>
  );
  return (
    <form onSubmit={ask} className="space-y-2">
      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} aria-label="Title of the book" placeholder="Title" className={field} />
      <input value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={80} aria-label="Author of the book" placeholder="Author, if you know" className={field} />
      {problem && <p role="alert" className="text-[13px] text-danger">{problem}</p>}
      {there
        ? <button type="button" onClick={() => onOpen(there)} className={`${button} border border-rust text-rust`}>It’s here already. Open {there.title}</button>
        : <button type="submit" disabled={step === 'sending' || !title.trim()} className={`${button} bg-rust text-white disabled:opacity-50`}>{step === 'sending' ? 'Sending…' : 'Ask for this book'}</button>}
    </form>
  );
}
