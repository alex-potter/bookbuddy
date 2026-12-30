/** Which model made a book, when, and whether another reader's would be better. */

import type { MadeWith, Snapshot } from '@/types';

export const today = () => new Date().toISOString().slice(0, 10);

/**
 * How well a model reads a chapter, as far as its name says. Models of one family compare by version,
 * so a new one counts as better without an entry here. Unknown names give null, and are never compared.
 */
export function modelStrength(model: string | undefined): number | null {
  const m = model?.toLowerCase() ?? '';
  const claude = /claude-(haiku|sonnet|opus|fable)-(\d{1,2})(?:-(\d{1,2})(?!\d))?/.exec(m);
  if (claude) return { haiku: 40, sonnet: 50, opus: 60, fable: 60 }[claude[1] as 'haiku']! + Number(claude[2]) + Number(claude[3] ?? 0) / 100;
  const gemini = /gemini-(\d+)(?:\.(\d+))?-(flash-lite|flash|pro)/.exec(m);
  if (gemini) return { 'flash-lite': 30, flash: 40, pro: 50 }[gemini[3] as 'flash']! + Number(gemini[1]) + Number(gemini[2] ?? 0) / 100;
  // Models small enough to run at home, by billions of parameters.
  const size = /[:-]e?(\d+(?:\.\d+)?)b\b/.exec(m);
  return size ? Math.min(Number(size[1]), 29) / 1.5 : null;
}

/** What a book was made with. A few chapters by a backup model don't count: `model` did at least a tenth of the book. */
export function madeWith(snapshots: Snapshot[]): MadeWith {
  const models: Record<string, number> = {};
  for (const s of snapshots) if (s.model) models[s.model] = (models[s.model] ?? 0) + 1;
  const often = Object.keys(models).filter((m) => models[m] * 10 >= snapshots.length);
  const dates = snapshots.flatMap((s) => s.analyzedAt ?? []).sort();
  const last = snapshots.reduce<Snapshot | undefined>((a, b) => (!a || b.index > a.index ? b : a), undefined);
  // The weakest of them: a book is as good as its poorer chapters, because each builds on the one before.
  const model = often.sort((a, b) => (modelStrength(a) ?? 0) - (modelStrength(b) ?? 0))[0];
  return {
    chapters: snapshots.length,
    ...(model && { model, models }),
    ...(dates.length && { from: dates[0], to: dates[dates.length - 1] }),
    ...(last?.appVersion && { appVersion: last.appVersion }),
  };
}

/** Whether a reader's book is worth asking for when the library has one. A newer date alone isn't. */
export function isBetter(mine: MadeWith, theirs: MadeWith | undefined): boolean {
  const [a, b] = [modelStrength(mine.model), modelStrength(theirs?.model)];
  return a !== null && b !== null && a > b && mine.chapters >= theirs!.chapters;
}

const NAMES: Array<[RegExp, string]> = [[/^gemini-(\d[\d.]*)-(.+)$/, 'Gemini $1 $2'], [/^claude-(\w+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/, 'Claude $1 $2.$3']];
/** "gemini-3.5-flash-lite" as a reader would say it: "Gemini 3.5 Flash-Lite". */
export function modelName(model: string): string {
  const [pattern, name] = NAMES.find(([p]) => p.test(model)) ?? [];
  return pattern ? model.replace(pattern, name!).replace(/\.$/, '').replace(/(^|[ -])([a-z])/g, (_, before, c) => before + c.toUpperCase()) : model;
}
