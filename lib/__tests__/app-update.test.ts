import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const app = vi.hoisted(() => ({ native: true }));
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => app.native }, registerPlugin: () => ({}) }));
import { findUpdate, isNewer, readRelease, updateLater, whatsNew } from '../app-update';

const sha = 'a'.repeat(64);
const release = (version: string, digest: string | null = `sha256:${sha}`) => ({ tag_name: `v${version}`, body: 'notes', assets: [{ name: 'app-release.apk', size: 15e6, digest, browser_download_url: 'https://github.com/x.apk' }] });
let asked = 0;
const github = (reply: () => Response) => vi.stubGlobal('fetch', async () => { asked++; return reply(); });

beforeEach(() => {
  asked = 0; app.native = true;
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  vi.stubEnv('NEXT_PUBLIC_APP_VERSION', '0.0.24');
  vi.useFakeTimers({ now: new Date('2026-12-30T12:00:00Z') });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('compares versions as numbers', () => {
  expect([isNewer('0.0.100', '0.0.24'), isNewer('0.1.0', '0.0.99'), isNewer('0.0.24', '0.0.24'), isNewer('0.0.9', '0.0.24')]).toEqual([true, true, false, false]);
});

it('only offers a release it can verify', () => {
  expect(readRelease(release('0.0.25'))).toMatchObject({ version: '0.0.25', sha256: sha });
  expect(readRelease(release('0.0.25', null))).toBeNull();
  expect(readRelease({ ...release('0.0.25'), assets: [] })).toBeNull();
  expect(readRelease({ message: 'rate limited' } as never)).toBeNull();
});

describe('findUpdate', () => {
  it('asks once a day, and respects "Later" for a week', async () => {
    github(() => Response.json(release('0.0.25')));
    const u = (await findUpdate())!;
    expect(u.version).toBe('0.0.25');
    await findUpdate();
    expect(asked).toBe(1);
    updateLater(u);
    expect(await findUpdate()).toBeNull();
    expect((await findUpdate(true))?.version).toBe('0.0.25'); // asked for in Settings
    vi.advanceTimersByTime(8 * 24 * 3600 * 1000);
    expect((await findUpdate())?.version).toBe('0.0.25');
  });

  it('says nothing when up to date, offline or on the website', async () => {
    github(() => Response.json(release('0.0.24')));
    expect(await findUpdate()).toBeNull();
    github(() => { throw new Error('offline'); });
    vi.advanceTimersByTime(2 * 24 * 3600 * 1000);
    expect(await findUpdate()).toBeNull();
    await expect(findUpdate(true)).rejects.toThrow('connection');
    app.native = false; asked = 0;
    expect(await findUpdate()).toBeNull();
    expect(asked).toBe(0);
  });
});

it('shows what changed without the instructions for installing', () => {
  expect(whatsNew('**Install:** download it\n\n> Coming from 0.0.21?\n- not this\n\n### New\n- **Undo.** Tap [here](x).\nplain\n')).toEqual([{ heading: 'New' }, { text: 'Undo. Tap here.' }]);
});
