/**
 * Plays recorded model replies back, so a change to the rules can be judged on the very same answers:
 * no requests, no luck. A change to a prompt still needs a real run.
 */
export type Kind = 'chapter' | 'missing' | 'arcs' | 'moments' | 'fates' | 'tidy';
export interface Reply { kind: Kind; body: string }

const textOf = (body: string): string => {
  const j = JSON.parse(body);
  return (j.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? '').join('') || j.choices?.[0]?.message?.content || '';
};
export const readReply = (body: string): Record<string, unknown> | null => {
  try { const t = textOf(body); return JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch { return null; }
};
/** What a request is for, from its text. */
export const kindOf = (request: string): Kind => (/mergeGroups/.test(request) ? 'tidy' : /END OF THE TEXT/.test(request) ? 'moments' : /END OF THE CHAPTER/.test(request) ? 'fates'
  : /ONLY RETURN WHAT IS MISSING/.test(request) ? 'missing' : /updatedCharacters|parentLocation/.test(request) ? 'chapter' : 'arcs');

let queue: Reply[] | null = null;
let recorded: Reply[] = [];
const counts = { played: 0, absent: 0 };
const real = globalThis.fetch;

// The app pauses between requests. Recorded answers needn't wait.
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = ((fn: () => void, ms?: number, ...rest: []) => realTimeout(fn, queue ? 0 : ms, ...rest)) as typeof setTimeout;

/** From now on, note each good reply; or answer from `replies` if given. Returns what was noted since the last call. */
export function nextChapter(replies?: Reply[]): Reply[] {
  const done = recorded;
  recorded = [];
  queue = replies ? [...replies] : null;
  return done;
}
export const replayed = () => counts;

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const kind = kindOf(String(init?.body ?? ''));
  if (queue) {
    const i = queue.findIndex((r) => r.kind === kind);
    if (i >= 0) { counts.played++; return new Response(queue.splice(i, 1)[0].body, { status: 200, headers: { 'Content-Type': 'application/json' } }); }
    // The new rules ask something the recording has no answer to.
    counts.absent++;
    const empty = kind === 'tidy' ? '{"mergeGroups":[],"splits":[]}' : '{}';
    return Response.json({ candidates: [{ content: { parts: [{ text: empty }] }, finishReason: 'STOP' }], choices: [{ message: { content: empty }, finish_reason: 'stop' }] });
  }
  const res = await real(input, init);
  if (res.ok && init?.body) recorded.push({ kind, body: await res.clone().text() });
  return res;
}) as typeof fetch;

/** The replies of a whole book, by chapter, from a file with one reply a line. A chapter starts at the reply with its summary. */
export function byChapter(lines: string[], summaries: string[]): Reply[][] {
  const chapters: Reply[][] = summaries.map(() => []);
  let at = -1;
  for (const line of lines) {
    const { status, body } = JSON.parse(line);
    if (status !== 200) continue;
    const r = readReply(body);
    const isChapter = !!r && ('updatedLocations' in r || 'locations' in r);
    let kind: Kind = r && 'mergeGroups' in r ? 'tidy' : isChapter ? 'missing' : r && 'moments' in r ? 'moments' : r && 'fates' in r ? 'fates' : 'arcs';
    if (isChapter) {
      const found = summaries.findIndex((s, i) => i > at && s.slice(0, 100) === String(r!.summary ?? '').slice(0, 100));
      if (found >= 0) { at = found; kind = 'chapter'; }
    }
    if (at >= 0) chapters[at].push({ kind, body });
  }
  return chapters;
}
