import { afterEach, describe, expect, it, vi } from 'vitest';
import { findGeminiKey, testGeminiKey } from '../gemini-key';

const oldKey = `AIza${'x'.repeat(35)}`;
const newKey = `AQ.${'y'.repeat(50)}`;

afterEach(() => vi.unstubAllGlobals());

describe('findGeminiKey', () => {
  it.each([
    [oldKey, oldKey],
    [`  ${newKey}\n`, newKey],
    [`API key: ${newKey} (free)`, newKey],
    ['z'.repeat(40), 'z'.repeat(40)],
    ['https://aistudio.google.com/apikey', null],
    ['Dorothy lived in the midst of the great Kansas prairies', null],
    ['', null],
  ])('reads %j', (text, key) => expect(findGeminiKey(text)).toBe(key));
});

describe('testGeminiKey', () => {
  const answer = (...statuses: number[]) => {
    let n = 0;
    vi.stubGlobal('fetch', async () => {
      const status = statuses[Math.min(n++, statuses.length - 1)];
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }), { status });
    });
    return () => n;
  };

  it('waits for a new key to start working', async () => {
    const calls = answer(401, 401, 200);
    const activating = vi.fn();
    await testGeminiKey(newKey, activating, async () => {});
    expect(calls()).toBe(3);
    expect(activating).toHaveBeenCalled();
  });

  it('gives up on a key that never works, and at once on a wrong one', async () => {
    answer(401);
    await expect(testGeminiKey(newKey, () => {}, async () => {})).rejects.toThrow('still');
    const calls = answer(400);
    await expect(testGeminiKey(newKey, () => {}, async () => {})).rejects.toThrow("didn't accept");
    expect(calls()).toBe(1);
  });
});
