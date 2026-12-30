'use client';

import { useEffect, useState } from 'react';
import { costPerChapter, geminiLimit } from '@/lib/gemini-usage';
import { freeRequestsReturn } from '@/lib/llm-requests';
import { useBackToClose } from '@/lib/use-back-to-close';

const PROJECTS_URL = 'https://aistudio.google.com/projects';
/** The smallest amount Google usually lets people add. */
const LEAST = 5;

interface Props {
  onClose: () => void;
  /** The key works again. */
  onReady: () => void;
}

/** What to do when the free requests or the credit run out: wait, or add credit with Google. */
export default function ReadMoreSheet({ onClose, onReady }: Props) {
  useBackToClose(onClose);
  const [limit] = useState(() => geminiLimit());
  const [{ cost, measured }] = useState(costPerChapter);
  const [step, setStep] = useState<'choose' | 'credit'>(limit === 'credit' ? 'credit' : 'choose');
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState('');
  const [ready, setReady] = useState(false);
  useEffect(() => { if (ready) { const t = setTimeout(onReady, 1200); return () => clearTimeout(t); } }, [ready, onReady]);

  const chapters = Math.floor(LEAST / cost / 10) * 10;

  async function check() {
    setChecking(true);
    setMessage('');
    try {
      const { checkGeminiCredit } = await import('@/lib/ai-client');
      const result = await checkGeminiCredit();
      if (result === 'ready') setReady(true);
      setMessage({
        ready: 'Your key works. You can go on reading.',
        'not-yet': 'Google still counts this key as free. It can take a few minutes. Also check that you added credit to the project your key belongs to.',
        'no-credit': 'Google says there is no credit yet. A payment can take a few minutes to arrive.',
      }[result]);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'That didn’t work. Try again in a moment.');
    } finally {
      setChecking(false);
    }
  }

  const main = 'flex min-h-12 w-full items-center justify-center rounded-xl bg-rust px-4 text-sm font-semibold text-white disabled:opacity-50';
  const other = 'flex min-h-12 w-full items-center justify-center rounded-xl border border-border px-4 text-sm text-ink disabled:opacity-50';

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="read-more-title" onClick={(e) => e.stopPropagation()} className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-border bg-paper-raised p-5 safe-bottom sm:rounded-2xl">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 id="read-more-title" className="pt-2 text-lg font-semibold text-ink">
            {step === 'credit' ? (limit === 'credit' ? 'Your credit is used up' : 'Add credit with Google') : limit === 'free' ? 'That’s all the free reading for today' : 'Read more in a day'}
          </h2>
          <button onClick={onClose} aria-label="Close" className="-mr-2 h-11 w-11 flex-shrink-0 text-ink-soft">✕</button>
        </div>

        {step === 'choose' ? (
          <div className="space-y-5 text-sm leading-relaxed text-ink-soft">
            <section className="space-y-3">
              <p>
                <strong className="text-ink">Free:</strong> {limit === 'free' ? `you can go on at ${freeRequestsReturn()}. Everything read so far is saved.` : 'Google gives you a number of free requests each day. When one model runs out, Cast Atlas switches to another by itself.'}
              </p>
              {limit === 'free' && <button onClick={onClose} className={main}>I’ll wait</button>}
            </section>
            <section className="space-y-3">
              <p>
                <strong className="text-ink">Paid:</strong> with credit you can read whole books at once. {measured ? 'Going by the chapters you’ve read' : 'For a long novel'}, ${LEAST} is enough for roughly {chapters} chapters.
              </p>
              <button onClick={() => setStep('credit')} className={limit === 'free' ? other : main}>See how it works</button>
            </section>
          </div>
        ) : (
          <div className="space-y-4 text-sm leading-relaxed text-ink-soft">
            <p>You pay Google directly. Cast Atlas never sees your card or takes any money.</p>
            <ol className="list-decimal space-y-2.5 pl-5 marker:text-ink-dim">
              <li>Open Google AI Studio and find the project your key belongs to.</li>
              <li>{limit === 'credit' ? 'Add credit.' : <>Choose <strong className="text-ink">Set up billing</strong> and add credit.</>} The least is usually ${LEAST}, about {chapters} chapters.</li>
              <li>Leave <strong className="text-ink">auto-reload</strong> off, and set a <strong className="text-ink">monthly spend cap</strong>. Google may go over the cap by a few minutes of use.</li>
              <li>Come back here and check your key.</li>
            </ol>
            <div className="space-y-1.5 rounded-xl border border-amber/40 bg-amber/10 p-3 text-[13px] text-ink">
              <p><strong>Before you pay:</strong> Google normally doesn’t refund credit, and it expires after 12 months.</p>
              <p>When it is used up, this key stops working until you add more. It doesn’t go back to being free.</p>
            </div>
            <a href={PROJECTS_URL} target="_blank" rel="noopener noreferrer" className={main}>Open Google AI Studio</a>
            <button onClick={check} disabled={checking || ready} className={other}>{checking ? 'Checking…' : 'I’ve added credit. Check my key'}</button>
            <p role="status" className={`min-h-5 text-[13px] ${ready ? 'text-ok' : 'text-ink'}`}>{message}</p>
            {limit === 'credit' && <p className="text-[13px]">To read for free again, make a key in a project without billing and save it in Settings.</p>}
            <p className="text-xs text-ink-dim">Chapter numbers are an estimate from Google’s prices on 30 December 2026.</p>
          </div>
        )}
      </div>
    </div>
  );
}
