import { useEffect, useRef } from 'react';

/** What is open, newest last. Each has one entry in the browser's history, marked with its depth. */
const open: Array<() => void> = [];
let timer: ReturnType<typeof setTimeout> | undefined;
let listening = false;

const depth = (): number => history.state?.sheet ?? 0;

/** Make the history as deep as what is open. Waits a moment, so swapping one sheet for another costs nothing. */
function settle() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    for (let d = depth(); d < open.length; d++) history.pushState({ ...history.state, sheet: d + 1 }, '');
    if (depth() > open.length) history.go(open.length - depth());
  }, 0);
}

function onBack() {
  while (open.length > depth()) open.pop()!();
}

/** Makes the phone's Back button close this sheet or dialog instead of leaving the app. */
export function useBackToClose(onClose: () => void, isOpen = true): void {
  const latest = useRef(onClose);
  useEffect(() => { latest.current = onClose; });
  useEffect(() => {
    if (!isOpen) return;
    if (!listening) { listening = true; window.addEventListener('popstate', onBack); }
    let mounted = true;
    const close = () => {
      latest.current();
      // Back may only have left an edit form, with the dialog still there to close next time.
      setTimeout(() => { if (mounted && !open.includes(close)) { open.push(close); settle(); } }, 50);
    };
    open.push(close);
    settle();
    return () => {
      mounted = false;
      const i = open.indexOf(close);
      if (i >= 0) open.splice(i, 1);
      settle();
    };
  }, [isOpen]);
}
