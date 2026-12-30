/** Words that go with many names, so sharing one says nothing about who is meant. */
export const TITLES = new Set((
  'the and of mr mrs ms miss dr doctor sir ser madam lord lady master mistress maester captain colonel major general sergeant corporal lieutenant commander admiral '
  + 'professor squire farmer king queen prince princess duke duchess count countess baron emperor empress high grand uncle aunt father mother brother sister cousin '
  + 'son daughter wife husband old young little big great black white red grey gray green blue brown'
).split(' '));

const plain = (word: string) => word.toLowerCase().replace(/[’‘]/g, "'").replace(/'s$/, '');

/** The parts of a name that point to a person or place: "Rand al'Thor" gives "rand" and "al'thor". */
export function nameParts(name: string): string[] {
  return (name.match(/[\p{L}\p{N}][\p{L}\p{N}'’‘-]*/gu) ?? [])
    .filter((w) => /\p{Lu}/u.test(w))
    .map(plain)
    .filter((w) => w.length >= 3 && !TITLES.has(w));
}

/** Two names with a part in common, such as "Tyrion" and "Tyrion Lannister". */
export const shareParts = (a: string, b: string) => { const parts = nameParts(b); return nameParts(a).some((w) => parts.includes(w)); };

/**
 * The other names worth showing. "Bridge" tells the app what "Canterbury bridge" can be called, but tells
 * a reader nothing, and neither does "Holden" for Jim Holden.
 */
export function otherNames(name: string, aliases: string[] | undefined): string[] {
  const words = (n: string) => plainLetters(n).split(/[^\p{L}\p{N}]+/u).filter((w) => w && w !== 'the');
  const shown = [words(name)];
  return (aliases ?? []).filter((a) => {
    const w = words(a);
    if (!w.length || shown.some((s, i) => (i ? s.join(' ') === w.join(' ') : w.every((x) => s.includes(x))))) return false;
    shown.push(w);
    return true;
  });
}

const MALE = new Set('mr mister sir lord master uncle king prince duke count baron emperor father brother son husband'.split(' '));
const FEMALE = new Set('mrs ms miss madam lady mistress aunt queen princess duchess countess baroness empress mother sister daughter wife'.split(' '));

/** "Mr. Dursley" and "Mrs. Dursley", or "Leto" and "Leto II": titles that no one person has. */
export function haveOpposingTitles(a: string, b: string): boolean {
  const kind = (name: string) => {
    const words = name.toLowerCase().split(/[\s,.]+/);
    const [male, female] = [MALE, FEMALE].map((set) => words.some((w) => set.has(w)));
    return male === female ? '' : male ? 'male' : 'female';
  };
  // "Leto" and "Leto II", or a father and "Junior".
  const nth = (name: string) => /\s(ii|iii|iv|jr|junior|the younger)\.?$/i.exec(name.trim())?.[1].toLowerCase();
  if (nth(a) !== nth(b)) return true;
  const [ka, kb] = [kind(a), kind(b)];
  return !!ka && !!kb && ka !== kb;
}

/** A name without its titles: "Dr. Livesey" gives "livesey". */
export const withoutTitles = (name: string) => name.toLowerCase().split(/[\s,.]+/).filter((w) => w && !TITLES.has(w)).join(' ');

/** Every capitalized word in a text, for looking up name parts. Hyphenated names also count whole. */
export function capitalizedWords(text: string): Set<string> {
  return new Set(countCapitalized(text).keys());
}

/** How often each of them comes up. */
export function countCapitalized(text: string): Map<string, number> {
  const found = new Map<string, number>();
  const add = (w: string) => found.set(w, (found.get(w) ?? 0) + 1);
  for (const [w] of text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’‘-]*/gu)) {
    if (!/\p{Lu}/u.test(w)) continue;
    add(plain(w));
    if (w.includes('-')) for (const part of w.split('-')) if (part) add(plain(part));
  }
  return found;
}

/** For searching: "eowyn" finds "Éowyn", and "althor" finds "al'Thor". */
export const plainLetters = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f'’‘]/g, '').toLowerCase().trim();
