// lib/retrieve-context.ts
import type { Character, LocationInfo, NarrativeArc } from '@/types';
import { capitalizedWords, nameParts } from './names';
import type { EntityRecord, EntityType, RetrievedContext, SketchEntry } from './entity-graph';

// ─── Constants ──────────────────────────────────────────────────────────────

/**
 * Lowercase tokens we never want to treat as character/location aliases.
 * These tend to appear in chapter text constantly and would cause floods
 * of false-positive mentions.
 */
export const STOPWORDS = new Set<string>([
  'the', 'lord', 'lady', 'king', 'queen', 'sir',
  'father', 'mother', 'brother', 'sister', 'son', 'daughter',
  'captain', 'master', 'mistress', 'man', 'woman', 'boy', 'girl',
  'one', 'two', 'three',
]);

const MAX_ALIASES_PER_PATTERN = 5000;
const MAX_PATTERN_BYTES = 1_000_000;

// ─── Regex building ─────────────────────────────────────────────────────────

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function aliasesOf(rec: EntityRecord): string[] {
  // Arcs have no `aliases` field; LocationInfo's is optional.
  const payload = rec.payload as Partial<Character & LocationInfo>;
  return payload.aliases ?? [];
}

/**
 * Compile a single word-boundary alternation matching every canonical name +
 * alias in the input records. Returns null if no usable aliases survive
 * stopword/length filtering.
 *
 * Sorts longest-first so multi-word names match before their prefixes.
 */
export function buildAliasRegex(records: EntityRecord[]): RegExp | null {
  const aliasMap = new Map<string, EntityRecord>();
  for (const r of records) {
    for (const alias of [r.canonicalName, ...aliasesOf(r)]) {
      const lower = alias.toLowerCase().trim();
      if (lower.length < 3) continue;
      if (STOPWORDS.has(lower)) continue;
      if (!aliasMap.has(lower)) aliasMap.set(lower, r);
    }
  }

  const aliases = [...aliasMap.keys()].sort((a, b) => b.length - a.length);
  if (aliases.length === 0) return null;
  if (aliases.length > MAX_ALIASES_PER_PATTERN) aliases.length = MAX_ALIASES_PER_PATTERN;

  const buildSource = (alts: string[]) =>
    `(?<!\\w)(${alts.map(escapeRegex).join('|')})(?!\\w)`;

  let source = buildSource(aliases);
  if (source.length > MAX_PATTERN_BYTES) {
    // Trim further to fit byte cap; preserves longest aliases (highest signal).
    while (source.length > MAX_PATTERN_BYTES && aliases.length > 0) {
      aliases.pop();
      source = buildSource(aliases);
    }
    if (aliases.length === 0) return null;
  }

  try {
    return new RegExp(source, 'giu');
  } catch (err) {
    console.warn('[entity-graph] regex compile failed, halving alias set', err);
    aliases.length = Math.floor(aliases.length / 2);
    if (aliases.length === 0) return null;
    return new RegExp(`(?<!\\w)(${aliases.map(escapeRegex).join('|')})(?!\\w)`, 'giu');
  }
}

// ─── Mention detection ──────────────────────────────────────────────────────

/**
 * Scan chapter text for any alias of any record. Returns a deduplicated list
 * of record IDs whose name or alias appears in the text.
 */
export function matchAliasesInText(records: EntityRecord[], text: string): string[] {
  // Rebuild the alias→record map (mirror of what buildAliasRegex did internally).
  const aliasMap = new Map<string, EntityRecord>();
  for (const r of records) {
    for (const alias of [r.canonicalName, ...aliasesOf(r)]) {
      const lower = alias.toLowerCase().trim();
      if (lower.length < 3) continue;
      if (STOPWORDS.has(lower)) continue;
      if (!aliasMap.has(lower)) aliasMap.set(lower, r);
    }
  }

  const hits = new Set<string>();
  // The text may only use part of a name: "Jon" for "Jon Snow".
  const inText = capitalizedWords(text);
  for (const r of records) if (r.type === 'character' && nameParts(r.canonicalName).some((part) => inText.has(part))) hits.add(r.id);

  const pattern = buildAliasRegex(records);
  if (!pattern) return [...hits];
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
    const matched = m[1].toLowerCase();
    const rec = aliasMap.get(matched);
    if (rec) hits.add(rec.id);
  }
  return [...hits];
}

// ─── Sketch trimming + size estimators ──────────────────────────────────────

export const RECENCY_WINDOW: Record<EntityType, number> = {
  character: 5,
  location: 8,
  arc: Infinity,   // arcs are capped at ~8 already; always include
};

const IMPORTANCE_RANK: Record<string, number> = { main: 3, secondary: 2, minor: 1 };

export function estimateSketchEntrySize(e: SketchEntry): number {
  // Format the LLM sees: "- Name [aliases: a, b]\n"
  const aliasPart = e.aliases?.length ? ` [aliases: ${e.aliases.join(', ')}]` : '';
  return 3 + e.name.length + aliasPart.length;   // "- " + name + aliases + "\n"
}

export function estimateCharSize<T>(items: T[]): number {
  // Conservative: serialize as JSON and measure. The actual prompt format is
  // shorter, but this is the right order of magnitude and is provider-agnostic.
  return JSON.stringify(items).length;
}

/**
 * Reduce a candidate list to fit within charBudget, preferring higher
 * importance and more-recently-seen entries.
 */
export function trimSketch(others: EntityRecord[], charBudget: number): SketchEntry[] {
  if (charBudget <= 0) return [];

  const sorted = [...others].sort((a, b) => {
    const ai = IMPORTANCE_RANK[a.importance ?? 'secondary'] ?? 2;
    const bi = IMPORTANCE_RANK[b.importance ?? 'secondary'] ?? 2;
    if (ai !== bi) return bi - ai;
    return b.lastSeenOrder - a.lastSeenOrder;
  });

  const kept: SketchEntry[] = [];
  let used = 0;
  for (const r of sorted) {
    const aliases = aliasesOf(r);
    const entry: SketchEntry = aliases.length
      ? { name: r.canonicalName, aliases }
      : { name: r.canonicalName };
    const cost = estimateSketchEntrySize(entry);
    if (used + cost > charBudget) break;
    kept.push(entry);
    used += cost;
  }
  return kept;
}

// ─── Top-level retrieval ────────────────────────────────────────────────────

import { getAllByContainer, rebuildEntityGraph } from './entity-graph';
import { loadBookState } from './book-storage';

/**
 * Module-scope cache of in-flight backfill promises, keyed by containerId.
 * Prevents redundant rebuilds when retrieveContext is called concurrently
 * (e.g. parallel character/location/arc retrieval on cold start).
 */
const inFlightBackfills = new Map<string, Promise<void>>();

async function lazyBackfillIfMissing(
  containerId: string,
  type: EntityType,
): Promise<EntityRecord[]> {
  let records = await getAllByContainer(containerId, type);
  if (records.length > 0) return records;

  // Check if the FULL container is empty (any type), not just this type.
  // If only this type is empty (e.g. a book with characters but no arcs),
  // we don't need to rebuild.
  const anyRecord = await getAllByContainer(containerId);
  if (anyRecord.length > 0) return records;

  let backfill = inFlightBackfills.get(containerId);
  if (!backfill) {
    backfill = (async () => {
      const [title, author] = containerId.split('::');
      const state = await loadBookState(title, author);
      if (state?.snapshots?.length) {
        console.log(`[entity-graph] lazy backfill for container=${containerId} (${state.snapshots.length} snapshots)`);
        await rebuildEntityGraph(containerId, state.snapshots);
      }
    })();
    inFlightBackfills.set(containerId, backfill);
    backfill.finally(() => inFlightBackfills.delete(containerId));
  }
  await backfill;
  return getAllByContainer(containerId, type);
}

/**
 * Per-chapter retrieval: returns the entities to send to the LLM, split into
 * a `full` tier (full payloads — mentioned in chapter text OR in recency window)
 * and a `sketch` tier (name + aliases only, budget-trimmed).
 */
export async function retrieveContext<T = unknown>(
  containerId: string,
  type: EntityType,
  chapterText: string,
  chapterOrder: number,
  charBudget: number,
): Promise<RetrievedContext<T>> {
  // Debug feature flag: bypass the graph entirely to compare behavior.
  const disabled = typeof localStorage !== 'undefined' &&
    typeof localStorage.getItem === 'function' &&
    localStorage.getItem('bookbuddy-disable-entity-graph') === '1';
  if (disabled) {
    return {
      full: [],
      sketch: [],
      stats: { rosterSize: 0, mentionedCount: 0, recentCount: 0, sketchTrimmed: 0 },
    };
  }

  const records = await lazyBackfillIfMissing(containerId, type);

  if (records.length === 0) {
    return {
      full: [],
      sketch: [],
      stats: { rosterSize: 0, mentionedCount: 0, recentCount: 0, sketchTrimmed: 0 },
    };
  }

  const mentionedIds = new Set(matchAliasesInText(records, chapterText));

  const window = RECENCY_WINDOW[type];
  const recentIds = new Set<string>();
  for (const r of records) {
    if (r.lastSeenOrder >= chapterOrder - window) recentIds.add(r.id);
  }

  const fullIds = new Set([...mentionedIds, ...recentIds]);
  const full: T[] = [];
  const others: EntityRecord[] = [];
  for (const r of records) {
    if (fullIds.has(r.id)) full.push(r.payload as T);
    else others.push(r);
  }

  const fullSize = estimateCharSize(full);
  const sketch = trimSketch(others, Math.max(0, charBudget - fullSize));

  // "recent" stat = recent AND NOT mentioned (the new info recency adds)
  let recentOnly = 0;
  for (const id of recentIds) if (!mentionedIds.has(id)) recentOnly++;

  return {
    full,
    sketch,
    stats: {
      rosterSize: records.length,
      mentionedCount: mentionedIds.size,
      recentCount: recentOnly,
      sketchTrimmed: others.length - sketch.length,
    },
  };
}

// ─── Pure selection (no IndexedDB) ──────────────────────────────────────────

/** Approximate size of an entity's line in the prompt (see the formatters below). */
function promptLineSize(type: EntityType, item: Character | LocationInfo | NarrativeArc): number {
  if (type === 'character') {
    const c = item as Character;
    return 40 + c.name.length + (c.aliases ?? []).join(', ').length + (c.lastSeen ?? '').length + (c.currentLocation ?? '').length;
  }
  if (type === 'location') return 6 + item.name.length + ((item as LocationInfo).description ?? '').length;
  return 16 + item.name.length + ((item as NarrativeArc).summary ?? '').length;
}

/**
 * Choose which known entities to describe alongside one chunk of text, within
 * `charBudget`: those named in the text get full detail (most important first),
 * then the rest are listed by name while space remains. Arcs are few and rarely
 * named in the prose, so all of them are candidates for full detail.
 *
 * Works on in-memory results, so it can run per chunk as entities accumulate.
 */
export function selectContextForText<T extends Character | LocationInfo | NarrativeArc>(
  type: EntityType,
  items: T[],
  text: string,
  charBudget: number,
): RetrievedContext<T> {
  const records: EntityRecord[] = items.map((item, i) => ({
    id: String(i),
    containerId: '',
    type,
    canonicalName: item.name,
    canonicalLower: item.name.toLowerCase().trim(),
    lastSeenOrder: i,
    importance: (item as Partial<Character>).importance,
    payload: item,
  }));
  const mentioned = new Set(type === 'arc' ? records.map((r) => r.id) : matchAliasesInText(records, text));
  const rank = (r: EntityRecord) => IMPORTANCE_RANK[r.importance ?? 'secondary'] ?? 2;

  const full: T[] = [];
  const others = records.filter((r) => !mentioned.has(r.id));
  let used = 0;
  for (const r of records.filter((r) => mentioned.has(r.id)).sort((a, b) => rank(b) - rank(a))) {
    const size = promptLineSize(type, r.payload);
    if (used + size > charBudget) { others.push(r); continue; }
    full.push(r.payload as T);
    used += size;
  }
  const sketch = trimSketch(others, charBudget - used);

  return {
    full,
    sketch,
    stats: {
      rosterSize: items.length,
      mentionedCount: mentioned.size,
      recentCount: 0,
      sketchTrimmed: others.length - sketch.length,
    },
  };
}

// ─── Prompt format helpers ──────────────────────────────────────────────────

/**
 * Format a RetrievedContext for inclusion in a prompt. Returns two blocks:
 *   - "fullBlock":   detailed entries the LLM should treat as known context
 *   - "sketchBlock": one-line entries the LLM should be aware exist (avoid
 *                    creating duplicates), without their detailed state
 */
export function formatCharContext(ctx: RetrievedContext<Character>): {
  fullBlock: string;
  sketchBlock: string;
} {
  const fullBlock = ctx.full
    .map(c => {
      const aliasStr = c.aliases?.length ? ` [aliases: ${c.aliases.join(', ')}]` : '';
      return `- ${c.name}${aliasStr} (${c.status}, last: ${c.lastSeen ?? '?'}, loc: ${c.currentLocation ?? '?'})`;
    })
    .join('\n');

  const sketchBlock = ctx.sketch
    .map(s => {
      const aliasStr = s.aliases?.length ? ` [aliases: ${s.aliases.join(', ')}]` : '';
      return `- ${s.name}${aliasStr}`;
    })
    .join('\n');

  return { fullBlock, sketchBlock };
}

export function formatLocContext(ctx: RetrievedContext<LocationInfo>): {
  fullBlock: string;
  sketchBlock: string;
} {
  const fullBlock = ctx.full
    .map(l => `- ${l.name}: ${l.description ?? '(no description yet)'}`)
    .join('\n');

  const sketchBlock = ctx.sketch
    .map(s => `- ${s.name}`)
    .join('\n');

  return { fullBlock, sketchBlock };
}

export function formatArcContext(ctx: RetrievedContext<NarrativeArc>): {
  fullBlock: string;
  sketchBlock: string;
} {
  const fullBlock = ctx.full
    .map(a => `- ${a.name} [${a.status}]: ${a.summary}`)
    .join('\n');

  const sketchBlock = ctx.sketch
    .map(s => `- ${s.name}`)
    .join('\n');

  return { fullBlock, sketchBlock };
}
