/** Catches identities the model knows from elsewhere, which are often a series' biggest secrets. */

import type { Character } from '@/types';
import { capitalizedWords, countCapitalized, nameParts, shareParts, TITLES } from './names';

const plain = (name: string) => name.toLowerCase().replace(/[’‘]/g, "'");
const same = (a: string, b: string) => a.toLowerCase().trim() === b.toLowerCase().trim();

const RANKS = new Set('captain colonel major general sergeant corporal lieutenant commander admiral doctor dr professor mr mrs ms miss'.split(' '));

/**
 * When a chapter names someone only in a new way, it can't be what says who they are.
 * "Elan Morin, also called Ba'alzamon" becomes just "Ba'alzamon" in a chapter that never
 * mentions Elan Morin. Later chapters can still join them by naming both.
 */
export function separateUnproven(updated: Character[], known: Character[], text: string): Character[] {
  const inText = capitalizedWords(text);
  const lower = text.toLowerCase().replace(/[’‘]/g, "'");
  const has = (name: string, words = inText) => {
    const parts = nameParts(name);
    // "Betrayer of Hope" has to be there whole, or any "Hope" would do.
    const isPhrase = name.split(/\s+/).some((w) => /^\p{Ll}/u.test(w));
    return parts.length && !isPhrase ? parts.some((w) => words.has(w)) : lower.includes(name.toLowerCase().replace(/[’‘]/g, "'"));
  };
  // Names shared with family: "Lord Stark" can be told from the story.
  const shared = new Set(known.flatMap((k) => [k.name, ...(k.aliases ?? [])]).flatMap(nameParts));
  // A nickname that is someone else's, in a chapter that never uses it, is a mix-up: "Robert Arryn, also called Prince Tommen".
  const isOthers = (c: Character, alias: string) => {
    const owner = known.find((k) => [k.name, ...(k.aliases ?? [])].some((n) => same(n, alias)));
    const own = nameParts(c.name);
    return !!owner && !same(owner.name, c.name) && !has(alias) && ![owner.name, ...(owner.aliases ?? [])].flatMap(nameParts).some((w) => own.includes(w));
  };
  return updated.map((given) => {
    const kept = given.aliases?.filter((a) => !isOthers(given, a));
    const c = kept && kept.length < given.aliases!.length ? { ...given, aliases: kept } : given;
    const before = known.find((k) => same(k.name, c.name));
    if (!before) return c;
    const old = [before.name, ...(before.aliases ?? [])];
    // The "Carlos" of "Carlos Walker" doesn't name Carlos Baca.
    const own = nameParts(before.name), sharing = known.filter((k) => k !== before && /\s/.test(k.name.trim()) && nameParts(k.name).some((w) => own.includes(w)) && lower.includes(plain(k.name)));
    const words = sharing.length ? capitalizedWords(sharing.reduce((t, k) => t.split(k.name).join(' '), text)) : inText;
    if (old.some((n) => has(n, words))) return c;
    const added = (c.aliases ?? []).filter((a) => !old.some((o) => same(o, a)));
    // Someone this name already belongs to.
    const other = known.find((k) => k !== before && added.some((a) => same(k.name, a)) && has(k.name));
    if (other) return { ...c, name: other.name, aliases: other.aliases ?? [] };
    // A title or description, such as "the king" or "the Wisdom", points to someone without naming them. "Captain Chou" does name him.
    const names = added.filter((a) => {
      const parts = nameParts(a);
      return parts.length > 0 && !lower.includes(`the ${a.toLowerCase().replace(/[’‘]/g, "'")}`) && parts.every((w) => inText.has(w) && !shared.has(w)) && !a.split(/\s+/).some((w) => (TITLES.has(w.toLowerCase()) && !RANKS.has(w.toLowerCase())) || /^\p{Ll}/u.test(w));
    });
    if (!names.length) return c;
    const [name, ...aliases] = [...names].sort((a, b) => b.length - a.length);
    return { ...c, name, aliases };
  });
}

/**
 * Two people listed in one reply are two people, so neither is a nickname of the other:
 * the model calls Fred "also George", and George "also Fred".
 */
export function separateListed(people: Character[]): Character[] {
  return people.map((c) => {
    const aliases = c.aliases?.filter((a) => same(a, c.name) || !people.some((o) => same(o.name, a) && !same(o.name, c.name) && !shareParts(o.name, c.name)));
    return aliases && aliases.length < c.aliases!.length ? { ...c, aliases } : c;
  });
}

/** How often a chapter has to use a name without a capital for it to be more than a remark. */
const REPEATED = 3;

/**
 * "The stranger" can be what a chapter calls someone, but "rich guy" and "little brother" are remarks made once.
 * A name that the reader already knows someone by stays, since it is what joins the two.
 */
export function dropRemarks(people: Character[], known: Character[], text: string): Character[] {
  const plain = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/^(the|an?|my|our|his|her|their) /, '').trim();
  const words = ` ${plain(text).split(/[^\p{L}\p{N}'-]+/u).join(' ')} `;
  const names = new Set(known.flatMap((k) => [k.name, ...(k.aliases ?? [])]).map(plain));
  const isRemark = (alias: string) => {
    const own = alias.trim().replace(/^(the|an?|my|our|his|her|their) /i, '');
    // Scripts without capitals have no lowercase letters either.
    if (!/\p{Ll}/u.test(own) || /\p{Lu}/u.test(own) || names.has(plain(alias))) return false;
    return words.split(` ${plain(alias).split(/[^\p{L}\p{N}'-]+/u).join(' ')} `).length <= REPEATED;
  };
  return people.map((c) => {
    const aliases = c.aliases?.filter((a) => !isRemark(a));
    return aliases && aliases.length < c.aliases!.length ? { ...c, aliases } : c;
  });
}

/** How many times more often a new name must come up to replace the one given. */
const CLEARLY = 5;

/**
 * Call people what the chapter calls them. A quotation above the first chapter of Dune
 * mentions "Muad'Dib", and the model then uses that for Paul. A full name is kept,
 * however rarely it is used, and so is one that another is short for ("Dany"). The name
 * the reader already knows wins a close call, so nobody changes names back and forth.
 */
export function useCommonNames(people: Character[], known: Character[], text: string): Character[] {
  const count = countCapitalized(text);
  const uses = (name: string) => Math.max(0, ...nameParts(name).map((w) => count.get(w) ?? 0));
  const namesOf = (c: Character) => [c.name, ...(c.aliases ?? [])];
  return people.map((c) => {
    const before = known.find((k) => namesOf(k).some((n) => same(n, c.name)));
    const parts = nameParts(c.name);
    if (parts.length !== 1) return c;
    // "Weasley" is said more often than "Fred", but it isn't his alone.
    const others = new Set([...known.filter((k) => k !== before), ...people.filter((p) => p !== c)].flatMap(namesOf).flatMap(nameParts));
    const [best] = [...(before ? namesOf(before) : []), ...(c.aliases ?? [])]
      .filter((n) => !shareParts(n, c.name) && n[0].toLowerCase() !== c.name[0]?.toLowerCase() && nameParts(n).length > 0 && !nameParts(n).some((w) => others.has(w)) && !n.split(/\s+/).some((w) => TITLES.has(w.toLowerCase().replace('.', '')) || /^\p{Ll}/u.test(w)))
      .sort((a, b) => uses(b) - uses(a));
    if (!best) return c;
    const isKnown = !!before && same(best, before.name);
    if (isKnown ? uses(best) < uses(c.name) : uses(best) < CLEARLY * Math.max(uses(c.name), 1)) return c;
    return { ...c, name: best, aliases: [...new Set([c.name, ...(c.aliases ?? [])])].filter((a) => !same(a, best)) };
  });
}
