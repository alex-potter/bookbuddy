import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askAi, checkGeminiCredit, modelInUse } from '../ai-client';
import { costPerChapter, countChapter, countTokens, geminiLimit, markCreditGone, markUsedUp, modelsToTry } from '../gemini-usage';

const [MAIN, BACKUP] = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite'];
const usedUp = () => new Response(JSON.stringify({ error: { code: 429, message: 'Quota exceeded for metric: generate_content_free_tier_requests, limit: 500', details: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] } }), { status: 429 });
const answer = (text = 'ok') => Response.json({ candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10_000, candidatesTokenCount: 2_000 } });
let asked: string[];
/** Google, with a reply for each model. */
const google = (replies: Record<string, () => Response>) => vi.stubGlobal('fetch', async (url: string) => {
  const model = url.match(/models\/(.+?):/)![1];
  asked.push(model);
  return replies[model]();
});

beforeEach(() => {
  asked = [];
  const store = new Map([['cc-ai-settings', JSON.stringify({ provider: 'gemini', model: MAIN, geminiKey: 'k' })]]);
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('when a model’s free day is used up', () => {
  it('goes on with the backup, and does not ask the first one again today', async () => {
    google({ [MAIN]: usedUp, [BACKUP]: () => answer('hello') });
    expect(await askAi('hi', { maxTokens: 10 })).toBe('hello');
    expect(modelInUse()).toBe(BACKUP);
    await askAi('hi', { maxTokens: 10 });
    expect(asked).toEqual([MAIN, BACKUP, BACKUP]);
    expect(geminiLimit(MAIN)).toBeNull();
  });

  it('says so when both are, and offers what to do', async () => {
    google({ [MAIN]: usedUp, [BACKUP]: usedUp });
    await expect(askAi('hi', { maxTokens: 10 })).rejects.toThrow('today’s free Gemini requests');
    expect(geminiLimit(MAIN)).toBe('free');
  });

  it('comes back to the first one after midnight Pacific time', () => {
    markUsedUp(MAIN, new Date('2026-12-31T07:59:00Z')); // 11:59 pm
    expect(modelsToTry(MAIN, new Date('2026-12-31T07:59:30Z'))).toEqual([BACKUP]);
    expect(modelsToTry(MAIN, new Date('2026-12-31T08:01:00Z'))).toEqual([MAIN, BACKUP]);
  });
});

describe('credit', () => {
  it('does not switch models when it is gone, since the whole key has stopped', async () => {
    google({ [MAIN]: () => new Response('{}', { status: 402 }) });
    await expect(askAi('hi', { maxTokens: 10 })).rejects.toThrow('credit is used up');
    expect(asked).toEqual([MAIN]);
    expect(geminiLimit(MAIN)).toBe('credit');
  });

  it('checks the chosen model itself, not the backup', async () => {
    markCreditGone();
    google({ [MAIN]: usedUp, [BACKUP]: () => answer() });
    expect(await checkGeminiCredit()).toBe('not-yet');
    google({ [MAIN]: () => new Response('{}', { status: 402 }) });
    expect(await checkGeminiCredit()).toBe('no-credit');
    google({ [MAIN]: () => answer() });
    expect(await checkGeminiCredit()).toBe('ready');
    expect(geminiLimit(MAIN)).toBeNull();
  });

  it('estimates the cost of a chapter once there are a few', () => {
    countChapter(); // ends whatever the tests before this one had started
    localStorage.setItem('bookbuddy::gemini-usage', '{}');
    expect(costPerChapter().measured).toBe(false);
    for (let i = 0; i < 5; i++) { countTokens(MAIN, 10_000, 2_000); countChapter(); }
    expect(costPerChapter().measured).toBe(true);
    expect(costPerChapter().cost).toBeCloseTo(0.008, 5); // 0.3 × 0.01 + 2.5 × 0.002
  });
});
