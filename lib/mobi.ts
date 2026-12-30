/**
 * Reads Kindle files without copy protection: MOBI, PRC, AZW and AZW3. They are a
 * Palm database: a header, then the book's HTML cut into small compressed records.
 */

import type { TocEntry } from './epub-sections';

export interface MobiBook { title: string; author: string; pages: Array<{ html: string; toc: TocEntry[] }> }

const latin = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192)); return s; };

export const isMobi = (bytes: Uint8Array) => ['BOOKMOBI', 'TEXtREAd'].includes(latin(bytes.subarray(60, 68)));

/** PalmDOC compression: plain bytes, copies of earlier text, and a space joined to a letter. */
export function unpackPalmDoc(input: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < input.length;) {
    const c = input[i++];
    if (c === 0 || (c >= 0x09 && c < 0x80)) out.push(c);
    else if (c <= 0x08) { for (let n = 0; n < c && i < input.length; n++) out.push(input[i++]); }
    else if (c >= 0xc0) out.push(0x20, c ^ 0x80);
    else {
      const pair = (c << 8) | input[i++];
      const distance = (pair & 0x3fff) >> 3, length = (pair & 7) + 3;
      for (let n = 0; n < length; n++) out.push(out[out.length - distance] ?? 0x20);
    }
  }
  return Uint8Array.from(out);
}

/** Bytes of indexing data after a record's text, described by one bit each. */
function trailingBytes(record: Uint8Array, flags: number): number {
  let extra = 0;
  for (let bits = flags >> 1; bits; bits >>= 1) {
    if (!(bits & 1)) continue;
    let size = 0;
    for (const b of record.subarray(Math.max(0, record.length - extra - 4), record.length - extra)) size = b & 0x80 ? b & 0x7f : (size << 7) | (b & 0x7f);
    extra += size;
  }
  if (flags & 1) extra += (record[record.length - extra - 1] & 3) + 1;
  return extra;
}

export function readMobi(bytes: Uint8Array): MobiBook {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint16(76);
  const start = (i: number) => (i < count ? view.getUint32(78 + i * 8) : bytes.length);
  const record = (i: number) => bytes.subarray(start(i), start(i + 1));

  const head = record(0), h = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const compression = h.getUint16(0), textRecords = h.getUint16(8);
  if (h.getUint16(12)) throw new Error('This Kindle book is copy-protected, so Cast Atlas can’t read it.');
  if (compression !== 1 && compression !== 2) throw new Error('This Kindle book is packed in a way Cast Atlas can’t read. Try an EPUB of it.');

  const hasHeader = latin(head.subarray(16, 20)) === 'MOBI';
  const headerLength = hasHeader ? h.getUint32(20) : 0;
  const decoder = new TextDecoder(hasHeader && h.getUint32(28) === 65001 ? 'utf-8' : 'windows-1252');
  const flags = headerLength >= 0xe4 && head.length > 0xf4 ? h.getUint16(0xf2) : 0;
  const isKf8 = headerLength >= 24 && h.getUint32(36) >= 8;

  let title = hasHeader ? decoder.decode(head.subarray(h.getUint32(84), h.getUint32(84) + h.getUint32(88))) : latin(bytes.subarray(0, 32)).replace(/\0.*/, '').replace(/_/g, ' ');
  let author = '';
  if (hasHeader && h.getUint32(128) & 0x40) {
    let at = 16 + headerLength;
    if (latin(head.subarray(at, at + 4)) === 'EXTH') {
      const entries = h.getUint32(at + 8);
      at += 12;
      for (let i = 0; i < entries && at + 8 <= head.length; i++) {
        const type = h.getUint32(at), size = h.getUint32(at + 4);
        const value = head.subarray(at + 8, at + size);
        if (type === 100) author = author ? `${author}, ${decoder.decode(value)}` : decoder.decode(value);
        if (type === 503) title = decoder.decode(value);
        if (size < 8) break;
        at += size;
      }
    }
  }

  const parts: Uint8Array[] = [];
  for (let i = 1; i <= textRecords; i++) {
    const r = record(i);
    const text = r.subarray(0, Math.max(0, r.length - trailingBytes(r, flags)));
    parts.push(compression === 2 ? unpackPalmDoc(text) : text);
  }
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return { title, author, pages: isKf8 ? kf8Pages(decoder.decode(all)) : mobi6Pages(all, decoder) };
}

/** The newer format keeps the files of the EPUB it was made from, one after another. */
function kf8Pages(html: string): MobiBook['pages'] {
  // Style sheets and drawings come after the last file.
  return html.split(/(?=<html\b)/i).filter((p) => /<html\b/i.test(p)).map((p) => ({ html: p.replace(/<\?xml[\s\S]*$/, ''), toc: [] }));
}

/** The older format is one long page. Links in its contents list point to byte positions. */
function mobi6Pages(all: Uint8Array, decoder: TextDecoder): MobiBook['pages'] {
  const raw = latin(all); // one character per byte, so positions match
  const labels = new Map<number, string>();
  // The file says where its contents list is. Links elsewhere go to notes, pictures and back again.
  const guide = raw.match(/<reference\b[^>]*type=["']?toc["']?[^>]*>/i)?.[0].match(/filepos=["']?(\d+)/i)?.[1];
  const listEnd = guide ? raw.slice(Number(guide) + 20).search(/<mbp:pagebreak\b/i) : -1;
  const list = guide ? raw.slice(Number(guide), listEnd < 0 ? undefined : Number(guide) + 20 + listEnd) : raw;
  for (const m of list.matchAll(/<a\b[^>]*\bfilepos=["']?(\d+)[^>]*>([\s\S]{1,400}?)<\/a>/gi)) {
    const label = decoder.decode(Uint8Array.from(m[2], (c) => c.charCodeAt(0))).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    // Footnote links are stars or brackets, and the first link to a chapter is the one in the contents.
    if (/\p{L}|^\d+\.?$/u.test(label) && !labels.has(Number(m[1]))) labels.set(Number(m[1]), label);
  }
  const breaks = [0, ...[...raw.matchAll(/<mbp:pagebreak\b[^>]*>/gi)].map((m) => m.index + m[0].length), all.length];
  const targets = [...labels.keys()].sort((a, b) => a - b);
  return breaks.slice(0, -1).map((from, i) => {
    const to = breaks[i + 1];
    const inside = targets.filter((t) => t >= from && t < to);
    let html = '', last = from;
    for (const t of inside) {
      html += `${decoder.decode(all.subarray(last, t))}<a id="at${t}"></a>`;
      last = t;
    }
    return { html: html + decoder.decode(all.subarray(last, to)), toc: inside.map((t) => ({ label: labels.get(t)!, fragment: `at${t}` })) };
  }).filter((p) => p.html.trim());
}
