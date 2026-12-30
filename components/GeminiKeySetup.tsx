'use client';

import { useEffect, useRef, useState } from 'react';
import { findGeminiKey, GEMINI_KEY_URL, readClipboard, testGeminiKey } from '@/lib/gemini-key';

interface Props {
  /** Called with a key that has been tested and works. */
  onKey: (key: string) => void;
}

/** Two taps to a free Gemini key: open Google's key page, then paste what was copied. */
export default function GeminiKeySetup({ onKey }: Props) {
  const [visited, setVisited] = useState(false);
  const [status, setStatus] = useState<'idle' | 'testing' | 'activating' | 'done'>('idle');
  const [error, setError] = useState('');
  const [typed, setTyped] = useState('');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const busy = status === 'testing' || status === 'activating';

  async function useKey(text: string) {
    const key = findGeminiKey(text);
    if (!key) {
      setError("That doesn't look like a Gemini key. In AI Studio, tap the copy icon next to your key, then try again.");
      return;
    }
    setError('');
    setStatus('testing');
    try {
      await testGeminiKey(key, () => { if (mounted.current) setStatus('activating'); });
      if (!mounted.current) return;
      setStatus('done');
      setTyped('');
      onKey(key);
    } catch (err) {
      if (!mounted.current) return;
      setStatus('idle');
      setError(err instanceof Error ? err.message : 'Connection failed');
    }
  }

  async function paste() {
    let text: string;
    try {
      text = await readClipboard();
    } catch {
      setError("Couldn't read the clipboard. Paste the key into the box below instead.");
      return;
    }
    await useKey(text);
  }

  const primary = 'bg-rust text-white hover:bg-rust/90';
  const secondary = 'border border-border text-ink-soft hover:border-ink-soft';
  const button = 'block w-full py-2.5 rounded-lg text-sm font-semibold text-center transition-colors disabled:opacity-50';

  return (
    <div className="space-y-2 text-left">
      <a
        href={GEMINI_KEY_URL}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => setVisited(true)}
        className={`${button} ${visited ? secondary : primary}`}
      >
        1. Get my free key
      </a>
      <p className="text-xs text-ink-dim">
        Opens Google AI Studio. Sign in, then copy your key. If there isn&apos;t one, tap &quot;Create API key&quot; first. No credit card needed.
      </p>
      <button onClick={paste} disabled={busy} className={`${button} ${visited ? primary : secondary}`}>
        {status === 'testing' ? 'Checking your key…' : status === 'activating' ? 'Waiting for Google…' : '2. Paste key'}
      </button>
      <div className="flex gap-2">
        <input
          type="password"
          value={typed}
          onChange={(e) => { setTyped(e.target.value); setError(''); }}
          onKeyDown={(e) => e.key === 'Enter' && !busy && typed.trim() && useKey(typed)}
          placeholder="Or enter it here"
          aria-label="Gemini API key"
          className="flex-1 min-w-0 bg-paper border border-border rounded-lg px-3 py-2 text-sm text-ink focus:outline-none focus:border-rust"
        />
        <button onClick={() => useKey(typed)} disabled={busy || !typed.trim()} className={`px-4 rounded-lg text-sm transition-colors disabled:opacity-40 ${secondary}`}>
          Save
        </button>
      </div>
      <p role="status" className={`text-xs ${error ? 'text-red-500' : 'text-ink-dim'}`}>
        {error || (status === 'activating' ? 'New keys can take about a minute to start working. Keep this open.' : status === 'done' ? '✓ Your key works and is saved on this device.' : '')}
      </p>
    </div>
  );
}
