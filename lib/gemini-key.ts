import type { AiSettings } from './ai-client';

export const GEMINI_KEY_URL = 'https://aistudio.google.com/apikey';

/** Find an API key in copied text, which may include a label or line breaks. */
export function findGeminiKey(text: string): string | null {
  const known = text.match(/\b(?:AIza[\w-]{30,}|AQ\.[\w.-]{20,})/)?.[0];
  if (known) return known;
  const trimmed = text.trim();
  return /^[\w.-]{30,}$/.test(trimmed) ? trimmed : null; // a format Google may add later
}

export async function readClipboard(): Promise<string> {
  const { Capacitor } = await import('@capacitor/core');
  if (!Capacitor.isNativePlatform()) return navigator.clipboard.readText();
  const { Clipboard } = await import('@capacitor/clipboard'); // Android's WebView blocks navigator.clipboard
  return (await Clipboard.read()).value ?? '';
}

const ACTIVATION_WAIT_MS = 10_000;
const ACTIVATION_TRIES = 9; // new keys can be refused for about a minute

/** Check that a key works, waiting for Google to activate it if it is brand new. */
export async function testGeminiKey(
  geminiKey: string,
  onActivating: () => void,
  wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
): Promise<void> {
  const { loadAiSettings, testConnection } = await import('./ai-client');
  const { DEFAULT_GEMINI_MODEL } = await import('./llm-requests');
  const settings: AiSettings = { ...loadAiSettings(), provider: 'gemini', model: DEFAULT_GEMINI_MODEL, geminiKey };
  for (let attempt = 1; ; attempt++) {
    try {
      await testConnection(settings);
      return;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('(400)') || message.includes('(403)')) {
        throw new Error("Google didn't accept this key. Copy it again from AI Studio, or create a new one there.");
      }
      if (!message.includes('(401)')) throw err;
      if (attempt >= ACTIVATION_TRIES) throw new Error("Google still isn't accepting this key. Wait a few minutes and try again, or create a new one.");
      onActivating();
      await wait(ACTIVATION_WAIT_MS);
    }
  }
}
