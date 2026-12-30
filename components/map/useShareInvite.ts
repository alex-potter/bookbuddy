import { useEffect, useState } from 'react';
import { isShared, sharedBooks } from '@/lib/shared-library';

const KEY = 'bookbuddy::share-answered';
const answered = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; } };

/** Whether to invite the reader to share a book they finished: once per book, and only if the library lacks it. */
export function useShareInvite(title: string | undefined, finished: boolean): { invited: boolean; answer: () => void } {
  const [invited, setInvited] = useState(false);
  useEffect(() => {
    setInvited(false);
    if (!finished || !title || answered().includes(title)) return;
    let current = true;
    // Without a connection there is no way to share either, so don't ask.
    sharedBooks().then((books) => { if (current) setInvited(!isShared(title, books)); }, () => {});
    return () => { current = false; };
  }, [title, finished]);
  const answer = () => {
    setInvited(false);
    if (title) try { localStorage.setItem(KEY, JSON.stringify([...answered(), title])); } catch { /* asked again next time */ }
  };
  return { invited, answer };
}
