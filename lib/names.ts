/** Words that go with many names, so sharing one says nothing about who is meant. */
export const TITLES = new Set((
  'the and of mr mrs ms miss dr doctor sir ser madam lord lady master mistress maester captain colonel major general sergeant corporal lieutenant commander admiral '
  + 'professor squire farmer king queen prince princess duke duchess count countess baron emperor empress high grand uncle aunt father mother brother sister cousin '
  + 'son daughter wife husband old young little big great black white red grey gray green blue brown'
).split(' '));

const plain = (word: string) => word.toLowerCase().replace(/[’‘]/g, "'").replace(/'s$/, '');

const SHORT_WORDS = new Set('ah al am an as at be by da de di do du eh el go ha he hi hm if in is it jr la le lo me mr ms my no of oh ok on or so sr st to um up us va we ye'.split(' '));
/** Two letters are enough for a name, such as Michio Pa, Bo or Io, but not "UN", or "He" at the start of a sentence. */
const isShortName = (word: string) => /^\p{Lu}\p{Ll}(?:['’]s)?$/u.test(word) && !SHORT_WORDS.has(plain(word));

/** The same few thousand names come up in every chapter of a long series, so what was worked out for one is kept. */
export function remembered<T>(work: (name: string) => T): (name: string) => T {
  const known = new Map<string, T>();
  return (name) => {
    if (known.has(name)) return known.get(name)!;
    if (known.size > 20_000) known.clear();
    const made = work(name);
    known.set(name, made);
    return made;
  };
}

/** The parts of a name that point to a person or place: "Rand al'Thor" gives "rand" and "al'thor". */
export const nameParts: (name: string) => readonly string[] = remembered((name) => {
  return (name.match(/[\p{L}\p{N}][\p{L}\p{N}'’‘-]*/gu) ?? [])
    .filter((w) => /\p{Lu}/u.test(w) && (plain(w).length >= 3 || isShortName(w)))
    .map(plain)
    .filter((w) => !TITLES.has(w));
});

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

const COUNTING = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
const ORDINALS = 'zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth'.split(' ');
const digits = (w: string) => { const n = Math.max(COUNTING.indexOf(w), ORDINALS.indexOf(w)); return n >= 0 ? String(n) : w.replace(/^(\d+)(st|nd|rd|th)$/, '$1'); };
const withDigits = (name: string) => (name.toLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? []).map(digits);

/** A level of a dungeon, a tower or a ship goes by its number, with or without a capital: "the third floor". */
export const isLevel = (name: string) => /\b(floor|level|layer|tier|circle|ring|deck|sector|zone|stage)\b/i.test(name)
  && name.trim().split(/\s+/).length <= 4 && !/\s(on|of|to|in|at|near|from)\s/i.test(name) && numberedKey(name) !== undefined;

/** The number of a level, or 0. */
export const levelNumber = (name: string) => Number(withDigits(name).find((w) => /^\d+$/.test(w)) ?? 0);

/** Whether a text speaks of a level: "the first floor" for "Dungeon Floor 1". */
export function namesLevel(text: string, level: string): boolean {
  const name = withDigits(level), n = name.findIndex((w) => /^\d+$/.test(w)), kinds = [name[n - 1], name[n + 1]].filter(Boolean), words = withDigits(text);
  return words.some((w, i) => w === name[n] && kinds.some((k) => words[i - 1] === k || words[i + 1] === k));
}

/** Whether each has a number and it isn't the same one: "Floor 3" and "Floor 13", "Bob-1" and "Bob-2", "third deck" and "fourth deck". */
export function haveOtherNumbers(a: string, b: string): boolean {
  const [x, y] = [a, b].map((n) => withDigits(n).filter((w) => /^\d+$/.test(w)));
  // "Floor 4 station 60" may be just "station 60", but isn't "floor 4 station 75".
  return x.length > 0 && y.length > 0 && !x.every((n) => y.includes(n)) && !y.every((n) => x.includes(n));
}

/** "third floor", "Third Floor" and "Floor 3" come out the same. Names without a number stay as they are. */
export const numberedKey = remembered((name: string): string | undefined => {
  const words = withDigits(name).filter((w) => w !== 'the' && w !== 'number');
  return words.some((w) => /^\d+$/.test(w)) ? words.sort().join(' ') : undefined;
});

/**
 * A name with the capitals its text gives it. Models write "fal dara keep" for Fal Dara keep, which then looks
 * like a place without a name, and "Main hallway" for a main hallway, which then looks like the only one.
 */
export function capitalsFrom(text: string): (name: string) => string {
  const lower = new Map<string, number>(), proper = new Map<string, { as: string; n: number }>();
  const plainText = text.replace(/’/g, "'");
  for (const m of plainText.matchAll(/[\p{L}][\p{L}'-]*/gu)) {
    const w = m[0].replace(/'s$/, ''), k = w.toLowerCase();
    if (/^\p{Ll}/u.test(w)) lower.set(k, (lower.get(k) ?? 0) + 1);
    // The first word of a sentence always has one, and a sign or a shout has nothing else.
    else if (!/^\p{Lu}{4,}$/u.test(w) && /[\p{L}\p{N},]'?\s$/u.test(plainText.slice(Math.max(0, m.index - 3), m.index))) proper.set(k, { as: w, n: (proper.get(k)?.n ?? 0) + 1 });
  }
  const isWord = (k: string) => (lower.get(k) ?? 0) > (proper.get(k)?.n ?? 0);
  const count = (phrase: string) => plainText.split(phrase).length - 1;
  return (name) => {
    const whole = name.replace(/^the /i, '').replace(/’/g, "'");
    // "the Great Hall" is a name although "great" and "hall" are words, and "safe room" isn't, although a sign says "Safe Room".
    if (/\s/.test(whole) && /^\p{Lu}/u.test(whole)) {
      const [asName, asWords] = [count(whole), count(whole.toLowerCase())];
      if (asName > asWords) return name;
    }
    // After a real name it is part of one: "Ceres Station". Otherwise all its words go together: "tutorial guild hall".
    let named = false, lowered = false;
    return name.replace(/[\p{L}][\p{L}'’-]*/gu, (word) => {
      const [, w, end] = /^(.*?)(['’]s)?$/u.exec(word)!, k = w.toLowerCase().replace(/’/g, "'");
      if (w.length < 3 || k === 'the') return word;
      const isName = proper.has(k) && !lower.has(k);
      if (/^\p{Ll}/u.test(w)) { named ||= isName; return isName ? proper.get(k)!.as + (end ?? '') : word; }
      if (!named && (isWord(k) || (lowered && lower.has(k))) && /^\p{Lu}[\p{Ll}'’-]+$/u.test(w)) { lowered = true; return w.toLowerCase() + (end ?? ''); }
      named = true;
      return word;
    });
  };
}

const RANKS = /^(dr|mr|mrs|ms|miss|doctor|professor|captain|colonel|major|sergeant|admiral|inspector|sister|father|mother|uncle|aunt|old|sir|ser|lord|lady|king|queen|prince|princess|duke|baron|count)\.?\s/i;

/** What to call someone where there is little room: "Holden" would do too, but "Jim" is shorter. "Princess Donut the Queen Anne Chonk", also called "Donut", is "Donut". */
export function calledFor({ name, aliases }: { name: string; aliases?: string[] }): string {
  const words = name.replace(/^the /i, '').split(/\s+/);
  if (!RANKS.test(`${words.join(' ')} `) || words.length < 2) return words[0];
  return (words.length > 2 ? aliases?.find((a) => /^\p{Lu}\S+$/u.test(a) && words.includes(a) && !RANKS.test(`${a} `)) : undefined) ?? words.slice(0, 2).join(' ');
}
