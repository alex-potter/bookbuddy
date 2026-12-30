'use client';

import { useCallback, useEffect, useState } from 'react';
import { currentVersion, downloadUpdate, findUpdate, installUpdate, updateLater, whatsNew, type Update } from '@/lib/app-update';
import { useBackToClose } from '@/lib/use-back-to-close';

/** What is new, and the button that installs it. */
export function UpdateSheet({ update, onLater, onClose }: { update: Update; onLater?: () => void; onClose: () => void }) {
  useBackToClose(onClose);
  const [state, setState] = useState<'offer' | 'downloading' | 'ready'>('offer');
  const [percent, setPercent] = useState(0);
  const [message, setMessage] = useState('');

  const install = useCallback(async () => {
    try {
      const needsPermission = await installUpdate();
      setMessage(needsPermission ? 'Allow Cast Atlas to install apps, come back here, and tap Install.' : '');
    } catch (err) {
      setState('offer');
      setMessage(err instanceof Error ? err.message : 'The update couldn’t be installed.');
    }
  }, []);

  async function start() {
    if (state === 'ready') return install();
    setMessage('');
    setPercent(0);
    setState('downloading');
    try {
      await downloadUpdate(update, setPercent);
      setState('ready');
      await install();
    } catch (err) {
      setState('offer');
      setMessage(err instanceof Error ? err.message : 'The update couldn’t be downloaded.');
    }
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="update-title" onClick={(e) => e.stopPropagation()} className="flex max-h-[88dvh] w-full max-w-md flex-col rounded-t-2xl border border-border bg-paper-raised p-5 sm:rounded-2xl" style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}>
        <div className="mb-1 flex items-start justify-between gap-3">
          <h2 id="update-title" className="pt-2 text-lg font-semibold text-ink">Version {update.version} is ready</h2>
          <button onClick={onClose} aria-label="Close" className="-mr-2 h-11 w-11 flex-shrink-0 text-ink-soft">✕</button>
        </div>
        <p className="mb-3 text-[13px] text-ink-soft">You have {currentVersion()}. Your books stay as they are.</p>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {whatsNew(update.notes).map((n, i) => (n.heading
            ? <h3 key={i} className="mb-1 mt-3 text-sm font-semibold text-ink first:mt-0">{n.heading}</h3>
            : <p key={i} className="mb-1.5 text-sm leading-relaxed text-ink-soft">{n.text}</p>))}
        </div>
        <p role="status" className="min-h-6 pt-2 text-[13px] text-ink">{message}</p>
        {state === 'downloading' && <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-paper-dark"><div className="h-full bg-rust transition-all" style={{ width: `${percent}%` }} /></div>}
        <button onClick={start} disabled={state === 'downloading'} className="min-h-12 w-full rounded-xl bg-rust text-sm font-semibold text-white disabled:opacity-60">
          {state === 'downloading' ? `Downloading… ${percent}%` : state === 'ready' ? 'Install' : `Update (${Math.max(1, Math.round(update.size / 1e6))} MB)`}
        </button>
        {onLater && state !== 'downloading' && <button onClick={onLater} className="mt-1 min-h-11 w-full text-[13px] text-ink-soft">Later</button>}
      </div>
    </div>
  );
}

/** A slim bar at the top of the screen when there is a new version. */
export default function UpdateNotice() {
  const [update, setUpdate] = useState<Update | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') findUpdate().then(setUpdate, () => {}); };
    // Not while the app is still opening a book.
    const t = setTimeout(look, 3000);
    document.addEventListener('visibilitychange', look);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', look); };
  }, []);
  if (!update) return null;
  const later = () => { updateLater(update); setOpen(false); setUpdate(null); };
  return (
    <>
      <div className="flex flex-shrink-0 items-center gap-2 border-b border-border bg-paper-raised pl-4 pr-1 text-[13px] text-ink">
        <p className="min-w-0 flex-1 truncate">Version {update.version} is ready</p>
        <button onClick={() => setOpen(true)} className="min-h-11 px-3 font-semibold text-rust">See</button>
        <button onClick={later} aria-label="Not now" className="h-11 w-11 text-ink-soft">✕</button>
      </div>
      {open && <UpdateSheet update={update} onLater={later} onClose={() => setOpen(false)} />}
    </>
  );
}

/** For Settings: which version this is, and a way to look for a newer one. */
export function VersionLine({ native }: { native: boolean }) {
  const [found, setFound] = useState<Update | null>(null);
  const [message, setMessage] = useState('');
  const [looking, setLooking] = useState(false);
  async function look() {
    setLooking(true);
    setMessage('');
    try {
      const u = await findUpdate(true);
      if (u) setFound(u); else setMessage('You have the latest version.');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Couldn’t look for updates.');
    } finally {
      setLooking(false);
    }
  }
  return (
    <div className="flex items-center justify-between gap-3 text-[13px] text-ink-soft">
      <p role="status">{message || `Version ${currentVersion()}`}</p>
      {native && <button onClick={look} disabled={looking} className="min-h-11 px-2 font-medium text-rust disabled:opacity-50">{looking ? 'Looking…' : 'Check for updates'}</button>}
      {found && <UpdateSheet update={found} onClose={() => setFound(null)} />}
    </div>
  );
}
