'use client';

import { useBackToClose } from '@/lib/use-back-to-close';
import { useEffect, useState } from 'react';
import { loadBookState } from '@/lib/book-storage';
import { madeWith, modelName } from '@/lib/made-with';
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
const ABOUT: Record<ShareCheck['kind'], { says: (series: string) => string; send?: string }> = {
  new: { says: () => 'Your map, characters and recaps go in the public library, for anyone to open. None of the book’s text is included.', send: 'Share it' },
  better: { says: () => 'The library has this book, and yours is better: it has more chapters, or comes from a stronger AI model. None of the book’s text is included.', send: 'Share mine' },
  same: { says: () => 'The library has this book already. Send yours only if you corrected mistakes in it.', send: 'Send my corrections' },
  unfinished: { says: () => 'Only finished books go in the library, so nobody’s map stops halfway. You can share this one when its last chapter is analyzed.' },
  shorter: { says: () => 'The library has this book already, with more chapters than yours.' },
  part: { says: (series) => `The library has this book as part of “${series}”, where each book goes on from the one before. A single one doesn’t fit in.` },
};

export default function LibrarySubmitModal({ title, author, onClose }: Props) {
  useBackToClose(onClose);
  const [state, setState] = useState<StoredBookState | null>(null);
  const [check, setCheck] = useState<ShareCheck | null>(null);
  const [step, setStep] = useState<'ask' | 'sending' | 'sent'>('ask');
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

  const made = state && madeWith(state.snapshots);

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
          <p className="text-[15px] leading-relaxed text-ink">“{title}” was sent. Somebody looks at it first, then it appears in the library.</p>
        ) : (
          <>
            <div>
              <p className="text-[15px] font-medium text-ink">{title}</p>
              <p className="text-[13px] text-ink-soft">{author}</p>
              {made?.model && <p className="text-[13px] text-ink-soft">Made with {modelName(made.model)}{made.to ? `, ${new Date(`${made.to}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</p>}
            </div>
            {check ? <p className="text-[15px] leading-relaxed text-ink">{ABOUT[check.kind].says(check.kind === 'part' ? check.series : '')}</p> : !problem && <p className="text-[15px] text-ink-soft">Looking in the library…</p>}
            {check && ABOUT[check.kind].send && <p className="text-[13px] text-ink-soft">No account needed, and nothing about you is sent.</p>}
            {problem && <p role="alert" className="text-[13px] text-danger">{problem}</p>}
            {check && ABOUT[check.kind].send && (
              <button onClick={handleSubmit} disabled={step === 'sending'} className={`${button} bg-rust text-white disabled:opacity-50`}>{step === 'sending' ? 'Sending…' : ABOUT[check.kind].send}</button>
            )}
          </>
        )}
        {(step === 'sent' || (check && !ABOUT[check.kind].send)) && <button onClick={onClose} className={`${button} border border-border text-ink`}>Done</button>}
      </div>
    </div>
  );
}
