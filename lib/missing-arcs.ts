/** Notices when a chapter's people belong to no storyline, as when a book turns to a new cast. */

import type { AnalysisResult, Character, NarrativeArc } from '@/types';

/** An ended storyline may turn out not to be over, but not one that ended long ago. */
const LATEST = 5;

/**
 * The storylines a chapter can go on with. Shown all those of a series, a model filed the fifth book under
 * the first one's, which ended four books ago.
 */
export function openArcs(arcs: NarrativeArc[]): NarrativeArc[] {
  const ended = new Set(arcs.filter((a) => a.status === 'resolved').slice(0, -LATEST));
  return arcs.filter((a) => !ended.has(a));
}

/** People who matter in this chapter, if hardly any of them are in an active arc. Otherwise nobody. */
export function peopleWithoutArc(result: AnalysisResult, present: Set<string>): Character[] {
  const people = result.characters.filter((c) => present.has(c.name) && c.importance !== 'minor');
  if (people.length < 2) return [];
  const active = new Set((result.arcs ?? []).filter((a) => a.status !== 'resolved').flatMap((a) => a.characters ?? []).map((n) => n.toLowerCase()));
  const covered = people.filter((c) => [c.name, ...(c.aliases ?? [])].some((n) => active.has(n.toLowerCase())));
  return covered.length < people.length / 3 ? people : [];
}

/** What just happened is enough to name a storyline, so the chapter isn't sent again. */
export const arcPrompt = (chapterTitle: string, summary: string, people: Character[], arcs: NarrativeArc[]) => `These people have no storyline yet. This is what they did in the chapter "${chapterTitle}":

${people.map((c) => `- ${c.name}: ${c.recentEvents || c.description}`).join('\n')}

What happened: ${summary}
${arcs.length ? `\nStorylines that already exist, about other people:\n${arcs.map((a) => `- ${a.name}`).join('\n')}\n` : ''}
Give the 1–3 storylines these people are in. A storyline follows particular people and what they are trying to do, and is named after that: "Ned looks into Jon Arryn's death", not "The mystery" or "The war". Use only what is written above.
Return ONLY JSON: {"updatedArcs": [{"name": "...", "status": "active", "characters": ["names from the list"], "summary": "1–2 sentences on where it stands"}]}`;
