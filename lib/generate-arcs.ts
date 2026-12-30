import type { NarrativeArc, ParentArc } from '@/types';
import { askAiForJson } from './ai-client';
import { groupsJson } from './analysis-schemas';

const PARENT_ARC_SCHEMA = `{
  "parentArcs": [
    {
      "name": "Parent arc name",
      "children": ["child arc 1", "child arc 2"],
      "summary": "1-2 sentences about this thematic strand"
    }
  ]
}`;

function buildGroupArcsPrompt(
  bookTitle: string,
  bookAuthor: string,
  arcs: NarrativeArc[],
): string {
  const arcLines = arcs
    .map((a) => `- ${a.name} [${a.status}]: ${a.summary} (characters: ${a.characters.join(', ')})`)
    .join('\n');
  return `Given the following narrative arcs from "${bookTitle}" by ${bookAuthor}, group them into at most 5 high-level story threads (parent arcs). Each parent arc should represent a major thematic strand of the book.

ARCS:
${arcLines}

RULES:
- Create at most 5 parent arcs. Fewer is better if arcs naturally cluster.
- Every arc must belong to exactly one parent.
- Parent arc names should be concise and capture the shared theme.
- Order children within each parent by narrative importance.
- Write a 1-2 sentence summary for each parent arc describing its overarching theme.
- Use the EXACT arc names from the list above in the "children" arrays. Do not rename or paraphrase them.

Return ONLY a JSON object (no markdown fences, no explanation):
${PARENT_ARC_SCHEMA}`;
}

const SERIES_ARC_SCHEMA = `{
  "seriesArcs": [
    {
      "name": "Series-wide theme name",
      "children": ["per-book parent arc 1", "per-book parent arc 2"],
      "summary": "1-2 sentences about this cross-book narrative thread"
    }
  ]
}`;

function buildGroupSeriesArcsPrompt(
  bookTitle: string,
  bookAuthor: string,
  bookArcs: Array<{ bookTitle: string; parentArcs: ParentArc[] }>,
): string {
  const sections = bookArcs.map(({ bookTitle: bt, parentArcs }) => {
    const arcLines = parentArcs
      .map((pa) => `  - ${pa.name}: ${pa.summary} (contains: ${pa.children.join(', ')})`)
      .join('\n');
    return `${bt}:\n${arcLines}`;
  }).join('\n\n');

  return `Given the following per-book arc groupings from the series "${bookTitle}" by ${bookAuthor}, identify the major cross-book narrative threads that span multiple books.

PER-BOOK ARC GROUPINGS:
${sections}

RULES:
- Create at most 7 series-wide themes. Fewer is better if themes naturally cluster.
- Each series theme should span at least 2 books.
- Use the EXACT per-book parent arc names in the "children" arrays.
- A per-book parent arc can belong to multiple series themes if it genuinely spans multiple threads.
- Per-book arcs that only appear in one book and don't connect to broader themes can be omitted.
- Write a 1-2 sentence summary for each series theme describing the overarching cross-book narrative.

Return ONLY a JSON object (no markdown fences, no explanation):
${SERIES_ARC_SCHEMA}`;
}

/** Match child names to the real arcs, ignoring case, and drop any the model made up. */
function resolveChildren(group: ParentArc, names: Map<string, string>): ParentArc {
  const children = (group.children ?? []).map((c) => names.get(c.toLowerCase())).filter((c): c is string => !!c);
  return { name: group.name, children, summary: group.summary };
}

export async function generateParentArcs(
  bookTitle: string,
  bookAuthor: string,
  arcs: NarrativeArc[],
): Promise<ParentArc[]> {
  if (!arcs.length) return [];
  const names = new Map(arcs.map((a) => [a.name.toLowerCase(), a.name]));
  const reply = await askAiForJson<{ parentArcs?: ParentArc[] }>(
    buildGroupArcsPrompt(bookTitle, bookAuthor, arcs), 'group-arcs', groupsJson('parentArcs', [...names.values()]),
  );

  const assigned = new Set<string>();
  const groups = (reply.parentArcs ?? []).map((g) => {
    const group = resolveChildren(g, names);
    group.children = group.children.filter((c) => !assigned.has(c) && assigned.add(c));
    return group;
  }).filter((g) => g.children.length > 0);

  const unassigned = arcs.filter((a) => !assigned.has(a.name)).map((a) => a.name);
  if (unassigned.length > 0) {
    groups.push({ name: 'Other', children: unassigned, summary: 'Arcs not assigned to a thematic group.' });
  }
  return groups;
}

export async function generateSeriesArcs(
  bookTitle: string,
  bookAuthor: string,
  bookArcs: Array<{ bookTitle: string; parentArcs: ParentArc[] }>,
): Promise<ParentArc[]> {
  const books = bookArcs.filter((b) => b.parentArcs.length > 0);
  if (books.length < 2) return [];
  const names = new Map(books.flatMap((b) => b.parentArcs.map((a) => [a.name.toLowerCase(), a.name] as const)));
  const reply = await askAiForJson<{ seriesArcs?: ParentArc[] }>(
    buildGroupSeriesArcsPrompt(bookTitle, bookAuthor, books), 'group-series-arcs', groupsJson('seriesArcs', [...names.values()]),
  );
  return (reply.seriesArcs ?? []).map((g) => resolveChildren(g, names)).filter((g) => g.children.length > 0);
}
