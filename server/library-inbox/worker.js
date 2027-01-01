/**
 * Takes finished books from readers, who need no account, and keeps them until the "Library inbox" workflow
 * collects them and opens a pull request. Runs on Cloudflare's free plan. It can't change the library, holds no
 * GitHub key, and never stores who sent something.
 *
 *   POST   /            a gzipped .castatlas file, from the app
 *   GET    /inbox       the waiting IDs       (the rest needs INBOX_KEY)
 *   GET    /inbox/<id>  one file
 *   DELETE /inbox/<id>  done with it
 */

/** The largest series so far takes 2 MB. */
export const MAX_BYTES = 10 * 1024 * 1024;
/** Enough for any busy day, and far from the 1 GB that are free. */
export const MAX_WAITING = 50;
const KEEP_SECONDS = 60 * 24 * 60 * 60;

/** The website, and the Android app. Other programs can pretend to be them: this only keeps other websites out. */
const FROM = ['https://alex-potter.github.io', 'https://localhost'];

async function sameKey(given, key) {
  const digest = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(given), digest(`Bearer ${key}`)]);
  return a.reduce((diff, x, i) => diff | (x ^ b[i]), 0) === 0;
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const origin = request.headers.get('Origin') ?? '';
    const headers = FROM.includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' }
      : {};
    const reply = (status, body) => Response.json(body, { status, headers });

    if (pathname === '/') {
      if (!FROM.includes(origin)) return reply(403, { error: 'origin' });
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      if (request.method !== 'POST') return reply(405, { error: 'method' });
      // Not every account has the limiter; the cap on waiting books holds either way.
      const { success } = (await env.RATE?.limit({ key: request.headers.get('CF-Connecting-IP') ?? '' })) ?? { success: true };
      if (!success) return reply(429, { error: 'busy' });
      if (!(Number(request.headers.get('Content-Length')) <= MAX_BYTES)) return reply(413, { error: 'size' });
      const file = await request.arrayBuffer();
      const [a, b] = new Uint8Array(file);
      if (file.byteLength > MAX_BYTES) return reply(413, { error: 'size' });
      if (a !== 0x1f || b !== 0x8b) return reply(400, { error: 'format' });
      const { keys } = await env.INBOX.list({ limit: MAX_WAITING });
      if (keys.length >= MAX_WAITING) return reply(503, { error: 'full' });
      // By date, so the oldest is collected first.
      await env.INBOX.put(`${new Date().toISOString()}-${crypto.randomUUID()}`, file, { expirationTtl: KEEP_SECONDS });
      return reply(201, { ok: true });
    }

    if (pathname !== '/inbox' && !pathname.startsWith('/inbox/')) return reply(404, { error: 'not found' });
    if (!env.INBOX_KEY || !(await sameKey(request.headers.get('Authorization') ?? '', env.INBOX_KEY))) return reply(401, { error: 'key' });
    const id = decodeURIComponent(pathname.slice('/inbox/'.length));
    if (!id) return reply(200, { ids: (await env.INBOX.list({ limit: MAX_WAITING })).keys.map((k) => k.name) });
    if (request.method === 'DELETE') { await env.INBOX.delete(id); return reply(200, { ok: true }); }
    const file = await env.INBOX.get(id, 'arrayBuffer');
    return file ? new Response(file, { headers: { 'Content-Type': 'application/gzip' } }) : reply(404, { error: 'not found' });
  },
};
