import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { analyzeChapterClient, canAnalyze, loadAiSettings } from '../ai-client';

function useSettings(settings: Record<string, unknown>) {
  const store: Record<string, string> = { 'cc-ai-settings': JSON.stringify(settings) };
  const localStorage = { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; } };
  vi.stubGlobal('window', { localStorage });
  vi.stubGlobal('localStorage', localStorage);
}

beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('loadAiSettings', () => {
  it('starts new readers on Gemini, which needs a key first', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', { getItem: () => null });
    expect(loadAiSettings().provider).toBe('gemini');
    expect(canAnalyze(loadAiSettings())).toBe(false);
    expect(canAnalyze({ ...loadAiSettings(), geminiKey: 'k' })).toBe(true);
  });

  it('ignores a context size saved by auto-detection but keeps a chosen one', () => {
    useSettings({ provider: 'ollama', ollamaContextLength: 262144, ollamaDetectedContextLength: 262144 });
    expect(loadAiSettings().ollamaContextLength).toBeUndefined();
    useSettings({ provider: 'ollama', ollamaContextLength: 8192, ollamaDetectedContextLength: 262144 });
    expect(loadAiSettings().ollamaContextLength).toBe(8192);
    useSettings({ provider: 'ollama', ollamaContextLength: 8192 });
    expect(loadAiSettings().ollamaContextLength).toBe(8192);
  });
});

describe('analyzeChapterClient', () => {
  const person = (name: string) => ({ name, aliases: [], importance: 'main', status: 'alive' });

  it('covers a whole long chapter in parts, and drops names the text never mentions', async () => {
    useSettings({ provider: 'ollama', ollamaUrl: 'http://h:11434/v1', model: 'm', ollamaContextLength: 8192 });
    const prompts: string[] = [];
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      const prompt: string = body.messages.at(-1).content;
      prompts.push(prompt);
      const people = ['Arren', 'Tenar', 'Gandalf'].map(person);
      const reply = body.format.properties.characters
        ? { characters: people, locations: [], arcs: [], summary: 's' }
        : { updatedCharacters: people, updatedLocations: [], updatedArcs: [], summary: 's' };
      return new Response(JSON.stringify({ message: { content: JSON.stringify(reply) }, done_reason: 'stop' }));
    });

    const filler = 'The sea was calm and grey. '.repeat(1500);
    const result = await analyzeChapterClient('B', 'A', { title: 'One', text: `Arren woke. ${filler} Tenar left.` }, null);

    expect(prompts.length).toBeGreaterThan(1);
    expect(prompts.length).toBeLessThan(25);
    expect(prompts[0]).toContain('Arren woke');
    expect(prompts.at(-1)).toContain('Tenar left');
    expect(result.characters.map((c) => c.name)).toEqual(['Arren', 'Tenar']);
  });

  it('asks once more for people the first reply left out', async () => {
    useSettings({ provider: 'ollama', ollamaUrl: 'http://h:11434/v1', model: 'm', ollamaContextLength: 32768 });
    const prompts: string[] = [];
    let second: unknown = { updatedCharacters: [person('Tenar')], updatedLocations: [], updatedArcs: [], summary: '' };
    vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      prompts.push(body.messages.at(-1).content);
      const reply = body.format.properties.characters ? { characters: [person('Arren')], locations: [], arcs: [], summary: 'They talk.' } : second;
      return new Response(JSON.stringify({ message: { content: typeof reply === 'string' ? reply : JSON.stringify(reply) }, done_reason: 'stop' }));
    });
    const text = '“Go,” said Arren. “No,” said Tenar. Then Tenar looked up. Arren sat. Tenar laughed.';
    const events: unknown[] = [];
    const result = await analyzeChapterClient('B', 'A', { title: 'One', text }, null, (e) => events.push(e));
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('someone who speaks or acts: Tenar.');
    expect(result.characters.map((c) => c.name)).toEqual(['Arren', 'Tenar']);
    expect(result.summary).toBe('They talk.');
    expect(events).toHaveLength(1);

    second = 'not json';
    const kept = await analyzeChapterClient('B', 'A', { title: 'One', text }, null);
    expect(kept.characters.map((c) => c.name)).toEqual(['Arren']);
  });
});
