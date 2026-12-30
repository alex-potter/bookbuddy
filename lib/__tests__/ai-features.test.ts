import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChapterEvent, NarrativeArc, ParentArc } from '@/types';
import { analyzeChapterClient, askAi } from '../ai-client';
import { detectPins } from '../detect-pins';
import { generateParentArcs, generateSeriesArcs } from '../generate-arcs';

type Sent = { url: string; headers: Record<string, string>; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
let sent: Sent[];

/** Save provider settings and answer every request with the given reply. */
function setup(settings: Record<string, unknown>, reply: unknown) {
  const localStorage = { getItem: () => JSON.stringify(settings) };
  vi.stubGlobal('window', { localStorage });
  vi.stubGlobal('localStorage', localStorage);
  sent = [];
  vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string>; body: string }) => {
    sent.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const text = JSON.stringify(reply);
    return new Response(JSON.stringify(settings.provider === 'anthropic'
      ? { content: [{ type: 'text', text }] }
      : { candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] }));
  });
}
const gemini = { provider: 'gemini', geminiKey: 'k' };
const arc = (name: string) => ({ name, status: 'active', characters: [], summary: 's' }) as NarrativeArc;

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 500 }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('arc grouping', () => {
  it('keeps only real arcs, once each, and collects the rest under Other', async () => {
    setup(gemini, { parentArcs: [
      { name: 'Home', children: ['the storm', 'Invented'], summary: 's' },
      { name: 'Again', children: ['The Storm'], summary: 's' },
    ] });
    const groups = await generateParentArcs('B', 'A', [arc('The Storm'), arc('The Road')]);
    expect(groups.map((g) => [g.name, g.children])).toEqual([['Home', ['The Storm']], ['Other', ['The Road']]]);
    expect(sent[0].url).toContain('generativelanguage.googleapis.com');
  });

  it('needs two books for a series', async () => {
    setup(gemini, {});
    const parent: ParentArc = { name: 'P', children: ['c'], summary: 's' };
    expect(await generateSeriesArcs('B', 'A', [{ bookTitle: '1', parentArcs: [parent] }])).toEqual([]);
    expect(sent).toHaveLength(0);
  });
});

describe('detectPins', () => {
  it.each([
    [gemini, (s: Sent) => s.body.contents[0].parts[0].inlineData.data],
    [{ provider: 'anthropic', anthropicKey: 'k' }, (s: Sent) => s.body.messages[0].content[0].source.data],
  ])('sends the map image and reads the pins', async (settings, image) => {
    setup(settings, { pins: { Kansas: { x: 20, y: 130 } } });
    expect(await detectPins('data:image/png;base64,QUJD', ['Kansas'])).toEqual({ Kansas: { x: 20, y: 100 } });
    expect(image(sent[0])).toBe('QUJD');
  });
});

describe('askAi', () => {
  it('asks Anthropic to allow browser requests', async () => {
    setup({ provider: 'anthropic', anthropicKey: 'k' }, 'hi');
    await askAi('hello', { maxTokens: 10 });
    expect(sent[0].headers).toHaveProperty('anthropic-dangerous-direct-browser-access', 'true');
  });

  it('says so when an on-device model is chosen, instead of trying Ollama', async () => {
    setup({ provider: 'local' }, 'hi');
    await expect(askAi('hello', { maxTokens: 10 })).rejects.toThrow('On-device');
    expect(sent).toHaveLength(0);
  });
});

describe('analyzeChapterClient', () => {
  it('reports who each chapter mentions', async () => {
    setup(gemini, { characters: [{ name: 'Dorothy', aliases: [] }, { name: 'Gandalf', aliases: [] }], locations: [{ name: 'Kansas' }], arcs: [], summary: 's' });
    const events: ChapterEvent[] = [];
    await analyzeChapterClient('B', 'A', { title: 'One', text: 'Dorothy lived in Kansas.' }, null, (e) => events.push(e));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ characters: ['Dorothy'], locations: ['Kansas'], chapterProgress: 0.5, textAnchor: 'Dorothy lived in Kansas.' });
  });
});
