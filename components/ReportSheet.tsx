'use client';

import { useState } from 'react';
import { sendReport } from '@/lib/library-inbox';
import { buildReport } from '@/lib/report';
import type { LibraryVersion } from '@/types';
import { useBackToClose } from '@/lib/use-back-to-close';

interface Props {
  book: { title: string; author: string; chapters: Array<{ title: string; text: string }>; doubts?: string[] };
  chapter?: string;
  library?: LibraryVersion;
  /** Opens the dialog that sends the reader's own version. */
  onSendMine?: () => void;
  onClose: () => void;
}

/** Tells the developers about a book that was read badly. Shows exactly what is sent. */
export default function ReportSheet({ book, chapter, library, onSendMine, onClose }: Props) {
  useBackToClose(onClose);
  const [what, setWhat] = useState('');
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'ask' | 'sending' | 'sent'>('ask');
  const [problem, setProblem] = useState('');
  const report = buildReport(book, what, { chapter, library });
  async function send() {
    setProblem('');
    setStep('sending');
    try { await sendReport(report); setStep('sent'); } catch (err) {
      setProblem(err instanceof Error ? err.message : 'That couldn’t be sent. Try again later.');
      setStep('ask');
    }
  }
  const button = 'min-h-12 w-full rounded-xl text-[15px] font-semibold';
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="report-title" onClick={(e) => e.stopPropagation()} className="max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl border border-border bg-paper-raised p-5 safe-bottom sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <h2 id="report-title" className="pt-2 text-lg font-semibold text-ink">{step === 'sent' ? 'Thank you!' : 'Something looks wrong'}</h2>
          <button onClick={onClose} aria-label="Close" className="-mr-2 h-11 w-11 flex-shrink-0 text-ink-soft">✕</button>
        </div>
        {step === 'sent' ? <>
        <p className="text-[15px] leading-relaxed text-ink">Your report was sent. It helps to get the next books right.</p>
        <button onClick={onClose} className={`${button} border border-border text-ink`}>Done</button>
        </> : <>
        <label className="block text-sm text-ink-soft">
          What is wrong, and in which chapter?
          <textarea value={what} onChange={(e) => setWhat(e.target.value)} rows={3} placeholder="In chapter 5, Ron is on the train, not at the castle" className="mt-1.5 w-full rounded-lg border border-border bg-paper p-3 text-base text-ink placeholder:text-ink-dim" />
        </label>
        <p className="text-[13px] leading-relaxed text-ink-soft">The report has the book’s title, the chapter you’re looking at, and the names and lengths of all chapters. It holds none of the book’s text and nothing about you, and anyone can read it.</p>
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="min-h-11 text-[13px] text-rust">{open ? 'Hide the report' : 'See the whole report'}</button>
        {open && <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-paper-dark p-3 text-xs text-ink">{report.body}</pre>}
        {problem && <p role="alert" className="text-[13px] text-danger">{problem}</p>}
        <button onClick={send} disabled={step === 'sending' || !what.trim()} className={`${button} bg-rust text-white disabled:opacity-50`}>{step === 'sending' ? 'Sending…' : 'Send'}</button>
        {onSendMine && <button onClick={onSendMine} className={`${button} border border-border text-ink`}>I fixed it myself. Send my version</button>}
        </>}
      </div>
    </div>
  );
}
