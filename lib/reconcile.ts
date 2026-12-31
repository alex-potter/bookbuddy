import type { AnalysisResult, Character, LocationInfo, NarrativeArc } from '@/types';
import { isFamily, levenshtein } from '@/lib/ai-shared';
import { haveOpposingTitles, haveOtherNumbers, nameParts, shareParts } from '@/lib/names';
import { findPlace, placesAround, relinkPlaces, renameWhereabouts } from '@/lib/place-tree';

// ─── Types ──────────────────────────────────────────────────────────────────

export interface MergeGroup {
  primary: number;
  absorb: number[];
  reason: string;
  combinedAliases: string[];
}

export interface CharSplitEntry {
  name: string;
  aliases: string[];
  description: string;
}

export interface LocSplitEntry {
  name: string;
  aliases: string[];
  description: string;
}

export interface ArcSplitEntry {
  name: string;
  summary: string;
}

export interface SplitInstruction<T> {
  sourceIndex: number;
  reason: string;
  newEntries: T[];
}

export interface ReconcileResult<T> {
  mergeGroups: MergeGroup[];
  splits: SplitInstruction<T>[];
}

// ─── Proposal types (name-based, for client review) ─────────────────────────

export interface MergeProposal {
  id: string;
  primaryName: string;
  absorbedNames: string[];
  reason: string;
  combinedAliases: string[];
}

export interface SplitProposal {
  id: string;
  sourceName: string;
  reason: string;
  newNames: [string, string];
  newEntries: Array<{ name: string; aliases?: string[]; description?: string; summary?: string }>;
}

export interface ReconcileProposals {
  entityType: 'characters' | 'locations' | 'arcs';
  merges: MergeProposal[];
  splits: SplitProposal[];
}

// ─── Name overlap detection ─────────────────────────────────────────────────

interface NameOverlap { indexA: number; indexB: number; reason: string }

export function computeNameOverlaps(
  entities: Array<{ name: string; aliases?: string[] }>,
  maxPairs = 20,
): NameOverlap[] {
  const results: { overlap: NameOverlap; strength: number }[] = [];

  const namesSets = entities.map((e) => {
    const set = new Set<string>();
    set.add(e.name.toLowerCase());
    for (const a of e.aliases ?? []) set.add(a.toLowerCase());
    return set;
  });

  for (let a = 0; a < entities.length; a++) {
    for (let b = a + 1; b < entities.length; b++) {
      const namesA = [...namesSets[a]];
      const namesB = [...namesSets[b]];

      // Exact match: any name/alias of A matches any name/alias of B
      for (const na of namesA) {
        if (namesSets[b].has(na)) {
          results.push({
            overlap: { indexA: a, indexB: b, reason: `exact name match "${na}"` },
            strength: 3,
          });
          break;
        }
      }
      if (results.length && results[results.length - 1].overlap.indexA === a && results[results.length - 1].overlap.indexB === b && results[results.length - 1].strength === 3) continue;

      // Word-boundary substring: shorter string (>=4 chars) appears at a word boundary in longer string
      let foundSubstring = false;
      for (const na of namesA) {
        if (foundSubstring) break;
        for (const nb of namesB) {
          if (foundSubstring) break;
          const shorter = na.length <= nb.length ? na : nb;
          const longer = na.length <= nb.length ? nb : na;
          if (shorter.length < 4 || shorter === longer) continue;
          const re = new RegExp(`\\b${shorter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
          if (re.test(longer)) {
            const origShorter = na.length <= nb.length ? na : nb;
            const origLonger = na.length <= nb.length ? nb : na;
            results.push({
              overlap: { indexA: a, indexB: b, reason: `name "${origShorter}" is contained in "${origLonger}"` },
              strength: 2,
            });
            foundSubstring = true;
          }
        }
      }
      if (foundSubstring) continue;

      // Shared token: a single word token >=5 chars appears in both name sets
      const tokensA = new Set(namesA.flatMap((n) => n.split(/\s+/).filter((t) => t.length >= 5)));
      for (const nb of namesB) {
        let found = false;
        for (const token of nb.split(/\s+/)) {
          if (token.length >= 5 && tokensA.has(token)) {
            results.push({
              overlap: { indexA: a, indexB: b, reason: `shared token "${token}"` },
              strength: 1,
            });
            found = true;
            break;
          }
        }
        if (found) break;
      }
    }
  }

  // Sort by strength descending, cap at maxPairs
  results.sort((a, b) => b.strength - a.strength);
  return results.slice(0, maxPairs).map((r) => r.overlap);
}

// ─── String-based duplicate detection ────────────────────────────────────────

export function findStringDuplicates(
  entities: Array<{ name: string; aliases?: string[] }>,
  entityType: 'characters' | 'locations' | 'arcs',
): ReconcileProposals {
  // Stage 1 — Collect pairwise matches
  const overlapResults = computeNameOverlaps(entities, 9999);
  const pairKey = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;
  const pairs = new Map<string, { a: number; b: number; strength: number; reason: string }>();

  for (const o of overlapResults) {
    const strength = o.reason.startsWith('exact') ? 3 : o.reason.startsWith('name') ? 2 : 1;
    pairs.set(pairKey(o.indexA, o.indexB), { a: o.indexA, b: o.indexB, strength, reason: o.reason });
  }

  // Levenshtein pass
  const namesSets = entities.map((e) => {
    const names = [e.name, ...(e.aliases ?? [])];
    return names.map((n) => n.toLowerCase());
  });

  for (let a = 0; a < entities.length; a++) {
    for (let b = a + 1; b < entities.length; b++) {
      const key = pairKey(a, b);
      if (pairs.has(key)) continue;

      let found = false;
      for (const na of namesSets[a]) {
        if (found) break;
        for (const nb of namesSets[b]) {
          if (na.length >= 5 && nb.length >= 5 && na[0] === nb[0] && levenshtein(na, nb) <= 2) {
            pairs.set(key, { a, b, strength: 2, reason: `similar names "${na}" ≈ "${nb}"` });
            found = true;
            break;
          }
        }
      }
    }
  }

  // A word in common says little: every "Captain" isn't one captain. Nor can a room be its building.
  const people = entityType === 'characters' ? entities as Character[] : null, places = entityType === 'locations' ? entities as LocationInfo[] : null;
  for (const [key, { a, b, strength }] of pairs) {
    const [x, y] = [entities[a], entities[b]];
    if (strength < 2 || (people && !canBeSamePerson(people[a], people[b])) || (places && !canBeSamePlace(places[a], places[b], places)) || (people && nameParts(x.name).length > 0 && nameParts(y.name).length > 0 && !shareParts(x.name, y.name) && strength < 3)) pairs.delete(key);
  }
  if (pairs.size === 0) return { entityType, merges: [], splits: [] };

  // Stage 2 — Union-Find grouping
  const parent = entities.map((_, i) => i);
  const rank = new Array(entities.length).fill(0);

  function find(x: number): number {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  }
  function union(x: number, y: number) {
    const rx = find(x), ry = find(y);
    if (rx === ry) return;
    if (rank[rx] < rank[ry]) parent[rx] = ry;
    else if (rank[rx] > rank[ry]) parent[ry] = rx;
    else { parent[ry] = rx; rank[rx]++; }
  }

  for (const { a, b } of pairs.values()) union(a, b);

  const groups = new Map<number, number[]>();
  for (let i = 0; i < entities.length; i++) {
    const root = find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push(i);
  }

  // Stage 3 — Pick primary per group, build proposals
  const merges: MergeProposal[] = [];

  for (const members of groups.values()) {
    if (members.length < 2) continue;

    // Primary: most aliases → longest name → lowest index
    members.sort((x, y) => {
      const aliasCountDiff = (entities[y].aliases?.length ?? 0) - (entities[x].aliases?.length ?? 0);
      if (aliasCountDiff !== 0) return aliasCountDiff;
      const nameLenDiff = entities[y].name.length - entities[x].name.length;
      if (nameLenDiff !== 0) return nameLenDiff;
      return x - y;
    });

    const primaryIdx = members[0];
    const absorbIdx = members.slice(1);

    // Combined aliases: all names/aliases in group, excluding primary name
    const primaryNameLower = entities[primaryIdx].name.toLowerCase();
    const allNames = new Set<string>();
    for (const idx of members) {
      for (const n of [entities[idx].name, ...(entities[idx].aliases ?? [])]) {
        if (n.toLowerCase() !== primaryNameLower) allNames.add(n);
      }
    }

    // Best reason from constituent pairs
    let bestStrength = 0;
    let bestReason = '';
    for (const p of pairs.values()) {
      const pa = find(p.a), pb = find(p.b);
      if (pa === find(primaryIdx) || pb === find(primaryIdx)) {
        if (p.strength > bestStrength) { bestStrength = p.strength; bestReason = p.reason; }
      }
    }

    merges.push({
      id: crypto.randomUUID(),
      primaryName: entities[primaryIdx].name,
      absorbedNames: absorbIdx.map((i) => entities[i].name),
      reason: bestReason.startsWith('exact') ? 'They share a name.' : 'Their names are alike.',
      combinedAliases: [...allNames],
    });
  }

  return { entityType, merges, splits: [] };
}

// ─── Prompts ────────────────────────────────────────────────────────────────

export const CHAR_RECONCILE_SYSTEM = `You are a literary data quality analyst. You review character lists extracted from books and identify duplicates (same person listed under different names) and incorrect merges (distinct people incorrectly combined into one entry).

CRITICAL RULES:
- Base your analysis ONLY on the character data provided — names, aliases, descriptions, relationships, locations, lastSeen, and recentEvents. Do NOT use any external knowledge of the book or series.
- Characters where one name is a prefix or substring of the other are strong merge candidates. Patronymics ("Son of X"), titles ("King", "Lord"), and epithets ("the White") are NOT surnames — they do not indicate different characters.
- Do NOT merge characters who have genuinely different family names (e.g. "Jon Snow" and "Jon Arryn" are DIFFERENT people).
- Do NOT merge characters who are at different locations or have conflicting relationships.
- Focus on the POTENTIAL DUPLICATES section if provided — pairs listed there deserve careful examination. Characters NOT listed there are unlikely to be duplicates.
- Only merge when you are CERTAIN they are the same person — when in doubt, keep them separate.
- Prefer keeping characters separate over merging. False merges destroy information; false splits are easily fixed later.

Your output must be valid JSON and nothing else.`;

export const CHAR_RECONCILE_SCHEMA = `{
  "mergeGroups": [
    {
      "primary": 0,
      "absorb": [3],
      "reason": "Brief explanation of why these are the same person",
      "combinedAliases": ["all names and aliases for this person"]
    }
  ],
  "splits": [
    {
      "sourceIndex": 5,
      "reason": "Brief explanation of why this entry is actually two people",
      "newEntries": [
        { "name": "Person A full name", "aliases": ["..."], "description": "..." },
        { "name": "Person B full name", "aliases": ["..."], "description": "..." }
      ]
    }
  ]
}`;

export const LOC_RECONCILE_SYSTEM = `You are a literary data quality analyst. You review location lists extracted from books and identify duplicates (same place listed under different names) and incorrect merges (distinct places incorrectly combined into one entry).

CRITICAL RULES:
- Base your analysis ONLY on the location data provided — names, aliases, descriptions, relationships, arcs, parentLocations, and recentEvents. Do NOT use any external knowledge of the book.
- Geographic qualifiers ("the city of X", "X Province") and formal variants ("Kingdom of Rohan" vs "Rohan") are strong merge candidates — these often refer to the same place.
- Do NOT merge locations that have different parent locations or clearly distinct descriptions.
- Focus on the POTENTIAL DUPLICATES section if provided — pairs listed there deserve careful examination. Locations NOT listed there are unlikely to be duplicates.
- Only merge when you are CERTAIN they are the same place — when in doubt, keep them separate.
- Prefer keeping locations separate over merging. False merges destroy information; false splits are easily fixed later.

Your output must be valid JSON and nothing else.`;

export const LOC_RECONCILE_SCHEMA = `{
  "mergeGroups": [
    {
      "primary": 0,
      "absorb": [2],
      "reason": "Brief explanation of why these are the same place",
      "combinedAliases": ["all names and aliases for this place"]
    }
  ],
  "splits": [
    {
      "sourceIndex": 4,
      "reason": "Brief explanation of why this entry is actually two places",
      "newEntries": [
        { "name": "Place A name", "aliases": ["..."], "description": "..." },
        { "name": "Place B name", "aliases": ["..."], "description": "..." }
      ]
    }
  ]
}`;

// ─── Prompt builders ────────────────────────────────────────────────────────

export function buildCharReconcilePrompt(
  bookTitle: string, bookAuthor: string, characters: Character[], chapterExcerpts?: string, maxExcerptChars?: number,
): string {
  const charBlock = characters.map((c, i) => {
    const rels = c.relationships?.length
      ? c.relationships.map((r) => `${r.character} (${r.relationship})`).join(', ')
      : 'none';
    return `#${i}: ${c.name}
${c.aliases?.length ? `  Aliases: ${c.aliases.join(', ')}\n` : ''}  Importance: ${c.importance}, Status: ${c.status}
  Location: ${c.currentLocation ?? 'Unknown'}
  Last seen: ${c.lastSeen || 'Unknown'}
  Description: ${c.description ?? 'No description'}
  Recent events: ${c.recentEvents || 'None'}
  Relationships: ${rels}`;
  }).join('\n\n');

  const textSection = chapterExcerpts
    ? `\nRECENT CHAPTER TEXT (use to verify whether character names actually appear in the book):\n${chapterExcerpts.slice(0, maxExcerptChars ?? 15_000)}\n`
    : '';

  const overlaps = computeNameOverlaps(characters);
  const overlapSection = overlaps.length > 0
    ? `\nPOTENTIAL DUPLICATES TO EXAMINE (verify using descriptions, relationships, and locations before merging):\n${overlaps.map((o) => `- #${o.indexA} "${characters[o.indexA].name}" and #${o.indexB} "${characters[o.indexB].name}": ${o.reason}`).join('\n')}\n\nCharacters NOT listed above are unlikely to be duplicates — do not merge them unless you find strong evidence.\n`
    : '';

  return `BOOK: "${bookTitle}" by ${bookAuthor}
${textSection}
CHARACTER LIST (${characters.length} characters):
${charBlock}
${overlapSection}
Review these characters and identify:
1. MERGE groups: characters that are CLEARLY the same person listed twice (e.g., a full name "Matrim Cauthon" and a standalone nickname "Mat" that weren't linked). Only merge when the evidence is strong — shared relationships, matching descriptions, complementary aliases. Do NOT merge characters who merely share a first name, title, or common word.
2. SPLIT entries: characters that appear to be two or more distinct people incorrectly merged into one entry (e.g., conflicting locations, descriptions, or relationships suggesting two different people). For each split, describe what the separate entries should look like.
3. HALLUCINATIONS: if chapter text is provided, flag any characters whose name does NOT appear anywhere in the text — place them in a merge group with absorb only (no primary) or mark them for dropping.

When in doubt, do NOT merge — it is better to have a duplicate entry than to destroy a distinct character. If no merges or splits are needed, return {"mergeGroups": [], "splits": []}.

Return ONLY a JSON object (no markdown fences, no explanation):
${CHAR_RECONCILE_SCHEMA}`;
}

export function buildLocReconcilePrompt(
  bookTitle: string, bookAuthor: string, locations: LocationInfo[], characters: Character[], chapterExcerpts?: string, maxExcerptChars?: number,
): string {
  const locBlock = locations.map((l, i) => {
    const rels = l.relationships?.length
      ? l.relationships.map((r) => `${r.location} (${r.relationship})`).join(', ')
      : 'none';
    return `#${i}: ${l.name}
${l.aliases?.length ? `  Aliases: ${l.aliases.join(', ')}\n` : ''}${l.size ? `  Size: ${l.size}\n` : ''}  Arc: ${l.arc ?? 'Unknown'}
  Parent location: ${l.parentLocation ?? 'None'}
  Description: ${l.description ?? 'No description'}
  Recent events: ${l.recentEvents || 'None'}
  Relationships: ${rels}`;
  }).join('\n\n');

  const locMap = new Map<string, string[]>();
  for (const c of characters) {
    const loc = c.currentLocation ?? 'Unknown';
    if (!locMap.has(loc)) locMap.set(loc, []);
    locMap.get(loc)!.push(c.name);
  }
  const crossRef = [...locMap.entries()]
    .map(([loc, names]) => `  ${loc}: ${names.join(', ')}`)
    .join('\n');

  const textSection = chapterExcerpts
    ? `\nRECENT CHAPTER TEXT (use to verify whether location names actually appear in the book):\n${chapterExcerpts.slice(0, maxExcerptChars ?? 15_000)}\n`
    : '';

  const overlaps = computeNameOverlaps(locations);
  const overlapSection = overlaps.length > 0
    ? `\nPOTENTIAL DUPLICATES TO EXAMINE (verify using descriptions, relationships, and parent locations before merging):\n${overlaps.map((o) => `- #${o.indexA} "${locations[o.indexA].name}" and #${o.indexB} "${locations[o.indexB].name}": ${o.reason}`).join('\n')}\n\nLocations NOT listed above are unlikely to be duplicates — do not merge them unless you find strong evidence.\n`
    : '';

  return `BOOK: "${bookTitle}" by ${bookAuthor}
${textSection}
LOCATION LIST (${locations.length} locations):
${locBlock}
${overlapSection}
CHARACTERS AT EACH LOCATION (for cross-reference):
${crossRef}

Review these locations and identify:
1. MERGE groups: locations that are actually the same place (e.g., different names for the same city). A place inside another is never the same place: keep a room apart from its building, and a building apart from its city.
2. SPLIT entries: locations that appear to be distinct places incorrectly merged into one entry.

If no merges or splits are needed, return {"mergeGroups": [], "splits": []}.

Return ONLY a JSON object (no markdown fences, no explanation):
${LOC_RECONCILE_SCHEMA}`;
}

// ─── Arc reconciliation prompts ─────────────────────────────────────────────

export const ARC_RECONCILE_SYSTEM = `You are a literary data quality analyst. You review narrative arc lists extracted from books and identify duplicates (same plot thread listed under different names) and incorrect merges (distinct plot threads incorrectly combined into one entry).

Base your analysis ONLY on the arc data provided — names, statuses, characters, and summaries. Do NOT use any external knowledge of the book.

Your output must be valid JSON and nothing else.`;

export const ARC_RECONCILE_SCHEMA = `{
  "mergeGroups": [
    {
      "primary": 0,
      "absorb": [2],
      "reason": "Brief explanation of why these are the same plot thread",
      "combinedAliases": []
    }
  ],
  "splits": [
    {
      "sourceIndex": 3,
      "reason": "Brief explanation of why this entry is actually two plot threads",
      "newEntries": [
        { "name": "Arc A name", "summary": "..." },
        { "name": "Arc B name", "summary": "..." }
      ]
    }
  ]
}`;

export function buildArcReconcilePrompt(
  bookTitle: string, bookAuthor: string, arcs: NarrativeArc[], characters: Character[],
): string {
  const arcBlock = arcs.map((a, i) => {
    return `#${i}: ${a.name}
  Status: ${a.status}
  Characters: ${a.characters.length ? a.characters.join(', ') : 'none'}
  Summary: ${a.summary ?? 'No summary'}`;
  }).join('\n\n');

  const charSummary = characters.map((c) =>
    `- ${c.name} (${c.importance}, ${c.status})`
  ).join('\n');

  return `BOOK: "${bookTitle}" by ${bookAuthor}

ARC LIST (${arcs.length} arcs):
${arcBlock}

CHARACTERS (for cross-reference):
${charSummary}

Review these narrative arcs and identify:
1. MERGE groups: arcs that are clearly the same plot thread listed under different names (e.g., two arcs covering the same conflict or journey with overlapping characters).
2. SPLIT entries: arcs that appear to describe two or more distinct plot threads incorrectly combined into one entry (e.g., unrelated conflicts merged together).

When in doubt, do NOT merge — it is better to have a duplicate arc than to destroy a distinct plot thread. If no merges or splits are needed, return {"mergeGroups": [], "splits": []}.

Return ONLY a JSON object (no markdown fences, no explanation):
${ARC_RECONCILE_SCHEMA}`;
}

// ─── Index-to-name proposal translator ──────────────────────────────────────

export function indexProposalsToNamed(
  entityType: 'characters' | 'locations' | 'arcs',
  entities: Array<{ name: string; aliases?: string[] }>,
  raw: ReconcileResult<CharSplitEntry | LocSplitEntry | ArcSplitEntry>,
): ReconcileProposals {
  const merges: MergeProposal[] = [];
  const splits: SplitProposal[] = [];

  for (const group of raw.mergeGroups ?? []) {
    if (group.primary < 0 || group.primary >= entities.length) continue;
    const validAbsorb = (group.absorb ?? []).filter((i) => i >= 0 && i < entities.length && i !== group.primary);
    if (validAbsorb.length === 0) continue;
    merges.push({
      id: crypto.randomUUID(),
      primaryName: entities[group.primary].name,
      absorbedNames: validAbsorb.map((i) => entities[i].name),
      reason: group.reason ?? '',
      combinedAliases: group.combinedAliases ?? [],
    });
  }

  for (const split of raw.splits ?? []) {
    if (split.sourceIndex < 0 || split.sourceIndex >= entities.length) continue;
    if (!split.newEntries || split.newEntries.length < 2) continue;
    splits.push({
      id: crypto.randomUUID(),
      sourceName: entities[split.sourceIndex].name,
      reason: split.reason ?? '',
      newNames: [split.newEntries[0].name, split.newEntries[1].name],
      newEntries: split.newEntries.map((e) => ({
        name: e.name,
        ...('aliases' in e ? { aliases: (e as CharSplitEntry | LocSplitEntry).aliases } : {}),
        ...('description' in e ? { description: (e as CharSplitEntry | LocSplitEntry).description } : {}),
        ...('summary' in e ? { summary: (e as ArcSplitEntry).summary } : {}),
      })),
    });
  }

  return { entityType, merges, splits };
}

// ─── Apply logic ────────────────────────────────────────────────────────────

export function applyCharacterReconciliation(
  characters: Character[],
  response: ReconcileResult<CharSplitEntry>,
): { characters: Character[]; nameMap: Map<string, string> } {
  const result = characters.map((c) => ({ ...c }));
  const nameMap = new Map<string, string>();

  const validSplits = (response.splits ?? [])
    .filter((s) => s.sourceIndex >= 0 && s.sourceIndex < result.length && s.newEntries?.length >= 2);
  validSplits.sort((a, b) => b.sourceIndex - a.sourceIndex);

  for (const split of validSplits) {
    const source = result[split.sourceIndex];
    console.log(`[reconcile] Splitting character #${split.sourceIndex} "${source.name}": ${split.reason}`);
    const newChars: Character[] = split.newEntries.map((entry) => ({
      ...source,
      name: entry.name,
      aliases: entry.aliases ?? [],
      description: entry.description ?? source.description,
    }));
    result.splice(split.sourceIndex, 1, ...newChars);
  }

  const toRemove = new Set<number>();
  for (const group of response.mergeGroups ?? []) {
    if (group.primary < 0 || group.primary >= result.length) continue;
    const validAbsorb = (group.absorb ?? []).filter((i) => i >= 0 && i < result.length && i !== group.primary);
    if (validAbsorb.length === 0) continue;

    const primary = result[group.primary];
    console.log(`[reconcile] Merging characters: "${primary.name}" absorbs ${validAbsorb.map((i) => `"${result[i].name}"`).join(', ')}: ${group.reason}`);

    for (const idx of validAbsorb) {
      const absorbed = result[idx];
      const absorbedNames = [absorbed.name, ...(absorbed.aliases ?? [])];
      for (const n of absorbedNames) nameMap.set(n.toLowerCase(), primary.name);

      if (absorbed.description && absorbed.description.length > (primary.description?.length ?? 0)) {
        primary.description = absorbed.description;
      }
      const importanceOrder: Record<string, number> = { main: 3, secondary: 2, minor: 1 };
      if ((importanceOrder[absorbed.importance] ?? 0) > (importanceOrder[primary.importance] ?? 0)) {
        primary.importance = absorbed.importance;
      }
      const existingRels = new Set(primary.relationships?.filter((r) => r.character).map((r) => r.character.toLowerCase()) ?? []);
      for (const rel of (absorbed.relationships ?? []).filter((r) => r.character)) {
        if (!existingRels.has(rel.character.toLowerCase())) {
          primary.relationships = [...(primary.relationships ?? []), rel];
          existingRels.add(rel.character.toLowerCase());
        }
      }
      toRemove.add(idx);
    }

    const allAliases = new Set([
      ...(primary.aliases ?? []),
      ...(group.combinedAliases ?? []),
    ].map((s) => s.trim()).filter((s) => s && s.toLowerCase() !== primary.name.toLowerCase()));
    primary.aliases = [...allAliases];
  }

  const removeList = [...toRemove].sort((a, b) => b - a);
  for (const idx of removeList) result.splice(idx, 1);

  for (const char of result) {
    if (char.relationships) {
      char.relationships = char.relationships.filter((r) => r.character).map((r) => ({
        ...r,
        character: nameMap.get(r.character.toLowerCase()) ?? r.character,
      }));
    }
  }

  return { characters: result, nameMap };
}

export function applyLocationReconciliation(
  locations: LocationInfo[],
  characters: Character[],
  response: ReconcileResult<LocSplitEntry>,
): { locations: LocationInfo[]; characters: Character[] } {
  const result = locations.map((l) => ({ ...l }));
  const locNameMap = new Map<string, string>();

  const validSplits = (response.splits ?? [])
    .filter((s) => s.sourceIndex >= 0 && s.sourceIndex < result.length && s.newEntries?.length >= 2);
  validSplits.sort((a, b) => b.sourceIndex - a.sourceIndex);

  for (const split of validSplits) {
    const source = result[split.sourceIndex];
    console.log(`[reconcile] Splitting location #${split.sourceIndex} "${source.name}": ${split.reason}`);
    const newLocs: LocationInfo[] = split.newEntries.map((entry) => ({
      ...source,
      name: entry.name,
      aliases: entry.aliases?.length ? entry.aliases : undefined,
      description: entry.description ?? source.description,
    }));
    result.splice(split.sourceIndex, 1, ...newLocs);
  }

  const toRemove = new Set<number>();
  for (const group of response.mergeGroups ?? []) {
    if (group.primary < 0 || group.primary >= result.length) continue;
    const validAbsorb = (group.absorb ?? []).filter((i) => i >= 0 && i < result.length && i !== group.primary);
    if (validAbsorb.length === 0) continue;

    const primary = result[group.primary];
    console.log(`[reconcile] Merging locations: "${primary.name}" absorbs ${validAbsorb.map((i) => `"${result[i].name}"`).join(', ')}: ${group.reason}`);

    for (const idx of validAbsorb) {
      const absorbed = result[idx];
      const absorbedNames = [absorbed.name, ...(absorbed.aliases ?? [])];
      for (const n of absorbedNames) locNameMap.set(n.toLowerCase(), primary.name);

      if (absorbed.description && absorbed.description.length > (primary.description?.length ?? 0)) {
        primary.description = absorbed.description;
      }
      const existingRels = new Set(primary.relationships?.filter((r) => r.location).map((r) => r.location.toLowerCase()) ?? []);
      for (const rel of (absorbed.relationships ?? []).filter((r) => r.location)) {
        if (!existingRels.has(rel.location.toLowerCase())) {
          primary.relationships = [...(primary.relationships ?? []), rel];
          existingRels.add(rel.location.toLowerCase());
        }
      }
      if (!primary.arc && absorbed.arc) primary.arc = absorbed.arc;

      toRemove.add(idx);
    }

    const allAliases = new Set([
      ...(primary.aliases ?? []),
      ...(group.combinedAliases ?? []),
    ].map((s) => s.trim()).filter((s) => s && s.toLowerCase() !== primary.name.toLowerCase()));
    primary.aliases = allAliases.size > 0 ? [...allAliases] : undefined;
  }

  const removeList = [...toRemove].sort((a, b) => b - a);
  for (const idx of removeList) result.splice(idx, 1);

  for (const loc of result) {
    if (loc.relationships) {
      loc.relationships = loc.relationships.filter((r) => r.location).map((r) => ({
        ...r,
        location: locNameMap.get(r.location.toLowerCase()) ?? r.location,
      }));
    }
  }

  const updatedChars = characters.map((c) => renameWhereabouts(c, (at) => locNameMap.get(at.toLowerCase()) ?? at));

  return { locations: relinkPlaces(result), characters: updatedChars };
}

export function updateArcReferences(
  arcs: AnalysisResult['arcs'],
  nameMap: Map<string, string>,
): AnalysisResult['arcs'] {
  if (!arcs?.length || nameMap.size === 0) return arcs;
  return arcs.map((arc) => ({
    ...arc,
    characters: [...new Set(arc.characters.filter(Boolean).map((c) => nameMap.get(c.toLowerCase()) ?? c))],
  }));
}

// ─── Orchestrator ───────────────────────────────────────────────────────────

export type CallAndParseFn = <T>(system: string, userPrompt: string, label: string) => Promise<T | null>;

/** What can't be one thing, whatever the model says: a room and its building, or Mr. and Mrs. Dursley. */
function possibleMerges<T extends { name: string; aliases?: string[] }, S>(entities: T[], response: ReconcileResult<S>, canBeSame: (a: T, b: T) => boolean): ReconcileResult<S> {
  const mergeGroups = (response.mergeGroups ?? []).flatMap((g) => {
    const primary = entities[g.primary];
    const absorb = primary ? (g.absorb ?? []).filter((i) => i !== g.primary && entities[i] && canBeSame(primary, entities[i])) : [];
    // Only names they already had: the model has added "none", and names of its own.
    return absorb.length ? [{ ...g, absorb, combinedAliases: absorb.flatMap((i) => [entities[i].name, ...(entities[i].aliases ?? [])]) }] : [];
  });
  return { ...response, mergeGroups };
}

/** Nobody is their own ex-wife: a relationship between two people means there are two. */
function areRelated(a: Character, b: Character): boolean {
  const names = (c: Character) => new Set([c.name, ...(c.aliases ?? [])].map((n) => n.toLowerCase()));
  const knows = (x: Character, y: Character) => (x.relationships ?? []).some((r) => r.character && names(y).has(r.character.toLowerCase()) && !names(x).has(r.character.toLowerCase()) && !/\b(same|alias|also known|identity|true name|real name)\b/i.test(r.relationship ?? ''));
  return knows(a, b) || knows(b, a);
}

/** Mrs. Parsons, who died in the first chapter, isn't the Mrs. McGibbons whom they meet later. */
const areDeadAndAlive = (a: Character, b: Character) => [a, b].some((c) => c.status === 'dead') && [a, b].some((c) => c.status === 'alive') && nameParts(a.name).length > 0 && nameParts(b.name).length > 0 && !shareParts(a.name, b.name);

const canBeSamePerson = (a: Character, b: Character) => !areDeadAndAlive(a, b) && !haveOpposingTitles(a.name, b.name) && !haveOtherNumbers(a.name, b.name) && !isFamily(a, b) && !areRelated(a, b);

function canBeSamePlace(a: LocationInfo, b: LocationInfo, places: LocationInfo[]): boolean {
  if ((a.size && b.size && a.size !== b.size) || haveOtherNumbers(a.name, b.name)) return false;
  const [aroundA, aroundB] = [placesAround(a, places), placesAround(b, places)];
  if (aroundA.includes(b) || aroundB.includes(a)) return false;
  // Rooms in two different buildings. One of them may just be known less exactly: in the city, and in its palace.
  const [inA, inB] = [findPlace(places, a.parentLocation), findPlace(places, b.parentLocation)];
  return !inA || !inB || inA === inB || aroundA.includes(inB) || aroundB.includes(inA);
}

export async function reconcileResult(
  result: AnalysisResult,
  bookTitle: string,
  bookAuthor: string,
  chapterExcerpts: string | undefined,
  callAndParse: CallAndParseFn,
  maxExcerptChars?: number,
): Promise<AnalysisResult> {
  let characters = result.characters;
  let locations = result.locations;
  let arcs = result.arcs;

  // Pass 1: Character reconciliation
  console.log(`[reconcile] Pass 1: characters (${characters.length} entries)`);
  const charReply = await callAndParse<ReconcileResult<CharSplitEntry>>(
    CHAR_RECONCILE_SYSTEM,
    buildCharReconcilePrompt(bookTitle, bookAuthor, characters, chapterExcerpts, maxExcerptChars),
    'char-reconcile',
  );

  const charResponse = charReply && possibleMerges(characters, charReply, canBeSamePerson);
  let nameMap = new Map<string, string>();
  if (charResponse && (charResponse.mergeGroups?.length || charResponse.splits?.length)) {
    const charResult = applyCharacterReconciliation(characters, charResponse);
    characters = charResult.characters;
    nameMap = charResult.nameMap;
    arcs = updateArcReferences(arcs, nameMap);
    console.log(`[reconcile] Pass 1 done: ${characters.length} characters after reconciliation`);
  } else {
    console.log('[reconcile] Pass 1 done: no character changes needed');
  }

  // Pass 2: Location reconciliation
  if (locations?.length) {
    console.log(`[reconcile] Pass 2: locations (${locations.length} entries)`);
    const places = locations;
    const locReply = await callAndParse<ReconcileResult<LocSplitEntry>>(
      LOC_RECONCILE_SYSTEM,
      buildLocReconcilePrompt(bookTitle, bookAuthor, locations, characters, chapterExcerpts, maxExcerptChars),
      'loc-reconcile',
    );

    const locResponse = locReply && possibleMerges(places, locReply, (a, b) => canBeSamePlace(a, b, places));
    if (locResponse && (locResponse.mergeGroups?.length || locResponse.splits?.length)) {
      const locResult = applyLocationReconciliation(locations, characters, locResponse);
      locations = locResult.locations;
      characters = locResult.characters;
      console.log(`[reconcile] Pass 2 done: ${locations.length} locations after reconciliation`);
    } else {
      console.log('[reconcile] Pass 2 done: no location changes needed');
    }
  }

  return {
    characters,
    locations: locations?.length ? locations : undefined,
    arcs: arcs?.length ? arcs : undefined,
    summary: result.summary,
  };
}
