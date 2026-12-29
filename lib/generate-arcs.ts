import type { NarrativeArc, ParentArc } from '@/types';

export async function generateParentArcs(
  bookTitle: string,
  bookAuthor: string,
  arcs: NarrativeArc[],
): Promise<ParentArc[]> {
  let aiSettings: Record<string, string | number | boolean> = {};
  try {
    const { aiSettingsForServer } = await import('@/lib/ai-client');
    aiSettings = aiSettingsForServer();
  } catch { /* ignore */ }

  const res = await fetch('/api/group-arcs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bookTitle, bookAuthor, arcs, ...aiSettings }),
  });
  if (!res.ok) throw new Error('Failed to group arcs');
  const data = await res.json() as { parentArcs: ParentArc[] };
  return data.parentArcs;
}

export async function generateSeriesArcs(
  bookTitle: string,
  bookAuthor: string,
  bookArcs: Array<{ bookTitle: string; parentArcs: ParentArc[] }>,
): Promise<ParentArc[]> {
  let aiSettings: Record<string, string | number | boolean> = {};
  try {
    const { aiSettingsForServer } = await import('@/lib/ai-client');
    aiSettings = aiSettingsForServer();
  } catch { /* ignore */ }

  const res = await fetch('/api/group-series-arcs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ bookTitle, bookAuthor, bookArcs, ...aiSettings }),
  });
  if (!res.ok) throw new Error('Failed to group series arcs');
  const data = await res.json() as { seriesArcs: ParentArc[] };
  return data.seriesArcs;
}
