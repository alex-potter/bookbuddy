/**
 * Keeps track of Gemini on this device: which models have used up today's free
 * requests, and how much has been read, to estimate what it would cost.
 */

/** Tried in order when a model's free day is used up. Each has its own daily allowance. */
const FALLBACKS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];

/** US dollars per million tokens, from ai.google.dev/gemini-api/docs/pricing on 2026-12-30. */
const PRICES: Record<string, { input: number; output: number }> = {
  'gemini-3.5-flash-lite': { input: 0.3, output: 2.5 },
  'gemini-3.1-flash-lite': { input: 0.25, output: 1.5 },
};

const LIMITS_KEY = 'bookbuddy::gemini-limits';
const USAGE_KEY = 'bookbuddy::gemini-usage';

/** `usedUp`: the Pacific day each model ran out. `credit`: Google said the paid credit is gone. */
interface Limits { usedUp: Record<string, string>; credit?: boolean }
interface Usage { chapters: number; cost: number }

function read<T>(key: string, empty: T): T {
  try { return { ...empty, ...JSON.parse(localStorage.getItem(key) ?? '{}') }; } catch { return empty; }
}
function write(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* only an estimate, or found out again next time */ }
}

/** Free requests start again at midnight Pacific time. */
const pacificDay = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(now);

const limits = () => read<Limits>(LIMITS_KEY, { usedUp: {} });

/** Models to try now, best first: the chosen one, then those with free requests left. */
export function modelsToTry(chosen: string, now = new Date()): string[] {
  const { usedUp } = limits();
  const all = [chosen, ...FALLBACKS.filter((m) => m !== chosen)];
  const left = all.filter((m) => usedUp[m] !== pacificDay(now));
  return left.length ? left : [chosen]; // ask anyway, since the reader may have added credit
}

export function markUsedUp(model: string, now = new Date()) {
  const l = limits();
  write(LIMITS_KEY, { ...l, usedUp: { ...l.usedUp, [model]: pacificDay(now) } });
}
export const markCreditGone = () => write(LIMITS_KEY, { ...limits(), credit: true });

/** After a new key or added credit. */
export const forgetLimits = () => write(LIMITS_KEY, { usedUp: {} });

/** A model that answers has requests left, so what was noted about it is out of date. */
export function markWorking(model: string) {
  const l = limits();
  if (!l.credit && !l.usedUp[model]) return;
  const { [model]: _, ...usedUp } = l.usedUp;
  write(LIMITS_KEY, { usedUp });
}

/** What stops the reader from going on: no free requests left today, or no paid credit. */
export function geminiLimit(chosen = FALLBACKS[0], now = new Date()): 'free' | 'credit' | null {
  const l = limits();
  if (l.credit) return 'credit';
  return [chosen, ...FALLBACKS].every((m) => l.usedUp[m] === pacificDay(now)) ? 'free' : null;
}

export const costOf = (model: string, input: number, output: number) => {
  const price = PRICES[model] ?? PRICES[FALLBACKS[0]];
  return (input * price.input + output * price.output) / 1e6;
};

/** Cost of the chapter being read, until it is done. */
let running = 0;
export function countTokens(model: string, input: number, output: number) { running += costOf(model, input, output); }
export function countChapter() {
  const u = read<Usage>(USAGE_KEY, { chapters: 0, cost: 0 });
  write(USAGE_KEY, { chapters: u.chapters + 1, cost: u.cost + running });
  running = 0;
}

/** Until this device has its own numbers. Measured on a 5,000-word chapter of The Wheel of Time. */
const TYPICAL = 0.015;

/** What a chapter would cost with paid credit, from this reader's own books once there are a few. */
export function costPerChapter(): { cost: number; measured: boolean } {
  const { chapters, cost } = read<Usage>(USAGE_KEY, { chapters: 0, cost: 0 });
  return chapters >= 5 && cost > 0 ? { cost: cost / chapters, measured: true } : { cost: TYPICAL, measured: false };
}
