/** The text without its dialogue. A speech that runs over several paragraphs opens each one and closes only the last. */
export function narration(text: string): string {
  return text.split(/\n+/).map((p) => p
    .replace(/“[^”]*(?:”|$)/g, ' ')
    .replace(/"[^"]*(?:"|$)/g, ' ')
    // In British books ’ also ends a speech, unless a letter follows: "don’t".
    .replace(/(^|[\s(\[—–-])‘(?:[^’]|’(?=\p{L}))*(?:’|$)/gu, '$1 '),
  ).join('\n');
}
