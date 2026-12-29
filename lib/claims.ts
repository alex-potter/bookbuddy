/**
 * Evidence-checked status, location and aliases.
 *
 * Runs after the normal chapter analysis. Instead of trusting the state the
 * model wrote, it asks one focused question per character and requires a quote.
 * Code then checks that the quote exists and fits the answer, and works out the
 * new state from the previous chapter's.
 * Anything without support stays as it was, or becomes unknown.
 *
 * Pure TypeScript: callers supply the model call, so server and browser share it.
 */

import type { AnalysisResult, Character } from '@/types';
import { applyCharacterReconciliation, updateArcReferences } from './reconcile';

export type AskFn = <T>(system: string, prompt: string, label: string, schema: Record<string, unknown>) => Promise<T | null>;

/** What the text shows about one character at the end of a chapter. Empty fields were not supported. */
export interface Claim {
  subject: string;
  place: string;
  placeQuote: string;
  status: 'dead' | 'alive' | 'unclear';
  statusQuote: string;
}

/** Longest chapter sent whole. Longer ones are cut to the parts that mention the character. */
const MAX_TEXT_CHARS = 30_000;
/** Tokens kept free for the question and the reply. */
const RESERVED_TOKENS = 4000;
const ENDING_CHARS = 1200;
const MAX_ALIAS_CHECKS = 12;
const UNKNOWN = 'Unknown';
const isUnknown = (place?: string) => !place?.trim() || /^(unknown|unclear|none|n\/a|not (stated|known|given))/i.test(place.trim());

// ─── Text helpers ────────────────────────────────────────────────────────────

/** Lowercase words only, so quotes match despite punctuation and quote-mark differences. */
function words(text: string): string {
  return text.toLowerCase().replace(/[’‘']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const bareName = (name: string) => words(name).replace(/^(the|a|an) /, '');

function mentions(text: string, name: string): boolean {
  const needle = bareName(name);
  return needle.length > 1 && ` ${words(text)} `.includes(` ${needle} `);
}

/** Index of the paragraph containing the quote, or -1. A quote may skip text with "...". */
export function findQuote(paragraphs: string[], quote: string): number {
  const parts = quote.split(/\.\.\.|…/).map(words).filter((p) => p.split(' ').length >= 2);
  if (parts.length === 0) return -1;
  return paragraphs.findIndex((p) => {
    const text = ` ${words(p)} `;
    return parts.every((part) => text.includes(` ${part} `));
  });
}

// ─── Cast lookup ─────────────────────────────────────────────────────────────

const namesOf = (c: Character) => [c.name, ...(c.aliases ?? [])];

/** Find a character by name, then by an alias that belongs to only one of them. */
function findCharacter(cast: Character[], name: string): Character | undefined {
  const target = bareName(name);
  const byName = cast.find((c) => bareName(c.name) === target);
  if (byName) return byName;
  const byAlias = cast.filter((c) => namesOf(c).some((n) => bareName(n) === target));
  return byAlias.length === 1 ? byAlias[0] : undefined;
}

/** "Livesey" for "Dr. Livesey": a shortening that needs no evidence. */
function isShortForm(alias: string, name: string): boolean {
  const full = new Set(bareName(name).split(' '));
  return bareName(alias).split(' ').every((w) => full.has(w));
}

const TITLES = new Set(['the', 'and', 'old', 'sir', 'mrs', 'miss', 'lord', 'lady', 'uncle', 'aunt', 'doctor', 'captain', 'king', 'queen', 'prince', 'princess', 'master', 'witch']);

/** Names to look for in the text, including parts: "Jim" for "Jim Hawkins". */
function searchNames(c: Character): string[] {
  const parts = c.name.split(/\s+/).filter((w) => /^\p{Lu}/u.test(w) && words(w).length >= 3 && !TITLES.has(words(w)));
  return [...namesOf(c), ...parts];
}

/** True when the quote names someone else and not this character. */
function isAboutSomeoneElse(quote: string, character: Character, cast: Character[]): boolean {
  return !searchNames(character).some((n) => mentions(quote, n))
    && cast.some((c) => c !== character && namesOf(c).some((n) => mentions(quote, n)));
}

// ─── Questions ───────────────────────────────────────────────────────────────

const SYSTEM = `You check facts in a novel for a reading companion. Use ONLY the text you are given. If you recognise the book, ignore everything you remember about it. Reply with valid JSON and nothing else.`;

/**
 * The whole chapter if it fits, else paragraphs mentioning any of the names, with
 * neighbours. Empty if none are mentioned.
 * `latest` prefers later mentions and always includes the chapter's ending, which
 * matters for a first-person narrator, who is rarely named.
 */
function excerpt(paragraphs: string[], names: string[], maxChars: number, latest = false): string {
  const hits = paragraphs.flatMap((p, i) => names.some((n) => mentions(p, n)) ? [i] : []);
  if (hits.length === 0) return '';
  // The same text for every question lets local models reuse their work on it.
  if (paragraphs.reduce((n, p) => n + p.length + 2, 0) <= maxChars) return paragraphs.join('\n\n');
  const keep = new Set<number>();
  let size = 0;
  const add = (i: number, limit: number) => {
    if (keep.has(i) || i < 0 || i >= paragraphs.length) return;
    if (size + paragraphs[i].length > limit && keep.size > 0) return;
    keep.add(i);
    size += paragraphs[i].length;
  };
  if (latest) {
    add(hits[0], maxChars); // introductions often say where someone lives
    for (let i = paragraphs.length - 1; i >= 0 && size < ENDING_CHARS; i--) add(i, maxChars);
    hits.reverse();
  }
  for (const hit of hits) for (const i of [hit, hit - 1, hit + 1]) add(i, maxChars);
  return [...keep].sort((a, b) => a - b).map((i) => paragraphs[i]).join('\n\n');
}

/** Ask an open question ("who is this?") rather than "is this X?", which models tend to agree with. */
async function whoIs(alias: string, paragraphs: string[], cast: Character[], maxChars: number, ask: AskFn): Promise<Character | undefined> {
  const text = excerpt(paragraphs, [alias], maxChars);
  if (!text) return undefined;
  const options = cast.map((c) => c.name);
  const answer = await ask<{ person?: string }>(
    SYSTEM,
    `TEXT:
${text}

In this text, which one person is called "${alias}"? Notice who is speaking and who is being spoken to.

PEOPLE:
${options.map((o) => `- ${o}`).join('\n')}

Give a short reason, then the person. Answer "unclear" if it is someone else, a group, or a general description that could fit several people.`,
    'claims-alias',
    {
      type: 'object',
      properties: { reason: { type: 'string' }, person: { type: 'string', enum: [...options, 'unclear'] } },
      required: ['reason', 'person'],
    },
  );
  return cast.find((c) => c.name === answer?.person);
}

const STATE_SCHEMA = {
  type: 'object',
  properties: {
    whereabouts: { type: 'string' },
    placeQuote: { type: 'string' },
    place: { type: 'string' },
    statusQuote: { type: 'string' },
    status: { type: 'string', enum: ['alive', 'dead', 'unclear'] },
  },
  required: ['whereabouts', 'placeQuote', 'place', 'statusQuote', 'status'],
};

/** Ask where one character is, and whether they are alive, when the chapter ends. */
async function askState(
  character: Character, previous: Character | undefined, cast: Character[], places: string[], paragraphs: string[], maxChars: number, ask: AskFn,
): Promise<Claim | null> {
  const text = excerpt(paragraphs, searchNames(character), maxChars, true);
  if (!text) return null;
  const others = character.aliases?.length ? ` (also called ${character.aliases.join(', ')})` : '';
  const answer = await ask<Partial<Claim>>(
    SYSTEM,
    `TEXT:
${text}

PLACES SO FAR: ${places.join('; ') || 'none'}
BEFORE THIS CHAPTER: ${previous ? `${character.name} was ${previous.status}, at: ${previous.currentLocation || UNKNOWN}` : `${character.name} had not appeared`}

Where is ${character.name}${others} when this chapter ends, and are they alive? In first-person text, "I" is the narrator.

- "whereabouts": one short sentence following their movements to the end. If they aren't in the final scene, say where the text last puts them or says they live.
- "placeQuote": 4 to 20 words copied exactly from one paragraph that show it.
- "place": the named place they are in, such as a town, country, inn, ship or estate. Not a room, a piece of furniture or a direction: if they are in an unnamed building or on a road, give the region around it. Copy the name from PLACES SO FAR if it is there. Answer "Unknown" if the text doesn't say, or if they went away and it doesn't say where to.
- "statusQuote": 4 to 20 words copied exactly that show whether they are alive or dead.
- "status": "dead" only if they have died by the end of this chapter. Illness, danger, a threat, or the narrator hinting at a later death is not dead. Answer "unclear" if the text doesn't show it.`,
    'claims-state', STATE_SCHEMA,
  );
  if (!answer) return null;
  const quoted = (quote?: string) => findQuote(paragraphs, quote ?? '') >= 0;
  // A place needs a second sign: the main analysis or last chapter agrees, or the quoted paragraph names it.
  const paragraph = paragraphs[findQuote(paragraphs, answer.placeQuote ?? '')];
  const placed = !isUnknown(answer.place) && paragraph !== undefined
    && [paragraph, character.currentLocation, previous?.currentLocation].some((t) => mentions(t ?? '', answer.place!));
  const status = (answer.status === 'dead' || answer.status === 'alive') && quoted(answer.statusQuote)
    && !(answer.status === 'dead' && isAboutSomeoneElse(answer.statusQuote!, character, cast)) ? answer.status : 'unclear';
  return {
    subject: character.name,
    place: placed ? answer.place!.trim() : '',
    placeQuote: placed ? answer.placeQuote! : '',
    status,
    statusQuote: status === 'unclear' ? '' : answer.statusQuote!,
  };
}

/** Second look when the main analysis says someone died but the first question didn't settle it. */
async function confirmDeath(character: Character, cast: Character[], paragraphs: string[], maxChars: number, ask: AskFn): Promise<string | null> {
  const text = excerpt(paragraphs, searchNames(character), maxChars, true);
  if (!text) return null;
  const answer = await ask<{ quote?: string; status?: string }>(
    SYSTEM,
    `TEXT:
${text}

By the end of this text, has ${character.name} died? Copy 4 to 20 words that show it, then answer "dead", "alive" or "unclear". Illness, danger, a threat, or the narrator hinting at a later death is not dead.`,
    'claims-death',
    {
      type: 'object',
      properties: { quote: { type: 'string' }, status: { type: 'string', enum: ['dead', 'alive', 'unclear'] } },
      required: ['quote', 'status'],
    },
  );
  const quote = answer?.quote ?? '';
  return answer?.status === 'dead' && findQuote(paragraphs, quote) >= 0 && !isAboutSomeoneElse(quote, character, cast) ? quote : null;
}

// ─── State ───────────────────────────────────────────────────────────────────

/** A character's state after the chapter: supported answers, else the previous state. */
export function applyClaim(
  previous: Pick<Character, 'status' | 'currentLocation'> | undefined,
  analyzed: Pick<Character, 'status'>,
  claim: Claim | null,
): Pick<Character, 'status' | 'currentLocation'> {
  // A death with no evidence is a guess; other statuses are harmless defaults.
  const fallback = previous?.status ?? (analyzed.status === 'dead' ? 'uncertain' : analyzed.status);
  return {
    status: claim && claim.status !== 'unclear' ? claim.status : fallback,
    currentLocation: claim?.place || previous?.currentLocation || UNKNOWN,
  };
}

/** Use the tracked spelling when the place is already on the location list. */
function canonicalPlace(place: string, result: AnalysisResult): string {
  const target = bareName(place);
  return result.locations?.find((l) => [l.name, ...(l.aliases ?? [])].some((n) => bareName(n) === target))?.name ?? place;
}

/**
 * Replace the status, location and aliases in `result` with evidence-checked ones.
 * `previous` is the (already checked) result for the chapter before.
 */
export async function verifyFacts(
  result: AnalysisResult,
  previous: AnalysisResult | null,
  chapterText: string,
  ask: AskFn,
  contextWindow = 16_384,
): Promise<{ result: AnalysisResult; claims: Claim[] }> {
  const maxChars = Math.min(MAX_TEXT_CHARS, Math.max(3000, (contextWindow - RESERVED_TOKENS) * 3));
  const paragraphs = chapterText.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const before = new Map<Character, Character | undefined>();
  const trusted = previous?.characters ?? [];

  // Keep aliases that were already checked or are plain short forms; question the rest.
  const doubtful = new Map<string, string>();
  let cast: Character[] = result.characters.map((c) => {
    const old = trusted.find((p) => bareName(p.name) === bareName(c.name)) ?? findCharacter(trusted, c.name);
    const known = new Set((old ? namesOf(old) : []).map(bareName));
    const aliases = (c.aliases ?? []).filter((a) => {
      if (bareName(a) === bareName(c.name)) return false;
      if (known.has(bareName(a)) || isShortForm(a, c.name)) return true;
      doubtful.set(bareName(a), a);
      return false;
    });
    const copy = { ...c, aliases };
    before.set(copy, old);
    return copy;
  });

  let arcs = result.arcs;
  for (const alias of [...doubtful.values()].slice(0, MAX_ALIAS_CHECKS)) {
    const owner = await whoIs(alias, paragraphs, cast, maxChars, ask);
    if (!owner) continue;
    const separate = cast.find((c) => c !== owner && bareName(c.name) === bareName(alias));
    if (!separate) {
      if (!namesOf(owner).some((n) => bareName(n) === bareName(alias))) owner.aliases = [...owner.aliases, alias];
      continue;
    }
    // Listed twice under two names: fold the second entry into the first.
    const merged = applyCharacterReconciliation(cast, {
      splits: [],
      mergeGroups: [{
        primary: cast.indexOf(owner), absorb: [cast.indexOf(separate)],
        combinedAliases: namesOf(separate), reason: `the text calls ${owner.name} "${alias}"`,
      }],
    });
    const old = before.get(owner) ?? before.get(separate);
    const others = new Map(cast.map((c) => [c.name, before.get(c)]));
    cast = merged.characters;
    for (const c of cast) before.set(c, c.name === owner.name ? old : others.get(c.name));
    arcs = updateArcReferences(arcs, merged.nameMap);
  }

  const places = (result.locations ?? []).map((l) => l.name);
  const claims: Claim[] = [];
  const characters: Character[] = [];
  for (const c of cast) {
    const claim = await askState(c, before.get(c), cast, places, paragraphs, maxChars, ask);
    if (claim?.status === 'unclear' && c.status === 'dead' && before.get(c)?.status !== 'dead') {
      const quote = await confirmDeath(c, cast, paragraphs, maxChars, ask);
      if (quote) Object.assign(claim, { status: 'dead', statusQuote: quote });
    }
    if (claim) claims.push(claim);
    const state = applyClaim(before.get(c), c, claim);
    characters.push({ ...c, ...state, currentLocation: canonicalPlace(state.currentLocation, result) });
  }
  return { result: { ...result, characters, arcs }, claims };
}
