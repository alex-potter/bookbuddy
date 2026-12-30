/** New versions of the Android app, from its GitHub releases. The website updates itself. */

import { Capacitor } from '@capacitor/core';

const LATEST = 'https://api.github.com/repos/alex-potter/cast-atlas/releases/latest';
const KEY = 'bookbuddy::update';
const DAY = 24 * 60 * 60 * 1000;

export interface Update { version: string; notes: string; url: string; size: number }
/** What was found last, and the version the reader said "Later" to. */
interface Saved { checked?: number; found?: Update | null; later?: { version: string; until: number } }

const load = (): Saved => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };
const save = (s: Saved) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* looks again next time */ } };

export const currentVersion = () => process.env.NEXT_PUBLIC_APP_VERSION ?? '0.0.0';

export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

/** GitHub's answer, if it has an app to install. */
export function readRelease(r: { tag_name?: string; body?: string; assets?: Array<{ name: string; size: number; browser_download_url: string }> }): Update | null {
  const version = /^v?(\d+\.\d+\.\d+)$/.exec(r.tag_name ?? '')?.[1];
  const apk = r.assets?.find((a) => a.name.endsWith('.apk'));
  return version && apk ? { version, notes: r.body ?? '', url: apk.browser_download_url, size: apk.size } : null;
}

export const canUpdate = () => Capacitor.isNativePlatform();

/** A newer version to offer, if any. Asks GitHub at most once a day, unless the reader wants to know now. */
export async function findUpdate(now = false): Promise<Update | null> {
  if (!canUpdate()) return null;
  let s = load();
  if (now || !s.checked || Date.now() - s.checked > DAY || s.checked > Date.now()) {
    try {
      const res = await fetch(LATEST, { headers: { Accept: 'application/vnd.github+json' } });
      if (!res.ok) throw new Error(String(res.status));
      s = { ...s, checked: Date.now(), found: readRelease(await res.json()) };
      save(s);
    } catch {
      if (now) throw new Error('Couldn’t look for updates. Check your connection and try again.');
    }
  }
  if (!s.found || !isNewer(s.found.version, currentVersion())) return null;
  if (!now && s.later?.version === s.found.version && s.later.until > Date.now()) return null;
  return s.found;
}

/** Don't offer this version again for a week. */
export const updateLater = (u: Update) => save({ ...load(), later: { version: u.version, until: Date.now() + 7 * DAY } });

/**
 * The browser downloads it, and Android installs it from there. The app used to do both itself, which is
 * also what malware does, and Google Play Protect blocked it as harmful.
 */
export const openDownload = (u: Update) => window.open(u.url, '_blank');

/** The parts of the release notes about what changed, without instructions for installing by hand. */
export function whatsNew(notes: string): Array<{ heading?: string; text?: string }> {
  const plain = (s: string) => s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_`]/g, '').trim();
  let inList = false;
  return notes.split(/\r?\n/).flatMap((line): Array<{ heading?: string; text?: string }> => {
    const heading = /^#{2,4}\s+(.+)/.exec(line)?.[1];
    if (heading) { inList = true; return [{ heading: plain(heading) }]; }
    const text = /^\s*[-*]\s+(.+)/.exec(line)?.[1];
    return inList && text ? [{ text: plain(text) }] : [];
  });
}
