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

/** Every capitalized word in a text, for looking up name parts. Hyphenated names also count whole. */
export function capitalizedWords(text: string): Set<string> {
  const found = new Set<string>();
  for (const [w] of text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’‘-]*/gu)) {
    if (!/\p{Lu}/u.test(w)) continue;
    found.add(plain(w));
    if (w.includes('-')) for (const part of w.split('-')) if (part) found.add(plain(part));
  }
  return found;
}

/** For searching: "eowyn" finds "Éowyn", and "althor" finds "al'Thor". */
export const plainLetters = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f'’‘]/g, '').toLowerCase().trim();
