/**
 * Notices when a reply leaves people out. Models sometimes list one or two of a
 * chapter's characters and stop. The names are there in the text, so code can
 * count them and see who is missing.
 */

import type { Character, LocationInfo } from '@/types';
import { nameParts, TITLES } from './names';

/** Someone who speaks or acts this often matters to the chapter. */
const OFTEN = 3;
const MOST = 15;

const SPEECH = 'said|says|asked|cried|answered|replied|muttered|whispered|shouted|called|exclaimed|murmured|growled|snapped|grunted|sighed|continued|added|demanded';
const SAID_BY = new RegExp(`^(?:${SPEECH})$`);
/** Verbs people do and places don't. "Rivendell lay" and "the City was" say nothing. */
const ACTS = new RegExp(`^(?:${SPEECH}|nodded|shook|looked|turned|smiled|laughed|frowned|shrugged|glanced|stared|gazed|sat|stood|knelt|walked|ran|stepped|went|came|took|gave|held|pulled|pushed|lifted|raised|reached|grabbed|drew|put|felt|thought|knew|saw|heard|wondered|seemed|wanted|tried|began|found|told|spoke|leaned|rose|jumped|slept|woke|ate|drank)$`);
const TITLE = /^(?:Mr|Mrs|Ms|Dr|Miss|Sir|Ser|Lord|Lady|Captain|Master|Mistress|Uncle|Aunt|King|Queen|Prince|Princess|Sergeant|Corporal|Commander|Admiral|Detective)$/;

/** How often each capitalized word in the text says or does something. */
export function actors(text: string): Map<string, { word: string; acts: number }> {
  const result = new Map<string, { word: string; acts: number }>();
  const afterThe = new Map<string, number>();
  const lower = new Map<string, number>();
  const tokens = [...text.matchAll(/[\p{L}][\p{L}'’-]*|[^\p{L}\s]/gu)].map((m) => m[0]);
  const count = (word: string) => {
    const key = word.toLowerCase().replace(/’/g, "'");
    const use = result.get(key) ?? { word, acts: 0 };
    use.acts++;
    result.set(key, use);
  };
  const isName = (t: string | undefined) => !!t && /^\p{Lu}[\p{L}'’-]*\p{Ll}/u.test(t) && !/^I['’]/.test(t) && !/['’]s$/.test(t);
  tokens.forEach((t, i) => {
    if (/^\p{Ll}/u.test(t)) { lower.set(t, (lower.get(t) ?? 0) + 1); }
    if (!isName(t)) return;
    if (/^(the|a|an|these|those)$/i.test(tokens[i - 1] ?? '')) { const k = t.toLowerCase(); afterThe.set(k, (afterThe.get(k) ?? 0) + 1); return; }
    // "Tom Bombadil said" counts for the surname, and "said Tom Bombadil" for the first name.
    if (ACTS.test(tokens[i + 1] ?? '')) return count(t);
    let before = tokens[i - 1];
    let at = i - 1;
    if (before === '.' && TITLE.test(tokens[i - 2] ?? '')) { at = i - 3; before = tokens[at]; }
    else if (TITLE.test(before ?? '')) { at = i - 2; before = tokens[at]; }
    if (SAID_BY.test(before ?? '')) count(t);
  });
  // "Then said", "Nobody knew": ordinary words that only have a capital because they start a sentence.
  // "The Elves", "the Council": peoples and groups.
  for (const [key, use] of result) if ((lower.get(key) ?? 0) >= use.acts || (afterThe.get(key) ?? 0) >= use.acts) result.delete(key);
  return result;
}

const NOT_NAMES = new Set('he she it they we you who what that this there then nobody someone everyone somebody everybody anyone one neither both all none another others'.split(' '));

/**
 * People who speak or act in `text` but aren't among those `returned`: a known
 * person's full name, or the word the text uses for a new one.
 */
export function missingPeople(text: string, returned: Character[], known: Character[], places: LocationInfo[] = []): string[] {
  const partsOf = (c: Character) => [c.name, ...(c.aliases ?? [])].flatMap(nameParts);
  const accounted = new Set(returned.flatMap(partsOf));
  const isPlace = new Set(places.flatMap((p) => nameParts(p.name)));
  const people = new Map<string, number>();
  for (const [key, { word, acts }] of actors(text)) {
    if (!nameParts(word).length || accounted.has(key) || TITLES.has(key) || NOT_NAMES.has(key)) continue;
    const owners = known.filter((c) => partsOf(c).includes(key));
    // Several people share it, like a surname, so there's no telling who is meant.
    if (owners.length > 1 || (!owners.length && isPlace.has(key))) continue;
    const name = owners[0]?.name ?? word;
    people.set(name, (people.get(name) ?? 0) + acts);
  }
  return [...people].filter(([, acts]) => acts >= OFTEN).sort((a, b) => b[1] - a[1]).slice(0, MOST).map(([name]) => name);
}
