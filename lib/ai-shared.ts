/**
 * Shared AI prompt-building and response-parsing logic.
 * Pure TypeScript — works in the browser and in Node.js (tests and eval).
 */

import type { AnalysisResult, LocationInfo } from '@/types';
import { haveOpposingTitles, haveOtherNumbers, nameParts, shareParts, TITLES, withoutTitles } from './names';
import { PLACE_LINKS, PLACE_SIZES, findPlace, isSamePlace, linkCharacters, placeInside, placeKey, relinkPlaces, stopsOf, placeAliases, nameLate, renameRooms } from './place-tree';

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

export const SYSTEM_PROMPT = `You are a literary companion that helps readers keep track of characters in the book they are currently reading. Your most important rule is NEVER SPOILING anything beyond what appears in the text provided.

STRICT ANTI-SPOILER RULES (follow these without exception):
1. Base ALL information SOLELY on the text excerpt provided — nothing else.
2. If you recognise this book or series, IGNORE that knowledge entirely. Pretend you have never seen it before.
3. Only report facts that are explicitly stated or clearly implied by the text given.
4. If a character's fate, location, or status is uncertain based on the text, say so — do NOT infer from broader knowledge.
5. Do NOT hint at, foreshadow, or allude to future events in any way.
6. If a character has not appeared yet in the provided text, do NOT include them.

CHARACTER EXTRACTION RULES:
- Include every named character who LITERALLY APPEARS BY NAME in the text provided — protagonists, antagonists, and minor characters alike.
- A character mentioned once by name still gets an entry.
- Never filter, skip, or summarize away characters because they seem unimportant.
- If the story is told by someone who says "I", they are a character in every chapter they tell, even if nobody says their name. List them with "narrator": true, under their name if the book has given it, otherwise as "Narrator".

ANTI-HALLUCINATION RULES (critical):
- ONLY include characters whose name or alias literally appears as text in the provided chapter, apart from the narrator.
- Do NOT invent or infer characters from context clues, summaries, or your knowledge of the book/series.
- Titles and epithets for the same person must be listed as aliases, not separate entries.

NAME FIELD RULES (critical):
- The "name" field must contain ONLY the canonical character name — nothing else.
- NEVER embed alias lists, annotations, or bracketed text in "name" (e.g. do NOT write "Gandalf [aliases: Greyhaim, Stormcloak]" or "Gandalf Aliases[Greyhaim, Stormcloak]").
- Aliases ALWAYS go in the separate "aliases" array, never inside the name string.

Your output must be valid JSON and nothing else.`;

const PLACE_RULES = `PLACE RULES:
- List each place where someone is or stops on the way, and the bigger places the text says it is in. Skip places only mentioned in passing.
- In a big building, ship or grounds, every room or spot where a scene happens is a place of its own, inside it: "Great Hall", "kitchens", "north tower", "boathouse". Don't leave people at the building when the text says which room. Furniture, such as a table, isn't a place.
- "name": the proper name alone. If it has none, start with its owner or building: "Anna's cottage", "Red Lion kitchen". Never just "kitchen".
- "size": cosmos (galaxy, solar system), world (planet, moon, separate realm), region (country, island, sea, forest), settlement (city, village), district (neighborhood, street), site (building, ship, cave, field), room (room, deck, cell).
- "parentLocation": a room is in its building, a building in its street or town, a town in its country. Only if the text says so, even for real places.
- List a known place again if this text places one marked "not placed", or if it moved: a ship that sailed, or anything carried off, gets its parent when the text ends.
- "relationships": only where neither place is inside the other and the text states it. Never infer directions.
- A character's "stops": for anyone who changes place, each listed place they are in, in order, at most 6. Leave out places only remembered, planned or talked about.
- A character's "currentLocation": the smallest listed place they are in when the text ends. Add the place if missing. No extra words like "on the way to". Being talked about doesn't move anyone.`;

export const SCHEMA = `{
  "characters": [
    {
      "name": "Full character name",
      "aliases": ["nickname", "title", "other names"],
      "importance": "main" | "secondary" | "minor",
      "status": "alive" | "dead" | "unknown" | "uncertain",
      "lastSeen": "Chapter title where they last appeared",
      "stops": ["listed places they were in during this text, in order"],
      "currentLocation": "Place they were last in, as named in the location list, or 'Unknown'",
      "description": "1–2 sentence description of who they are, their role, and appearance/personality as established so far",
      "relationships": [
        { "character": "Other character's name", "relationship": "How they relate" }
      ],
      "recentEvents": "Key things that have happened to or involving this character in the most recent chapters read"
    }
  ],
  "locations": [
    {
      "name": "Location name",
      "kind": "e.g. 'inn', 'kingdom', 'ship'",
      "size": "${PLACE_SIZES.join('" | "')}",
      "parentQuote": "4–20 words copied exactly from the text that show the parent",
      "parentLocation": "Smallest listed or known place it is inside, if the text says",
      "moves": true only for a ship, train or similar,
      "description": "1–2 sentence description of this place — what kind of place it is, its significance, atmosphere, or notable features as established in the text",
      "relationships": [
        { "location": "Another location name", "relationship": "${PLACE_LINKS.join('" | "')}" }
      ]
    }
  ],
  "arcs": [
    {
      "name": "Short name for this plot thread (e.g. 'Frodo's journey to Mordor')",
      "status": "active" | "resolved" | "dormant",
      "characters": ["character names involved in this arc"],
      "summary": "1–2 sentences on where this arc stands right now"
    }
  ],
  "summary": "2–3 sentence summary of where the story stands as of the current chapter, from the reader's perspective"
}`;

export const DELTA_SCHEMA = `{
  "updatedCharacters": [
    {
      "name": "Full character name",
      "aliases": ["nickname", "title", "other names"],
      "importance": "main" | "secondary" | "minor",
      "status": "alive" | "dead" | "unknown" | "uncertain",
      "lastSeen": "Chapter title where they last appeared",
      "stops": ["listed places they were in during this text, in order"],
      "currentLocation": "Place they were last in, as named in the location list, or 'Unknown'",
      "description": "1–2 sentence description (carry forward from existing state if unchanged)",
      "relationships": [
        { "character": "Other character's name", "relationship": "How they relate" }
      ],
      "recentEvents": "Key things that happened in the NEW chapter only"
    }
  ],
  "updatedLocations": [
    {
      "name": "Location name",
      "kind": "e.g. 'inn', 'kingdom', 'ship'",
      "size": "${PLACE_SIZES.join('" | "')}",
      "parentQuote": "4–20 words copied exactly from the text that show the parent",
      "parentLocation": "Smallest listed or known place it is inside, if the text says",
      "moves": true only for a ship, train or similar,
      "description": "1–2 sentence description of this place as revealed so far",
      "relationships": [
        { "location": "Another location name", "relationship": "${PLACE_LINKS.join('" | "')}" }
      ]
    }
  ],
  "updatedArcs": [
    {
      "name": "Arc name (must exactly match an existing arc name, or be new)",
      "status": "active" | "resolved" | "dormant",
      "characters": ["character names involved"],
      "summary": "1–2 sentences on where this arc stands after this chapter"
    }
  ],
  "summary": "2–3 sentence summary of where the story stands as of the current chapter"
}`;

// ---------------------------------------------------------------------------
// Prompt builders
// ---------------------------------------------------------------------------

export function buildFullPrompt(bookTitle: string, bookAuthor: string, currentChapterTitle: string, text: string, allChapterTitles?: string[]): string {
  const tocBlock = allChapterTitles && allChapterTitles.length > 1
    ? `\nTABLE OF CONTENTS (${allChapterTitles.length} chapters total — use this to calibrate arc scope):\n${allChapterTitles.map((t, i) => `${i + 1}. ${t}`).join('\n')}\n`
    : '';
  return `I am reading "${bookTitle}" by ${bookAuthor}. I have just finished the chapter titled "${currentChapterTitle}".
${tocBlock}
Analyze the text below and extract a COMPLETE character roster — every named character who appears, from major protagonists to characters who appear in a single scene. Do not skip anyone because they seem minor.

TEXT I HAVE READ:
${text}

ARC RULES:
- An arc follows particular people and what they are trying to do. Name it after that: "Ned looks into Jon Arryn's death", not "The mystery" or "The war".
- List the 1–4 that this chapter really starts. More will come. Don't make one for every scene.
- "status": "active" = ongoing, "resolved" = the goal is met or lost, "dormant" = paused.

${PLACE_RULES}

Return ONLY a JSON object matching this exact schema (no markdown fences, no explanation):
${SCHEMA}`;
}

export function compactCharacterList(chars: AnalysisResult['characters']): string {
  return chars
    .map((c) => {
      const aliasStr = c.aliases?.length ? ` [aliases: ${c.aliases.join(', ')}]` : '';
      return `- ${c.name}${aliasStr} (${c.status}, last: ${c.lastSeen ?? '?'}, loc: ${c.currentLocation ?? '?'})`;
    })
    .join('\n');
}

export function buildUpdatePrompt(
  bookTitle: string,
  bookAuthor: string,
  currentChapterTitle: string,
  previousResult: AnalysisResult,
  newChaptersText: string,
): string {
  const prevCount = previousResult.characters.length;
  const arcList = (previousResult.arcs ?? [])
    .map((a) => `- ${a.name} [${a.status}]: ${a.summary}`)
    .join('\n');
  return `I am reading "${bookTitle}" by ${bookAuthor}. I have just finished the chapter titled "${currentChapterTitle}".

EXISTING CHARACTERS (${prevCount} already tracked — DO NOT reproduce this list in your output):
${compactCharacterList(previousResult.characters)}
${arcList ? `\nEXISTING NARRATIVE ARCS (carry forward unchanged arcs; only include in "updatedArcs" if this chapter changes them):\n${arcList}\n` : ''}
NEW CHAPTER TEXT TO PROCESS:
${newChaptersText}

INSTRUCTIONS — RETURN ONLY CHANGES, NOT THE FULL LIST:
1. Read the new chapter text carefully.
2. For each character who APPEARS in the new chapter: include them in "updatedCharacters" with updated fields (status, currentLocation, recentEvents, lastSeen). Keep description/relationships from existing state unless the chapter changes them.
3. For any BRAND NEW named character introduced in this chapter: include them in "updatedCharacters" with all fields filled in.
4. Do NOT include characters from the existing list who do not appear in the new chapter.
5. When returning an existing character, use their EXACT NAME from the existing list. Do NOT use a shortened form or alternate spelling.
6. ONLY include characters whose name or alias literally appears in the new chapter text. Do NOT hallucinate characters.
7. For any location that appears or is described in this chapter: include it in "updatedLocations" with a 1–2 sentence description. Only include locations with meaningful descriptions; omit vague or unnamed places.
6. For narrative arcs: review existing arcs (listed below) and include in "updatedArcs" only those that progressed, changed status, or are new this chapter. Combine arcs that have merged. Keep the total arc count to 3–7 — prefer merging over multiplying.
7. Update the summary to reflect the story as of the current chapter.
8. Do NOT use any knowledge of this book beyond what is listed above and the new chapter text.

Return ONLY a JSON object with "updatedCharacters", "updatedLocations", "updatedArcs", and "summary" (no markdown fences, no explanation):
${DELTA_SCHEMA}`;
}

/**
 * Tiered-context variant of buildUpdatePrompt. Replaces the unbounded
 * EXISTING CHARACTERS list with two tiers: detailed (mentioned + recent)
 * and sketch (name-only roster, so the LLM doesn't dup against existing
 * entries it can't see in full).
 */
export function buildUpdatePromptTiered(
  bookTitle: string,
  bookAuthor: string,
  currentChapterTitle: string,
  fullCharsBlock: string,
  sketchCharsBlock: string,
  arcList: string,
  placeList: string,
  newChaptersText: string,
): string {
  const knownSection = fullCharsBlock
    ? `KNOWN CHARACTERS (full detail — these have appeared recently or are mentioned in this chapter):\n${fullCharsBlock}\n`
    : '';
  const rosterSection = sketchCharsBlock
    ? `\nALSO TRACKED (not in this chapter, as far as we know; if one of them is, update them under this exact name):\n${sketchCharsBlock}\n`
    : '';
  return `I am reading "${bookTitle}" by ${bookAuthor}. I have just finished the chapter titled "${currentChapterTitle}".

${knownSection}${rosterSection}${placeList ? `\nKNOWN PLACES (use the exact name if this chapter means one of them; a place that is only like one of them is new, and gets its own name):\n${placeList}\n` : ''}${arcList ? `\nEXISTING NARRATIVE ARCS (carry forward unchanged arcs; only include in "updatedArcs" if this chapter changes them):\n${arcList}\n` : ''}
NEW CHAPTER TEXT TO PROCESS:
${newChaptersText}

INSTRUCTIONS — RETURN ONLY CHANGES, NOT THE FULL LIST:
1. Read the new chapter text carefully.
2. For each character who APPEARS in the new chapter: include them in "updatedCharacters" with updated fields.
3. For any BRAND NEW named character introduced in this chapter: include them in "updatedCharacters" with all fields filled in.
4. Do NOT include characters from KNOWN CHARACTERS or ALSO TRACKED who do not appear in the new chapter.
5. When returning an existing character, use their EXACT NAME from KNOWN CHARACTERS or ALSO TRACKED. Do NOT use a shortened form.
6. ONLY include characters whose name or alias literally appears in the new chapter text. Do NOT hallucinate characters.
7. For any location appearing in this chapter: include it in "updatedLocations", following the PLACE RULES below.
8. For narrative arcs: an arc follows particular people and what they are trying to do, and is named after that ("Merry and Pippin escape the orcs", not "The war"). Include in "updatedArcs" those that moved on in this chapter, under their exact names. If this chapter's people are after something no active arc covers, or a group has split up, add a NEW arc for them instead of stretching an old one. Mark an arc "resolved" once its goal is met or lost.
9. Update the summary to reflect the story as of the current chapter.
10. Do NOT use any knowledge of this book beyond what is listed above and the new chapter text.

${PLACE_RULES}

Return ONLY a JSON object with "updatedCharacters", "updatedLocations", "updatedArcs", and "summary" (no markdown fences, no explanation):
${DELTA_SCHEMA}`;
}

/** Added to an update prompt when the first reply left people out. */
export const askForMissing = (names: string[]) => `

ONLY RETURN WHAT IS MISSING. A first pass over this chapter left out these names, which the text uses for someone who speaks or acts: ${names.join(', ')}.
- Return an entry in "updatedCharacters" for each of them who is a person, with every field filled in, including where they are.
- If a name belongs to someone in KNOWN CHARACTERS, return that person under their known name, with the other name in "aliases".
- Skip names that aren't people. Return nobody else.
- "updatedLocations": only places these people are in that aren't known yet. "updatedArcs": []. "summary": "".`;

// ---------------------------------------------------------------------------
// Name sanitization
// ---------------------------------------------------------------------------

// Strips trailing alias-list annotations the LLM occasionally regurgitates into
// the `name` field — patterns like ` [aliases: a, b]`, ` Aliases[a, b]`, or
// ` (aliases a, b)`. Returns the cleaned name plus any extracted alias values
// so callers can fold them back into the entity's aliases array.
const ALIAS_SUFFIX_RE = /\s*[[(]?\s*aliases?\b[\s:]*[[(]?\s*([^\])]*?)\s*[\])]+\s*$/i;
const NOISE_ALIAS_RE = /^(none|n\/a|null|empty|no aliases?|unknown)$/i;

export function cleanEntityName(name: string): { name: string; extractedAliases: string[] } {
  if (!name) return { name: '', extractedAliases: [] };
  const match = name.match(ALIAS_SUFFIX_RE);
  if (!match) return { name: name.trim(), extractedAliases: [] };
  const cleaned = name.slice(0, match.index).trim();
  const extracted = match[1]
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter((s) => s && !NOISE_ALIAS_RE.test(s));
  return { name: cleaned || name.trim(), extractedAliases: extracted };
}

export function sanitizeEntityNames<T extends { name: string; aliases?: string[] }>(entities: T[] | undefined): T[] {
  if (!entities) return [];
  return entities.map((e) => {
    if (!e.name) return e;
    const { name, extractedAliases } = cleanEntityName(e.name);
    if (name === e.name && extractedAliases.length === 0) return e;
    const merged = [...(e.aliases ?? []), ...extractedAliases];
    const seen = new Set<string>();
    const dedup: string[] = [];
    for (const a of merged) {
      const key = a.toLowerCase().trim();
      if (!key || key === name.toLowerCase().trim() || seen.has(key)) continue;
      seen.add(key);
      dedup.push(a);
    }
    return { ...e, name, aliases: dedup };
  });
}

// ---------------------------------------------------------------------------
// Name matching
// ---------------------------------------------------------------------------

export function levenshtein(a: string, b: string): number {
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[j], dp[j - 1]);
      prev = temp;
    }
  }
  return dp[n];
}

const nameWords = (name: string) => name.toLowerCase().split(/[\s,.]+/).filter((w) => w && w !== 'the');

/** First names an entry is known to have used with this surname: "Old Odo Proudfoot" gives "odo". */
const firstNames = (e: { name: string; aliases?: string[] }, surname: string) =>
  [e.name, ...(e.aliases ?? [])].map(nameWords)
    .filter((w) => w[w.length - 1] === surname)
    .flatMap((w) => w.slice(0, -1).filter((x) => !TITLES.has(x)).slice(0, 1));

/** Relatives: both have a first name with this surname, and none in common. */
function areRelatives(a: { name: string; aliases?: string[] }, b: { name: string; aliases?: string[] }, surname: string): boolean {
  const [fa, fb] = [firstNames(a, surname), firstNames(b, surname)];
  return fa.length > 0 && fb.length > 0 && !fa.some((n) => fb.includes(n));
}

/** "Esmar Tuek" and "Staban Tuek": one family, two people. "Sam Tarly" may be short for "Samwell Tarly". */
export function isFamily(a: Named, b: Named): boolean {
  const last = (n: string) => nameWords(n).at(-1) ?? '';
  const surname = last(a.name);
  if (!surname || surname !== last(b.name) || !areRelatives(a, b, surname)) return false;
  return !firstNames(a, surname).some((x) => firstNames(b, surname).some((y) => x.slice(0, 2) === y.slice(0, 2)));
}

type Named = { name: string; aliases?: string[] };

/** The last names an entry has used, such as "baratheon". Only capitalized ones: "Frodo my lad" has none. */
const surnames = (e: Named) => [e.name, ...(e.aliases ?? [])].flatMap((n) => {
  const words = n.trim().split(/\s+/);
  const last = words[words.length - 1];
  return words.length > 1 && /^\p{Lu}/u.test(last) && !TITLES.has(last.toLowerCase()) ? [last.toLowerCase()] : [];
});

/**
 * Different people with one first name: "Robert", also called "Robert Baratheon", and
 * "Robert Arryn". Both last names must be a family's, shared with someone else, because
 * "Daenerys Stormborn" and "Daenerys Targaryen" are the same person.
 */
export function areNamesakes(a: Named, b: Named, everyone: Named[]): boolean {
  // "King Robert" ends in a first name.
  const firsts = new Set([a, b].flatMap((e) => nameWords(e.name).filter((w) => !TITLES.has(w)).slice(0, 1)));
  const [sa, sb] = [a, b].map((e) => surnames(e).filter((n) => !firsts.has(n)));
  if (firsts.size !== 1 || !sa.length || !sb.length || sa.some((n) => sb.includes(n))) return false;
  const others = everyone.filter((e) => e.name !== a.name && e.name !== b.name);
  const isFamily = (n: string) => others.some((e) => surnames(e).includes(n));
  return sa.some(isFamily) && sb.some(isFamily);
}

/**
 * Whether two entries are the same person or place. Sharing a word isn't enough:
 * relatives share surnames, and "Jim's mother" is not "Jim's father".
 */
export function isSameEntity(a: { name: string; aliases?: string[] }, b: { name: string; aliases?: string[] }): boolean {
  if (haveOpposingTitles(a.name, b.name) || haveOtherNumbers(a.name, b.name)) return false;
  const norm = (n: string) => n.toLowerCase().trim();
  const namesA = new Set([a.name, ...(a.aliases ?? [])].map(norm).filter(Boolean));
  if ([b.name, ...(b.aliases ?? [])].some((n) => namesA.has(norm(n)))) return true;

  // One main name contains the other: "Livesey" and "Dr. Livesey"
  const [short, long] = [nameWords(a.name), nameWords(b.name)].sort((x, y) => x.length - y.length);
  if (short.join('').length >= 4 && short.every((w) => long.includes(w)) && !areRelatives(a, b, short[short.length - 1])) return true;

  // One letter more or less is a spelling: "Trelawny". A different letter is often someone else: "Galdor" and "Gildor".
  // Titles don't count: "Mr. Dursley" and "Mrs. Dursley".
  // Nor is it a slip if only one has a title: "Father Joseph" on Luna isn't "Josep" on a ship.
  const [na, nb] = [withoutTitles(a.name), withoutTitles(b.name)];
  return nameWords(a.name).length === nameWords(b.name).length && na.length >= 5 && nb.length >= 5 && na.length !== nb.length && na[0] === nb[0] && levenshtein(na, nb) <= 1;
}

const IMPORTANCE_ORDER: Record<string, number> = { main: 3, secondary: 2, minor: 1 };

// ---------------------------------------------------------------------------
// Delta merge
// ---------------------------------------------------------------------------

/** The longer form of one name. Of two different names, the new one ("Strider" becomes "Aragorn"), unless the old one is fuller. */
function betterName(old: string, now: string): string {
  // "James Holden" is no fuller than "Jim Holden", whom the reader knows by that name.
  const [before, after] = [nameParts(old), nameParts(now)];
  if (shareParts(old, now) && before.length > 1 && before.length === after.length && before[0] !== after[0]) return old;
  if (shareParts(old, now)) return now.length >= old.length ? now : old;
  return Math.min(nameParts(now).length, 2) >= Math.min(nameParts(old).length, 2) ? now : old;
}

/** What people are listed as, by any of their names. A name that several go by stays as it is. */
export function knownNames(people: Named[]): (name: string) => string {
  const plain = (n: string) => n.toLowerCase().trim();
  const listed = new Set(people.map((p) => plain(p.name)));
  return (name) => {
    if (listed.has(plain(name))) return name;
    const owners = people.filter((p) => p.aliases?.some((a) => plain(a) === plain(name)));
    return owners.length === 1 ? owners[0].name : name;
  };
}

export function mergeDelta(
  previous: AnalysisResult,
  delta: { updatedCharacters?: AnalysisResult['characters']; updatedLocations?: AnalysisResult['locations']; updatedArcs?: AnalysisResult['arcs']; summary?: string },
): AnalysisResult {
  const cleanedDeltaChars = sanitizeEntityNames(delta.updatedCharacters);
  const cleanedDeltaLocs = sanitizeEntityNames(delta.updatedLocations);
  const merged = previous.characters.map((c) => ({ ...c }));
  const everyone = [...previous.characters, ...cleanedDeltaChars];
  // "Alpha Carl" beside Carl himself, whom the reader knows: a copy of him, not a fuller name. "Dr. Livesey" is Livesey.
  const listed = new Set(cleanedDeltaChars.map((c) => c.name?.toLowerCase().trim()));
  const isAnother = (known: Named, now: Named) => {
    const [short, long] = [nameWords(known.name), nameWords(now.name)], front = long.slice(0, long.length - short.length);
    return listed.has(known.name.toLowerCase().trim()) && previous.characters.some((c) => c.name === known.name) && !now.aliases?.some((a) => a.toLowerCase().trim() === known.name.toLowerCase().trim())
      && front.length > 0 && long.slice(front.length).join(' ') === short.join(' ') && !front.every((w) => TITLES.has(w));
  };
  // "Kelly", who serves the tea, isn't "Lieutenant Kelly", who died four books ago. Gandalf may come back.
  const isLaterNamesake = (known: AnalysisResult['characters'][number], now: AnalysisResult['characters'][number]) => known.status === 'dead' && now.status === 'alive' && known.importance !== 'main'
    && nameWords(known.name).length !== nameWords(now.name).length && withoutTitles(known.name) === withoutTitles(now.name);
  for (const updated of cleanedDeltaChars) {
    if (!updated.name) continue;
    // Primary name match first (strongest signal)
    let idx = merged.findIndex((c) => c.name.toLowerCase().trim() === updated.name.toLowerCase().trim());
    if (idx < 0) {
      // Alias-based matching with ambiguity check — if multiple characters match,
      // skip the merge to avoid combining distinct characters
      const candidates: number[] = [];
      for (let i = 0; i < merged.length; i++) {
        if (isSameEntity(merged[i], updated) && !areNamesakes(merged[i], updated, everyone) && !isAnother(merged[i], updated) && !isLaterNamesake(merged[i], updated)) {
          candidates.push(i);
        }
      }
      idx = candidates.length === 1 ? candidates[0] : -1;
    }
    if (idx >= 0) {
      const existing = merged[idx];
      const canonicalName = betterName(existing.name, updated.name);
      const allAliases = [...new Set([
        ...(existing.aliases ?? []),
        ...(updated.aliases ?? []),
        updated.name !== canonicalName ? updated.name : '',
        existing.name !== canonicalName ? existing.name : '',
      ].map((s) => s.trim()).filter((s) => s && s.toLowerCase() !== canonicalName.toLowerCase()))];
      // Intelligent field merging
      const validExistingRels = (existing.relationships ?? []).filter((r) => r.character && r.relationship);
      const relsSeen = new Map(validExistingRels.map((r) => [r.character.toLowerCase(), r]));
      for (const r of (updated.relationships ?? []).filter((r) => r.character && r.relationship)) {
        const key = r.character.toLowerCase();
        if (!relsSeen.has(key) || r.relationship.length > (relsSeen.get(key)!.relationship.length)) {
          relsSeen.set(key, r);
        }
      }
      const mergedDesc = (updated.description?.length ?? 0) > (existing.description?.length ?? 0)
        ? updated.description : existing.description;
      const mergedImportance = (IMPORTANCE_ORDER[updated.importance] ?? 0) > (IMPORTANCE_ORDER[existing.importance] ?? 0)
        ? updated.importance : existing.importance;
      const mergedRecent = updated.recentEvents || existing.recentEvents;
      merged[idx] = {
        ...existing, ...updated,
        name: canonicalName, aliases: allAliases,
        relationships: [...relsSeen.values()], description: mergedDesc,
        importance: mergedImportance, recentEvents: mergedRecent,
        // The dead are remembered and wondered about, which isn't news. Only being alive is.
        status: existing.status === 'dead' && updated.status !== 'alive' ? 'dead' : updated.status ?? existing.status,
        stops: [...(existing.stops ?? []), ...stopsOf(updated)],
      };
    } else {
      merged.push({ ...updated, stops: stopsOf(updated) });
    }
  }
  const prevLocations = previous.locations ?? [];
  const mergedLocations = prevLocations.map((l) => ({ ...l }));
  const parents: Array<[LocationInfo, string, string | undefined]> = [];
  for (const { parentLocation, parentQuote, ...updated } of cleanedDeltaLocs) {
    if (!updated.name) continue;
    const incoming = { ...updated, parentLocation };
    let idx = mergedLocations.indexOf(findPlace(mergedLocations, updated.name)!);
    if (idx < 0) idx = mergedLocations.findIndex((l) => isSamePlace(l, incoming, isSameEntity));
    if (idx >= 0) {
      const existing = mergedLocations[idx];
      const canonicalName = betterName(existing.name, updated.name);
      const allAliases = [...new Set([
        ...(existing.aliases ?? []),
        ...(updated.aliases ?? []),
        updated.name !== canonicalName ? updated.name : '',
        existing.name !== canonicalName ? existing.name : '',
      ].map((s) => s.trim()).filter((s) => s && s.toLowerCase() !== canonicalName.toLowerCase()))];
      const validExistingLocRels = (existing.relationships ?? []).filter((r) => r.location && r.relationship);
      const locRelsSeen = new Map(validExistingLocRels.map((r) => [r.location.toLowerCase(), r]));
      for (const r of (updated.relationships ?? []).filter((r) => r.location && r.relationship)) {
        const key = r.location.toLowerCase();
        if (!locRelsSeen.has(key) || r.relationship.length > (locRelsSeen.get(key)!.relationship.length)) {
          locRelsSeen.set(key, r);
        }
      }
      const mergedLocDesc = (updated.description?.length ?? 0) > (existing.description?.length ?? 0)
        ? updated.description : existing.description;
      mergedLocations[idx] = {
        ...existing, ...updated,
        name: canonicalName, aliases: placeAliases(canonicalName, allAliases),
        relationships: locRelsSeen.size > 0 ? [...locRelsSeen.values()] : undefined,
        description: mergedLocDesc,
        size: existing.size ?? updated.size,
        kind: existing.kind ?? updated.kind,
        moves: existing.moves || updated.moves || undefined,
      };
    } else {
      idx = mergedLocations.push({ ...updated }) - 1;
    }
    if (parentLocation) parents.push([mergedLocations[idx], parentLocation, parentQuote]);
  }
  // Parents wait until every place is listed. A later duplicate may have replaced an entry, so look it up again.
  for (const [{ name }, parent, quote] of parents) {
    const inner = findPlace(mergedLocations, name);
    const outer = findPlace(mergedLocations, parent);
    if (inner && outer) placeInside(inner, outer, mergedLocations, quote);
  }
  const linkedLocations = relinkPlaces(nameLate(renameRooms(relinkPlaces(mergedLocations))));
  // Models mix curly and straight apostrophes, and people gain longer names: use each member's current one.
  const byName = new Map(merged.map((c) => [placeKey(c.name), c.name]));
  const byAlias = new Map<string, string | null>();
  for (const c of merged) for (const a of new Set((c.aliases ?? []).map(placeKey))) byAlias.set(a, byAlias.has(a) ? null : c.name);
  const members = (names: string[] | undefined) => [...new Set((names ?? []).map((n) => cleanEntityName(n).name).map((n) => byName.get(placeKey(n)) ?? byAlias.get(placeKey(n)) ?? n))];
  const mergedArcs = [...(previous.arcs ?? [])];
  for (const arc of delta.updatedArcs ?? []) {
    if (!arc.name) continue;
    // The prompt lists arcs as "Name [active]", and the model sometimes copies all of it.
    const updated = { ...arc, name: arc.name.replace(/\s*\[(active|resolved|dormant|new|ongoing|updated)\]\s*$/i, '') };
    const idx = mergedArcs.findIndex((a) => a.name && placeKey(a.name) === placeKey(updated.name));
    // The model lists whoever is in the chapter, so add them to those already in the arc.
    if (idx >= 0) mergedArcs[idx] = { ...mergedArcs[idx], ...updated, characters: members([...(mergedArcs[idx].characters ?? []), ...(updated.characters ?? [])]) };
    else mergedArcs.push({ ...updated, characters: members(updated.characters) });
  }
  return {
    characters: linkCharacters(merged, linkedLocations),
    locations: linkedLocations.length > 0 ? linkedLocations : undefined,
    arcs: mergedArcs.length > 0 ? mergedArcs : undefined,
    summary: delta.summary ?? previous.summary,
  };
}

// ---------------------------------------------------------------------------
// JSON recovery
// ---------------------------------------------------------------------------

export function extractObjectsFromArray(raw: string, fieldName: string): AnalysisResult['characters'] {
  const key = `"${fieldName}"`;
  const keyPos = raw.indexOf(key);
  if (keyPos === -1) return [];
  const bracketStart = raw.indexOf('[', keyPos);
  if (bracketStart === -1) return [];

  const items: AnalysisResult['characters'] = [];
  let i = bracketStart + 1;
  while (i < raw.length) {
    while (i < raw.length && /[\s,]/.test(raw[i])) i++;
    if (i >= raw.length || raw[i] !== '{') break;

    let depth = 0, j = i, inString = false, escape = false;
    while (j < raw.length) {
      const ch = raw[j];
      if (escape) { escape = false; j++; continue; }
      if (ch === '\\' && inString) { escape = true; j++; continue; }
      if (ch === '"') { inString = !inString; j++; continue; }
      if (!inString) {
        if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) { j++; break; } }
      }
      j++;
    }
    if (depth !== 0) break;
    try { items.push(JSON.parse(raw.slice(i, j))); } catch { /* skip malformed */ }
    i = j;
  }
  return items;
}

export function recoverPartialJson(raw: string, previousResult?: AnalysisResult): AnalysisResult | null {
  try {
    const characters = sanitizeEntityNames(extractObjectsFromArray(raw, 'characters'));
    const updatedCharacters = sanitizeEntityNames(extractObjectsFromArray(raw, 'updatedCharacters'));
    const summaryMatch = raw.match(/"summary"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    const summary = summaryMatch
      ? summaryMatch[1].replace(/\\n/g, '\n').replace(/\\"/g, '"')
      : previousResult?.summary ?? '';
    if (characters.length > 0) return { characters, summary };
    if (updatedCharacters.length > 0 && previousResult) {
      return mergeDelta(previousResult, { updatedCharacters, summary });
    }
    return null;
  } catch {
    return null;
  }
}
