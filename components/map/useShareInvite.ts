import { useEffect, useMemo, useState } from 'react';
import { isBetter, madeWith } from '@/lib/made-with';
import { findShared, sharedBooks } from '@/lib/shared-library';
import type { Snapshot } from '@/types';

const KEY = 'bookbuddy::share-answered';
const answered = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };

/**
 * Whether to invite the reader to share a book they finished: because the library lacks it, or because
 * theirs was made with a better model. Asked once per book and model.
 */
export function useShareInvite(title: string | undefined, finished: boolean, snapshots: Snapshot[]): { invited: 'new' | 'better' | null; answer: () => void } {
  const [invited, setInvited] = useState<'new' | 'better' | null>(null);
  const mine = useMemo(() => madeWith(snapshots), [snapshots]);
  const asked = `${title}::${mine.model ?? ''}`;
  useEffect(() => {
    setInvited(null);
    if (!finished || !title || answered().includes(asked)) return;
    let current = true;
    // Without a connection there is no way to share either, so don't ask.
    sharedBooks().then((books) => {
      const theirs = findShared(title, books);
      if (!current) return;
      // Readers who said no to a book the library lacks aren't asked again.
      setInvited(theirs ? (isBetter(mine, theirs.madeWith) ? 'better' : null) : answered().includes(title) ? null : 'new');
    }, () => {});
    return () => { current = false; };
  }, [title, finished, asked, mine]);
  const answer = () => {
    setInvited(null);
    if (title) try { localStorage.setItem(KEY, JSON.stringify([...new Set([...answered(), title, asked])])); } catch { /* asked again next time */ }
  };
  return { invited, answer };
}
