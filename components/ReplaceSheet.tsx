'use client';

import type { Obstacle } from '@/lib/library-copy';
import { useBackToClose } from '@/lib/use-back-to-close';

interface Props {
  title: string;
  fromLibrary: boolean;
  /** Why the reader's copy can't be replaced, if it can't. */
  obstacle?: Obstacle;
  onReplace: () => void;
  onKeep: () => void;
  onClose: () => void;
}

/** Asked when a book arrives that the reader has already. Nothing of theirs is replaced without this. */
export default function ReplaceSheet({ title, fromLibrary, obstacle, onReplace, onKeep, onClose }: Props) {
  useBackToClose(onClose);
  const from = fromLibrary ? 'the library’s' : 'the file’s';
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="replace-title" onClick={(e) => e.stopPropagation()} className="safe-bottom w-full max-w-md space-y-3 rounded-t-2xl border border-border bg-paper-raised p-5">
        <h2 id="replace-title" className="text-lg font-semibold leading-snug text-ink">{obstacle ? `You already have “${title}”` : fromLibrary ? `Update “${title}”?` : `You already have “${title}”`}</h2>
        <p className="text-[15px] leading-relaxed text-ink">
          {obstacle === 'shorter' ? `Your copy goes further than ${from}, so it stays as it is.`
            : obstacle === 'edition' ? `Its chapters are different from ${from}, so your place wouldn’t fit. To switch, delete your copy in My Books first.`
            : `Your place in the book stays. The people, places and recaps are replaced by ${from}, and so are any corrections you made.`}
        </p>
        {!obstacle && <button onClick={onReplace} className="min-h-12 w-full rounded-xl bg-rust text-[15px] font-semibold text-white">{fromLibrary ? 'Update' : 'Replace, and keep my place'}</button>}
        <button onClick={onKeep} className="min-h-12 w-full rounded-xl border border-border text-[15px] font-semibold text-ink">Open my copy</button>
      </div>
    </div>
  );
}
