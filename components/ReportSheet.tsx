'use client';

import { useState } from 'react';
import { buildReport, reportUrl } from '@/lib/report';
import { useBackToClose } from '@/lib/use-back-to-close';

interface Props {
  book: { title: string; author: string; chapters: Array<{ title: string; text: string }>; doubts?: string[] };
  onClose: () => void;
}

/** Tells the developers about a book that was read badly. Shows exactly what is sent. */
export default function ReportSheet({ book, onClose }: Props) {
  useBackToClose(onClose);
  const [what, setWhat] = useState('');
  const [open, setOpen] = useState(false);
  const report = buildReport(book, what);
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="report-title" onClick={(e) => e.stopPropagation()} className="max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-t-2xl border border-border bg-paper-raised p-5 safe-bottom sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3">
          <h2 id="report-title" className="pt-2 text-lg font-semibold text-ink">Something looks wrong</h2>
          <button onClick={onClose} aria-label="Close" className="-mr-2 h-11 w-11 flex-shrink-0 text-ink-soft">✕</button>
        </div>
        <label className="block text-sm text-ink-soft">
          What did you expect?
          <textarea value={what} onChange={(e) => setWhat(e.target.value)} rows={3} placeholder="The chapters are joined together" className="mt-1.5 w-full rounded-lg border border-border bg-paper p-3 text-base text-ink placeholder:text-ink-dim" />
        </label>
        <p className="text-[13px] leading-relaxed text-ink-soft">The report has the book’s title, and the names and lengths of its chapters. It holds none of the book’s text. It is public, under your GitHub name.</p>
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="min-h-11 text-[13px] text-rust">{open ? 'Hide the report' : 'See the whole report'}</button>
        {open && <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-paper-dark p-3 text-xs text-ink">{report.body}</pre>}
        <a href={reportUrl(report)} target="_blank" rel="noopener noreferrer" onClick={onClose} className="flex min-h-12 w-full items-center justify-center rounded-xl bg-rust px-4 text-sm font-semibold text-white">Continue on GitHub</a>
      </div>
    </div>
  );
}
