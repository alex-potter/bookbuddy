'use client';

import Face from '@/components/ui/Face';
import type { Answer } from '@/lib/answer-doubt';
import type { Doubtful } from '@/lib/doubtful';
import { shortTitle } from '@/lib/normalize-title';
import { useBackToClose } from '@/lib/use-back-to-close';
import type { AnswerRecord } from '@/types';
import { useState } from 'react';

interface Props {
  doubts: Doubtful[];
  chapterTitles: string[];
  /** Places to offer instead, for someone who may not have been where the map says. */
  placesFor: (d: Extract<Doubtful, { kind: 'place' }>) => string[];
  onAnswer: (d: Doubtful, answer: Answer, said: { question: string; answer: string }) => void;
  /** Oldest first. */
  answers: AnswerRecord[];
  onUndo: (id: string) => void;
  startWithAnswers?: boolean;
  onClose: () => void;
}

const list = (names: string[]) => (names.length <= 3 ? names.join(names.length === 2 ? ' and ' : ', ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} others`);

type Choice = [label: string, answer: Answer];

/** The question, why it is asked, and the answers to choose from. */
function ask(d: Doubtful, chapterTitles: string[], placesFor: Props['placesFor']): { question: string; why: string; choices: Choice[]; people: string[] } {
  const chapter = `“${shortTitle(chapterTitles[d.chapter] ?? '')}”`;
  switch (d.kind) {
    case 'place': return {
      question: `${d.people.length > 1 ? 'Were' : 'Was'} ${list(d.people)} at ${d.at} in ${chapter}?`,
      why: `The chapter doesn’t seem to mention that place. Before, ${d.people.length > 1 ? 'they were' : 'the map had them'} at ${d.before}.`,
      choices: [['Yes, that’s right', { right: true }], ...placesFor(d).map((p): Choice => [`No, at ${p}`, { place: p }]), ['No, somewhere else', { place: null }]],
      people: d.people,
    };
    case 'nickname': return {
      question: `Who is called “${d.nickname}”?`, why: 'Both have it as a name.',
      choices: [...d.people.map((p): Choice => [p, { person: p }]), ['Both of them', { right: true }]], people: d.people,
    };
    case 'joined': return {
      question: `Are ${d.person} and ${d.other} the same person?`, why: `They were two people until ${chapter}, where they became one.`,
      choices: [['Yes, the same', { right: true }], ['No, two people', { wrong: true }]], people: [d.person, d.other],
    };
    case 'alive': return {
      question: `Is ${d.person} alive in ${chapter}?`, why: 'An earlier chapter said they had died.',
      choices: [['Yes, alive', { right: true }], ['No, still dead', { wrong: true }]], people: [d.person],
    };
  }
}

export const questionFor = (d: Doubtful, chapterTitles: string[]) => ask(d, chapterTitles, () => []).question;

/** Asks the reader about things the analysis may have mixed up, one at a time. Any answer is one tap, and can be taken back. */
export default function DoubtSheet({ doubts, chapterTitles, placesFor, onAnswer, answers, onUndo, startWithAnswers = false, onClose }: Props) {
  useBackToClose(onClose);
  const [listing, setListing] = useState(startWithAnswers);
  const d = doubts[0];
  const last = answers[answers.length - 1];
  const q = d && ask(d, chapterTitles, placesFor);
  const small = 'min-h-11 text-[13px] text-ink-soft';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="doubt-title" onClick={(e) => e.stopPropagation()} className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-border bg-paper-raised p-5 sm:rounded-2xl" style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}>
        <div className="mb-2 flex items-center justify-between gap-2">
          {listing
            ? <p className="text-[13px] text-ink-soft">{doubts.length ? `${doubts.length} still to check` : 'Nothing left to check'}</p>
            : last
              ? <button onClick={() => onUndo(last.id)} className="-ml-2 min-h-11 px-2 text-sm font-medium text-rust">‹ Undo last answer</button>
              : <p className="text-[13px] text-ink-soft">{doubts.length > 1 ? `${doubts.length} things to check` : 'One thing to check'}</p>}
          <button onClick={onClose} aria-label="Close" className="-mr-2 h-11 w-11 flex-shrink-0 text-ink-soft">✕</button>
        </div>

        {listing ? (
          <>
            <h2 id="doubt-title" className="mb-3 text-lg font-semibold leading-snug text-ink">Your answers</h2>
            {answers.length === 0 && <p className="mb-3 text-sm text-ink-soft">You haven’t answered anything yet.</p>}
            <ul className="divide-y divide-border">
              {[...answers].reverse().map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm leading-snug text-ink">{a.question}</span>
                    <span className="block text-[13px] text-ink-soft">{a.answer}</span>
                  </span>
                  <button onClick={() => { onUndo(a.id); setListing(false); }} className="min-h-11 flex-shrink-0 rounded-full border border-border px-4 text-[13px] text-ink">Change</button>
                </li>
              ))}
            </ul>
            <button onClick={() => (d ? setListing(false) : onClose())} className="mt-3 min-h-12 w-full rounded-xl bg-rust text-sm font-semibold text-white">{d ? 'Go to the questions' : 'Done'}</button>
          </>
        ) : d && q ? (
          <>
            {last && <p className="mb-2 text-[13px] text-ink-soft">{doubts.length > 1 ? `${doubts.length} left to check` : 'One left to check'}</p>}
            <div className="mb-3 flex gap-1.5">{q.people.slice(0, 6).map((p) => <Face key={p} name={p} size={36} />)}</div>
            <h2 id="doubt-title" className="text-lg font-semibold leading-snug text-ink">{q.question}</h2>
            <p className="mb-4 mt-1.5 text-sm leading-relaxed text-ink-soft">{q.why}</p>
            <div className="space-y-2">
              {q.choices.map(([label, answer]) => (
                <button key={label} onClick={() => onAnswer(d, answer, { question: q.question, answer: label })} className="flex min-h-12 w-full items-center rounded-xl border border-border px-4 py-2 text-left text-sm font-medium text-ink active:bg-paper-dark">{label}</button>
              ))}
            </div>
            <div className="mt-2 flex justify-between">
              <button onClick={onClose} className={small}>Ask me later</button>
              {answers.length > 0 && <button onClick={() => setListing(true)} className={small}>See my answers</button>}
            </div>
          </>
        ) : (
          <>
            <h2 id="doubt-title" className="text-lg font-semibold text-ink">All checked, thank you</h2>
            <p className="mb-4 mt-1.5 text-sm text-ink-soft">You can change an answer at any time: open the ⋮ menu and tap “My answers”.</p>
            <button onClick={onClose} className="min-h-12 w-full rounded-xl bg-rust text-sm font-semibold text-white">Done</button>
            {answers.length > 0 && <button onClick={() => setListing(true)} className={`${small} mt-1 w-full`}>See my answers</button>}
          </>
        )}
      </div>
    </div>
  );
}
