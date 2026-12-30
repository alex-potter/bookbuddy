'use client';

import { useState, useEffect } from 'react';

const STORAGE_KEY = 'bookbuddy::welcome-dismissed';

export default function WelcomeBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem(STORAGE_KEY)) {
      setVisible(true);
    }
  }, []);

  if (!visible) return null;

  const dismiss = () => {
    localStorage.setItem(STORAGE_KEY, '1');
    setVisible(false);
  };

  const steps = [
    { label: 'Open your book', detail: 'Any EPUB, Kindle, FB2 or text file without copy protection' },
    { label: 'Say how far you\u2019ve read', detail: 'Nothing past that is ever shown' },
    { label: 'See who is where', detail: 'Tap anyone to follow them. Tap Recap if you dozed off' },
    { label: 'Tap \u201cI\u2019ve read it\u201d after each chapter', detail: 'The map catches up with you' },
  ];

  return (
    <div className="relative max-w-sm mx-auto mb-6 p-5 rounded-2xl border border-border bg-paper-raised">
      <button
        onClick={dismiss}
        className="flex h-11 w-11 items-center justify-center absolute top-3 right-3 text-ink-soft hover:text-ink transition-colors text-lg "
        aria-label="Dismiss"
      >
        &#10005;
      </button>

      <h3 className="text-sm font-semibold text-ink mb-3">
        Getting started
      </h3>

      <ol className="space-y-3">
        {steps.map((step, i) => (
          <li key={i} className="flex items-start gap-3">
            <span className="flex-shrink-0 w-6 h-6 rounded-full bg-rust/10 text-rust text-xs font-bold flex items-center justify-center mt-0.5">
              {i + 1}
            </span>
            <div>
              <p className="text-sm font-medium text-ink">{step.label}</p>
              <p className="text-xs text-ink-soft">{step.detail}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
