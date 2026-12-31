'use client';

import { normalizeTitle } from '@/lib/normalize-title';
import type { EbookChapter } from '@/types';

interface RangePickerProps {
  chapters: EbookChapter[];
  visible?: Set<number> | null;
  start: number;
  end: number;
  onStart: (index: number) => void;
  onEnd: (index: number) => void;
}

/** Uses the phone's own picker, which handles long lists better than anything custom. */
export function RangePicker({ chapters, visible, start, end, onStart, onEnd }: RangePickerProps) {
  const options = chapters.flatMap((ch, i) => visible && !visible.has(i) && i !== start && i !== end ? [] : [
    <option key={ch.id} value={i}>{normalizeTitle(ch.title)}</option>,
  ]);
  return (
    <div className="space-y-2">
      {([['From', start, onStart], ['To', end, onEnd]] as const).map(([label, value, onPick]) => (
        <label key={label} className="flex items-center gap-3 text-[13px] text-ink-soft">
          <span className="w-10 flex-shrink-0">{label}</span>
          <select value={value} onChange={(e) => onPick(Number(e.target.value))} className="h-12 min-w-0 flex-1 appearance-none truncate rounded-xl border border-border bg-paper-raised px-3 text-base text-ink">
            {options}
          </select>
        </label>
      ))}
    </div>
  );
}

interface Props {
  chapters: EbookChapter[];
  range: { start: number; end: number } | null;
  onRange: (range: { start: number; end: number }) => void;
  onDone: (range: { start: number; end: number }) => void;
}

/** For a new book: where the story starts and ends. */
export default function SetupChapters({ chapters, range, onRange, onDone }: Props) {
  const start = range?.start ?? 0, end = range?.end ?? chapters.length - 1;
  return (
    <div>
      <h2 className="text-base font-semibold text-ink">Where does the story start and end?</h2>
      <p className="mb-4 mt-1 text-[13px] leading-snug text-ink-soft">Forewords and appendices are left out already. Change it if something is wrong.</p>
      <RangePicker
        chapters={chapters} start={start} end={end}
        onStart={(i) => onRange({ start: i, end: Math.max(i, end) })} onEnd={(i) => onRange({ start: Math.min(start, i), end: i })}
      />
      <ul className="my-4">
        {chapters.map((ch, i) => (
          <li key={ch.id} className={`truncate py-1.5 text-sm ${i >= start && i <= end ? 'text-ink' : 'text-ink-dim line-through'}`}>{normalizeTitle(ch.title)}</li>
        ))}
      </ul>
      <button onClick={() => onDone({ start, end })} className="sticky bottom-3 min-h-12 w-full rounded-xl bg-rust text-sm font-semibold text-white shadow-lg">Looks right</button>
    </div>
  );
}
