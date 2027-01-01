'use client';

import { useBackToClose } from '@/lib/use-back-to-close';
import { useEffect, useState } from 'react';
import { loadBookState } from '@/lib/book-storage';
import { checkShare, type ShareCheck } from '@/lib/library-copy';
import { sendToLibrary } from '@/lib/library-inbox';
import { sharedBooks } from '@/lib/shared-library';
import { withoutBookText } from '@/lib/share-book';
import type { StoredBookState } from '@/types';

interface Props {
  title: string;
  author: string;
  onClose: () => void;
}

/** What can be said before sending, and whether it can be sent. */
const ABOUT: Record<ShareCheck['kind'], { says: (series: string) => string; send?: string; /** Asks what is better about it. */ ask?: true }> = {
  new: { says: () => 'Your map, characters and recaps go in the public library, for anyone to open. None of the book’s text is included.', send: 'Share it' },
  better: { says: () => 'The library has this book, and yours is better: it has more chapters, or a better AI read it. None of the book’s text is included.', send: 'Share mine' },
  same: { says: () => 'The library has this book already. If you fixed something, or read a chapter again, send yours so that everybody gets it.', send: 'Send my version', ask: true },
  unfinished: { says: () => 'Only finished books go in the library, so nobody’s map stops halfway. You can share this one when you reach its end.' },
  shorter: { says: () => 'The library has this book already, with more chapters than yours. If yours are better, send them.', send: 'Send my chapters', ask: true },
  part: { says: (series) => `The library has this book as part of “${series}”. If yours is better, send it.`, send: 'Send my version', ask: true },
};

export default function LibrarySubmitModal({ title, author, onClose }: Props) {
  useBackToClose(onClose);
  const [state, setState] = useState<StoredBookState | null>(null);
  const [check, setCheck] = useState<ShareCheck | null>(null);
  const [step, setStep] = useState<'ask' | 'sending' | 'sent'>('ask');
  const [note, setNote] = useState('');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    void (async () => {
      const own = await loadBookState(title, author).catch(() => null);
      if (!own) return setProblem('This book can’t be read from this device’s storage.');
      // Without the list it can still be sent: whoever checks it sees what the library has.
      setCheck(checkShare(title, author, own, await sharedBooks().catch(() => [])));
      setState(own);
    })();
  }, [title, author]);

  const asks = !!check && !!ABOUT[check.kind].ask;

  async function handleSubmit() {
    if (!state) return;
    setProblem('');
    setStep('sending');
    const payload = withoutBookText({
      version: 3,
      title,
      author,
      container: state.container,
      bookMeta: state.bookMeta!,
      snapshots: state.snapshots,
      result: state.result,
      ...(asks && { note: note.trim() }),
      ...(state.library && { basedOn: state.library }),
    });
    try {
      await sendToLibrary(payload);
      setStep('sent');
    } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That didn’t work. Try again in a moment.');
      setStep('ask');
    }
  }

  const button = 'min-h-12 w-full rounded-xl text-[15px] font-semibold';
  return (
    <div className="safe-screen fixed inset-0 z-50 flex items-center justify-center bg-black/70" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="share-title" onClick={(e) => e.stopPropagation()} className="mx-4 max-h-full w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-border bg-paper-raised p-5">
        <div className="flex items-start justify-between gap-2">
          <h2 id="share-title" className="pt-2 text-lg font-semibold leading-snug text-ink">{step === 'sent' ? 'Thank you!' : 'Share with other readers'}</h2>
          <button onClick={onClose} aria-label="Close" className="-mr-2 h-11 w-11 flex-shrink-0 text-ink-soft">✕</button>
        </div>

        {step === 'sent' ? (
          <p className="text-[15px] leading-relaxed text-ink">“{title}” was sent. Somebody looks at it first, then readers get it from the library.</p>
        ) : (
          <>
            <div>
              <p className="text-[15px] font-medium text-ink">{title}</p>
              <p className="text-[13px] text-ink-soft">{author}</p>
            </div>
            {check ? <p className="text-[15px] leading-relaxed text-ink">{ABOUT[check.kind].says(check.kind === 'part' ? check.series : '')}</p> : !problem && <p className="text-[15px] text-ink-soft">Looking in the library…</p>}
            {asks && (
              <label className="block text-sm text-ink-soft">
                What is better in yours?
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} placeholder="In chapter 5, Ron is on the train, not at the castle" className="mt-1.5 w-full rounded-xl border border-border bg-paper p-3 text-base text-ink placeholder:text-ink-dim" />
              </label>
            )}
            {check && ABOUT[check.kind].send && <p className="text-[13px] text-ink-soft">No account needed, and nothing about you is sent.</p>}
            {problem && <p role="alert" className="text-[13px] text-danger">{problem}</p>}
            {check && ABOUT[check.kind].send && (
              <button onClick={handleSubmit} disabled={step === 'sending' || (asks && !note.trim())} className={`${button} bg-rust text-white disabled:opacity-50`}>{step === 'sending' ? 'Sending…' : ABOUT[check.kind].send}</button>
            )}
          </>
        )}
        {(step === 'sent' || (check && !ABOUT[check.kind].send)) && <button onClick={onClose} className={`${button} border border-border text-ink`}>Done</button>}
      </div>
    </div>
  );
}
