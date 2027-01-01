'use client';

import { useEffect, useState } from 'react';
import { installPrompt, isAppleTouch } from '@/lib/pwa/install-prompt';

const KEY = 'bookbuddy::install-first-dismissed';

/**
 * On iPhones the home screen app keeps its books apart from Safari's, so the time to
 * install is before opening the first one. Safari also clears sites left alone for a week.
 */
export default function InstallFirst({ hasBooks }: { hasBooks: boolean }) {
  const [show, setShow] = useState(false);
  useEffect(() => { setShow(isAppleTouch() && !installPrompt.isStandalone() && !localStorage.getItem(KEY)); }, []);
  const [how, setHow] = useState(false);
  if (!show) return null;
  return (
    <section aria-labelledby="install-first" className="mx-auto mb-5 max-w-2xl rounded-xl border border-rust/40 bg-paper-raised pl-4 pr-1">
      <div className="flex items-center gap-1">
        <p id="install-first" className="min-w-0 flex-1 py-2 text-[13px] leading-snug text-ink">Add Cast Atlas to your Home Screen first. Books opened in Safari stay in Safari.</p>
        <button onClick={() => setHow(!how)} aria-expanded={how} className="min-h-11 flex-shrink-0 px-2 text-sm font-semibold text-rust">{how ? 'Hide' : 'How?'}</button>
        <button onClick={() => { localStorage.setItem(KEY, '1'); setShow(false); }} aria-label="Dismiss" className="h-11 w-11 flex-shrink-0 text-ink-soft">✕</button>
      </div>
      {how && <div className="pb-3 pr-3">
      <ol className="my-2 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-ink marker:text-ink-dim">
        <li>
          Tap Share{' '}
          <svg aria-hidden width="14" height="18" viewBox="0 0 16 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="inline align-[-3px]"><path d="M8 13V2M4.5 5.5 8 2l3.5 3.5M5 8H3a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1h-2" /></svg>
          {' '}in Safari. If you don’t see it, tap ••• first.
        </li>
        <li>Choose <strong>Add to Home Screen</strong>.</li>
        <li>Open Cast Atlas from there.</li>
      </ol>
      <p className="text-[13px] leading-relaxed text-ink-soft">
        {hasBooks
          ? 'Books you opened here stay in Safari. To take one along, choose “Save a copy” in My Books, then open that file in the app.'
          : 'Books you open in Safari don’t move to the app, and Safari may delete them if you don’t visit for a week.'}
      </p>
      </div>}
    </section>
  );
}
