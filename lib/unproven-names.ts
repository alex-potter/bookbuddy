/** Catches identities the model knows from elsewhere, which are often a series' biggest secrets. */

import type { Character } from '@/types';
import { capitalizedWords, nameParts, TITLES } from './names';

/**
 * When a chapter names someone only in a new way, it can't be what says who they are.
 * "Elan Morin, also called Ba'alzamon" becomes just "Ba'alzamon" in a chapter that never
 * mentions Elan Morin. Later chapters can still join them by naming both.
 */
export function separateUnproven(updated: Character[], known: Character[], text: string): Character[] {
  const inText = capitalizedWords(text);
  const lower = text.toLowerCase().replace(/[’‘]/g, "'");
  const has = (name: string) => {
    const parts = nameParts(name);
    // "Betrayer of Hope" has to be there whole, or any "Hope" would do.
    const isPhrase = name.split(/\s+/).some((w) => /^\p{Ll}/u.test(w));
    return parts.length && !isPhrase ? parts.some((w) => inText.has(w)) : lower.includes(name.toLowerCase().replace(/[’‘]/g, "'"));
  };
  const same = (a: string, b: string) => a.toLowerCase().trim() === b.toLowerCase().trim();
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
    if (old.some(has)) return c;
    const added = (c.aliases ?? []).filter((a) => !old.some((o) => same(o, a)));
    // Someone this name already belongs to.
    const other = known.find((k) => k !== before && added.some((a) => same(k.name, a)) && has(k.name));
    if (other) return { ...c, name: other.name, aliases: other.aliases ?? [] };
    // A title or description, such as "the king" or "the Wisdom", points to someone without naming them.
    const names = added.filter((a) => {
      const parts = nameParts(a);
      return parts.length > 0 && !lower.includes(`the ${a.toLowerCase().replace(/[’‘]/g, "'")}`) && parts.every((w) => inText.has(w) && !shared.has(w)) && !a.split(/\s+/).some((w) => TITLES.has(w.toLowerCase()) || /^\p{Ll}/u.test(w));
    });
    if (!names.length) return c;
    const [name, ...aliases] = [...names].sort((a, b) => b.length - a.length);
    return { ...c, name, aliases };
  });
}
