'use client';

import Face from '@/components/ui/Face';
import type { Answer } from '@/lib/answer-doubt';
import type { Doubtful } from '@/lib/doubtful';
import { shortTitle } from '@/lib/normalize-title';
import { useBackToClose } from '@/lib/use-back-to-close';

interface Props {
  doubts: Doubtful[];
  chapterTitles: string[];
  /** Places to offer instead, for someone who may not have been where the map says. */
  placesFor: (d: Extract<Doubtful, { kind: 'place' }>) => string[];
  onAnswer: (d: Doubtful, answer: Answer) => void;
  onClose: () => void;
}

const list = (names: string[]) => (names.length <= 3 ? names.join(names.length === 2 ? ' and ' : ', ') : `${names.slice(0, 2).join(', ')} and ${names.length - 2} others`);

/** Asks the reader about things the analysis may have mixed up, one at a time. Any answer is one tap. */
export default function DoubtSheet({ doubts, chapterTitles, placesFor, onAnswer, onClose }: Props) {
  useBackToClose(onClose);
  const d = doubts[0];
  if (!d) return null;
  const chapter = `“${shortTitle(chapterTitles[d.chapter] ?? '')}”`;
  const people = d.kind === 'place' || d.kind === 'nickname' ? d.people : d.kind === 'joined' ? [d.person, d.other] : [d.person];

  const [question, why, answers]: [string, string, Array<[string, Answer]>] = (() => {
    switch (d.kind) {
      case 'place': return [
        `${d.people.length > 1 ? 'Were' : 'Was'} ${list(d.people)} at ${d.at} in ${chapter}?`,
        `The chapter doesn’t seem to mention that place. Before, ${d.people.length > 1 ? 'they were' : 'the map had them'} at ${d.before}.`,
        [['Yes, that’s right', { right: true }], ...placesFor(d).map((p): [string, Answer] => [`No, at ${p}`, { place: p }]), ['No, somewhere else', { place: null }]],
      ];
      case 'nickname': return [
        `Who is called “${d.nickname}”?`, 'Both have it as a name.',
        [...d.people.map((p): [string, Answer] => [p, { person: p }]), ['Both of them', { right: true }]],
      ];
      case 'joined': return [
        `Are ${d.person} and ${d.other} the same person?`, `They were two people until ${chapter}, where they became one.`,
        [['Yes, the same', { right: true }], ['No, two people', { wrong: true }]],
      ];
      case 'alive': return [
        `Is ${d.person} alive in ${chapter}?`, 'An earlier chapter said they had died.',
        [['Yes, alive', { right: true }], ['No, still dead', { wrong: true }]],
      ];
    }
  })();

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="doubt-title" onClick={(e) => e.stopPropagation()} className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-border bg-paper-raised p-5 sm:rounded-2xl" style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}>
        <div className="mb-2 flex items-center justify-between">
          <p className="text-[13px] text-ink-soft">{doubts.length > 1 ? `${doubts.length} things to check` : 'One thing to check'}</p>
          <button onClick={onClose} aria-label="Close" className="-mr-2 h-11 w-11 text-ink-soft">✕</button>
        </div>
        <div className="mb-3 flex gap-1.5">{people.slice(0, 6).map((p) => <Face key={p} name={p} size={36} />)}</div>
        <h2 id="doubt-title" className="text-lg font-semibold leading-snug text-ink">{question}</h2>
        <p className="mb-4 mt-1.5 text-sm leading-relaxed text-ink-soft">{why}</p>
        <div className="space-y-2">
          {answers.map(([label, answer]) => (
            <button key={label} onClick={() => onAnswer(d, answer)} className="flex min-h-12 w-full items-center rounded-xl border border-border px-4 py-2 text-left text-sm font-medium text-ink active:bg-paper-dark">{label}</button>
          ))}
        </div>
        <button onClick={onClose} className="mt-2 min-h-11 w-full text-[13px] text-ink-soft">Ask me later</button>
      </div>
    </div>
  );
}
