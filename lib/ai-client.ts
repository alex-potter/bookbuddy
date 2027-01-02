/**
 * All AI calls, made directly from the browser or Android app with the reader's own key.
 * Calls Anthropic, Gemini, OpenAI-compatible, or an Ollama endpoint directly from the browser.
 */

import type { AnalysisResult, ChapterEvent, Character, LocationInfo } from '@/types';
import type { ReconcileProposals } from './reconcile';
import { askForMissing,
  SYSTEM_PROMPT,
  buildFullPrompt,
  buildUpdatePromptTiered,
  knownNames,
  mergeDelta,
  recoverPartialJson,
  extractObjectsFromArray,
  sanitizeEntityNames,
} from './ai-shared';
import { arcPrompt, openArcs, peopleWithoutArc } from './missing-arcs';
import { groundMoments, momentsPrompt, type RawMoment } from './moments';
import { applyFates, applyReports, deathPrompt, newlyDead, reportedDead, wokenUp } from './confirm-deaths';
import { missingPeople } from './missing-people';
import { keepTalkedAbout } from './talked-about';
import { accentsAsKnown, spellPlaces } from './spelling';
import { apartAtTheEnd, joinLastScene, lastScenePrompt, type Seen } from './last-scene';
import { addParents, addWhereabouts, buildingsNotOutsides, checkPlaces, clearStops, comeAlong, dropTitles, finishStops, formatPlaces, findPlace, fixCapitals, forgetShortNames, hideLeftBehind, levelNote, nameRooms, onThisLevel, placeByName, roomsIndoors, setSail, placeKey, stopsOf, renameWhereabouts } from './place-tree';
import { countChapter, countTokens, forgetLimits, markCreditGone, markUsedUp, markWorking, modelsToTry } from './gemini-usage';
import { isFirstPerson, NARRATOR, nameNarrator, narratorOf } from './narrator';
import { dropRemarks, separateListed, separateUnproven, useCommonNames } from './unproven-names';
import { validateCharactersAgainstText, validateLocationsAgainstText } from './validate-entities';
import { waitIfNeeded, recordSuccess, recordRateLimit } from './rate-limiter';
import type { ProviderType } from './rate-limiter';
import { formatArcContext, formatCharContext, selectContextForText } from './retrieve-context';
import { verifyFacts, type Claim } from './claims';
import { ARCS_JSON, DELTA_JSON, FATES_JSON, LAST_SCENE_JSON, MOMENTS_JSON, FULL_JSON } from './analysis-schemas';
import {
  chooseOllamaContext, computeTextBudget, resolveMaxOutputTokens, splitChapterText, type OllamaShowResponse,
} from './text-budget';
import {
  cloudTimeoutMs, DEFAULT_GEMINI_MODEL, geminiChat, ollamaChat, ollamaRoot, openAICompatibleChat, ProviderUnavailableError, DailyLimitError, OutOfCreditError, RefusedError,
  resolveGeminiModel, withRetry, type ChatTurn, type JsonFormat, type LLMReply, type LLMRequest, type PostJson,
} from './llm-requests';

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export interface AiSettings {
  provider: 'anthropic' | 'ollama' | 'gemini' | 'openai-compatible' | 'local';
  anthropicKey: string;
  ollamaUrl: string;   // e.g. http://192.168.1.x:11434/v1
  model: string;
  geminiKey: string;
  openaiCompatibleUrl: string;
  openaiCompatibleKey: string;
  openaiCompatibleName: string;
  ollamaContextLength?: number;         // user override; unset = chosen per model
  verifyFacts?: boolean;                // slower analysis that checks facts against the text
  localModel?: string;                  // filename of the selected downloaded GGUF
}

const SETTINGS_KEY = 'cc-ai-settings';

export function loadAiSettings(): AiSettings {
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(SETTINGS_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      const provider: AiSettings['provider'] = parsed.provider ?? 'ollama';
      // Older versions saved the model's advertised maximum as if the user had
      // chosen it. That value is now really requested, so ignore automatic ones.
      const autoContext = parsed.ollamaContextLength === parsed.ollamaDetectedContextLength;
      return {
        provider,
        anthropicKey: parsed.anthropicKey ?? '',
        ollamaUrl: parsed.ollamaUrl ?? 'http://localhost:11434/v1',
        model: provider === 'gemini' ? resolveGeminiModel(parsed.model) : parsed.model ?? 'qwen2.5:14b',
        geminiKey: parsed.geminiKey ?? '',
        openaiCompatibleUrl: parsed.openaiCompatibleUrl ?? '',
        openaiCompatibleKey: parsed.openaiCompatibleKey ?? '',
        openaiCompatibleName: parsed.openaiCompatibleName ?? '',
        ollamaContextLength: autoContext ? undefined : parsed.ollamaContextLength ?? undefined,
        verifyFacts: parsed.verifyFacts === true,
        localModel: parsed.localModel ?? undefined,
      };
    }
  } catch { /* ignore */ }
  return {
    provider: 'gemini',
    anthropicKey: '',
    ollamaUrl: 'http://localhost:11434/v1',
    model: DEFAULT_GEMINI_MODEL,
    geminiKey: '',
    openaiCompatibleUrl: '',
    openaiCompatibleKey: '',
    openaiCompatibleName: '',
    ollamaContextLength: undefined,
    localModel: undefined,
  };
}

/** Whether the chosen provider has what it needs to analyze chapters. */
export function canAnalyze(s: AiSettings): boolean {
  switch (s.provider) {
    case 'anthropic': return !!s.anthropicKey;
    case 'gemini': return !!s.geminiKey;
    case 'ollama': return !!s.ollamaUrl;
    case 'openai-compatible': return !!s.openaiCompatibleUrl;
    case 'local': return false; // chat only
  }
}

export function saveAiSettings(s: AiSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

// ---------------------------------------------------------------------------
// Ollama diagnostics
// ---------------------------------------------------------------------------

export interface OllamaDiagnostic {
  reachable: boolean;
  corsOk: boolean;
  hint?: string;
}

export async function diagnoseOllamaConnection(baseUrl: string): Promise<OllamaDiagnostic> {
  // Strip /v1 suffix to hit Ollama's root endpoint
  const rootUrl = baseUrl.replace(/\/v1\/?$/, '');

  // Phase 1: Reachability (no-cors → opaque response if server is up)
  try {
    await fetch(rootUrl, { mode: 'no-cors' });
  } catch {
    return { reachable: false, corsOk: false, hint: `Cannot reach Ollama at ${rootUrl}. Is it running? If using Safari, try Chrome or Firefox.` };
  }

  // Phase 2: CORS (cors mode → fails if no Access-Control-Allow-Origin)
  try {
    await fetch(rootUrl, { mode: 'cors' });
    return { reachable: true, corsOk: true };
  } catch {
    return { reachable: true, corsOk: false, hint: 'Ollama is running but blocking requests from this site. Set OLLAMA_ORIGINS=* and restart Ollama.' };
  }
}

/** Look up the context size Cast Atlas will use for an Ollama model. Null if the model can't be queried. */
export async function detectOllamaContextWindow(baseUrl: string, model: string): Promise<number | null> {
  try {
    const res = await fetch(`${ollamaRoot(baseUrl)}/api/show`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    return chooseOllamaContext(await res.json() as OllamaShowResponse);
  } catch {
    return null;
  }
}

const detectedContexts = new Map<string, number>();

async function ollamaContextFor(settings: AiSettings): Promise<number> {
  if (settings.ollamaContextLength) return settings.ollamaContextLength;
  const model = settings.model || 'qwen2.5:14b';
  const key = `${settings.ollamaUrl}|${model}`;
  const cached = detectedContexts.get(key);
  if (cached) return cached;
  const detected = await detectOllamaContextWindow(settings.ollamaUrl, model);
  if (detected) detectedContexts.set(key, detected);
  return detected ?? chooseOllamaContext(null);
}

// ---------------------------------------------------------------------------
// Wrapped fetch for better Ollama errors
// ---------------------------------------------------------------------------

async function wrapOllamaFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    if (err instanceof TypeError) {
      throw new Error('Ollama connection failed — likely a CORS issue. Open Settings → Test connection for setup instructions.');
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// API callers
// ---------------------------------------------------------------------------

async function callAnthropic(apiKey: string, model: string, system: string, userPrompt: string): Promise<string> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    },
    body: JSON.stringify({
      model,
      max_tokens: 8192,
      system: system || undefined,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: userPrompt },
        ],
      }],
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Anthropic error (${res.status}): ${err}`);
  }
  const data = await res.json();
  const text = data.content?.find((b: { type: string }) => b.type === 'text')?.text;
  if (!text) throw new Error('No text in Anthropic response.');
  return text;
}

const postJson = (apiKey?: string): PostJson => withRetry((url, body) => fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(cloudTimeoutMs(url)),
}));

const postOllama: PostJson = (url, body) => wrapOllamaFetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

interface ChatOptions { maxTokens: number; json?: JsonFormat }

let latestModel: string | undefined;
/** The model that really answered last, which may be the backup. */
export const modelInUse = (): string => latestModel ?? loadAiSettings().model;

/** When a model's free requests for today are used up, or its filter refuses a text, go on with the next one. */
async function geminiWithBackup(req: LLMRequest, settings: AiSettings): Promise<LLMReply> {
  const chosen = resolveGeminiModel(settings.model);
  const models = modelsToTry(chosen);
  let refusal: RefusedError | undefined;
  for (const [i, model] of models.entries()) {
    try {
      const reply = await geminiChat({ ...req, model }, settings.geminiKey, postJson());
      markWorking(model);
      latestModel = model;
      // At the chosen model's price, since that is what someone with credit would use.
      if (reply.tokens) countTokens(chosen, reply.tokens.input, reply.tokens.output);
      return reply;
    } catch (err) {
      if (err instanceof OutOfCreditError) markCreditGone();
      // Each model has a filter of its own. If all refuse, that is the answer: the text isn't changed to get past them.
      if (err instanceof RefusedError) refusal = err;
      if (refusal && i === models.length - 1) throw refusal;
      if (err instanceof RefusedError) { console.warn(`[llm] ${model} refused this text, asking ${models[i + 1]}`); continue; }
      if (!(err instanceof DailyLimitError)) throw err;
      markUsedUp(model);
      if (i === models.length - 1) throw err;
      console.warn(`[llm] ${model} is used up for today, going on with ${models[i + 1]}`);
    }
  }
  throw new Error('No Gemini model to try.');
}

/** After the reader adds credit: whether their chosen model answers again. */
export async function checkGeminiCredit(): Promise<'ready' | 'not-yet' | 'no-credit'> {
  const settings = loadAiSettings();
  const model = resolveGeminiModel(settings.model);
  try {
    await geminiChat({ model, messages: [{ role: 'user', content: 'Reply with the word ok.' }], maxTokens: 200 }, settings.geminiKey, postJson());
    forgetLimits();
    return 'ready';
  } catch (err) {
    if (err instanceof DailyLimitError) return 'not-yet';
    if (err instanceof OutOfCreditError) return 'no-credit';
    throw err;
  }
}

/** Send a chat to any provider except Anthropic and on-device, which have their own callers. */
async function chatVia(settings: AiSettings, system: string, messages: ChatTurn[], opts: ChatOptions): Promise<LLMReply> {
  const req = { model: settings.model, system, messages, ...opts };
  switch (settings.provider) {
    case 'gemini':
      if (!settings.geminiKey) throw new Error('Gemini API key not set. Open Settings to configure.');
      return geminiWithBackup(req, settings);
    case 'openai-compatible':
      if (!settings.openaiCompatibleUrl) throw new Error('OpenAI-compatible URL not set. Open Settings to configure.');
      return openAICompatibleChat(req, settings.openaiCompatibleUrl, postJson(settings.openaiCompatibleKey));
    case 'local':
      throw new Error('On-device models can only chat for now. Choose Gemini (free) in Settings for this.');
    default: // ollama
      if (!settings.ollamaUrl) throw new Error('Ollama URL not set. Open Settings to configure.');
      return ollamaChat({ ...req, model: settings.model || 'qwen2.5:14b' }, settings.ollamaUrl, await ollamaContextFor(settings), postOllama);
  }
}

async function callAi(settings: AiSettings, userPrompt: string, system: string, opts: ChatOptions): Promise<string> {
  const provider = settings.provider as ProviderType;
  await waitIfNeeded(provider);
  try {
    let result: string;
    if (settings.provider === 'anthropic') {
      if (!settings.anthropicKey) throw new Error('Anthropic API key not set. Open Settings to configure.');
      result = await callAnthropic(settings.anthropicKey, settings.model || 'claude-haiku-4-5-20251001', system, userPrompt);
    } else {
      result = (await chatVia(settings, system, [{ role: 'user', content: userPrompt }], opts)).text;
      if (!result) throw new Error('The model returned an empty response.');
    }
    recordSuccess(provider);
    return result;
  } catch (err) {
    if (err instanceof Error && (err.message.includes('429') || err.message.toLowerCase().includes('rate limit'))) {
      recordRateLimit(provider);
    }
    throw err;
  }
}

/** Send one prompt to the provider chosen in Settings. */
export function askAi(prompt: string, opts: ChatOptions): Promise<string> {
  return callAi(loadAiSettings(), prompt, '', opts);
}

/** Send one prompt to the provider chosen in Settings and parse the JSON reply. */
export async function askAiForJson<T>(prompt: string, label: string, schema: JsonFormat = true): Promise<T> {
  const reply = await callAndParseClient<T>(loadAiSettings(), '', prompt, label, schema);
  if (!reply) throw new Error('The AI returned an unreadable reply. Try again.');
  return reply;
}

// ---------------------------------------------------------------------------
// Multi-turn book chat
// ---------------------------------------------------------------------------

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export async function chatWithBook(
  systemPrompt: string,
  messages: ChatMessage[],
  settings: AiSettings,
): Promise<string> {
  switch (settings.provider) {
    case 'anthropic': {
      if (!settings.anthropicKey) throw new Error('No API key. Open Settings to configure.');
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': settings.anthropicKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify({
          model: settings.model || 'claude-haiku-4-5-20251001',
          max_tokens: 1024,
          system: systemPrompt,
          messages,
        }),
      });
      if (!res.ok) throw new Error(`Anthropic error (${res.status}): ${await res.text()}`);
      const data = await res.json();
      return data.content?.find((b: { type: string }) => b.type === 'text')?.text ?? '';
    }
    case 'local': {
      const { ensureModelLoaded, chatCompletion, findModelEntry } = await import('./local-llm');
      if (!settings.localModel) throw new Error('No local model selected. Open Settings to download one.');
      const entry = findModelEntry(settings.localModel);
      const ctxLen = entry?.contextLength ?? 8192;
      await ensureModelLoaded(settings.localModel, ctxLen);
      const chatMessages = [
        { role: 'system' as const, content: systemPrompt },
        ...messages,
      ];
      return chatCompletion(chatMessages);
    }
    default:
      return (await chatVia(settings, systemPrompt, messages, { maxTokens: 1024 })).text;
  }
}

// ---------------------------------------------------------------------------
// Connection test — lightweight ping to verify credentials/URL work
// ---------------------------------------------------------------------------

export async function testConnection(settings: AiSettings): Promise<string> {
  const ping = 'Reply with exactly one word: OK';
  switch (settings.provider) {
    case 'anthropic':
      if (!settings.anthropicKey) throw new Error('No API key entered.');
      return (await callAnthropic(settings.anthropicKey, settings.model || 'claude-haiku-4-5-20251001', 'You are a test assistant.', ping)).trim();
    default:
      return (await chatVia(settings, 'You are a test assistant.', [{ role: 'user', content: ping }], { maxTokens: 1024 })).text.trim();
  }
}

// ---------------------------------------------------------------------------
// Chapter analysis
// ---------------------------------------------------------------------------

/** Chapter text per call. Limited by reply length as well as context: a long passage names more people than one reply can cover. */
const MAX_CHUNK_CHARS = 60_000;

interface ChapterDelta {
  updatedCharacters?: AnalysisResult['characters'];
  updatedLocations?: AnalysisResult['locations'];
  updatedArcs?: AnalysisResult['arcs'];
  summary?: string;
}

/** Parse a reply, salvaging the complete entries if it was cut off. Throws if nothing is usable. */
function parseAnalysisReply(raw: string): Record<string, unknown> {
  const start = raw.indexOf('{');
  const cleaned = start >= 0 ? raw.slice(start, raw.lastIndexOf('}') + 1) : raw;
  try {
    return JSON.parse(cleaned);
  } catch {
    const salvaged: Record<string, unknown> = {};
    for (const field of ['characters', 'locations', 'arcs', 'updatedCharacters', 'updatedLocations', 'updatedArcs']) {
      const items = extractObjectsFromArray(raw, field);
      if (items.length > 0) salvaged[field] = items;
    }
    if (Object.keys(salvaged).length === 0) throw new Error('Model returned malformed JSON. Try again.');
    return salvaged;
  }
}

/** Clean up names and drop characters and locations that the chunk's text never mentions. */
function groundInText(reply: ChapterDelta, title: string, text: string, before: AnalysisResult): ChapterDelta {
  const known = before.locations ?? [];
  const delta = spellPlaces(reply, known, text);
  const { places: listed, around } = dropTitles(checkPlaces(fixCapitals(validateLocationsAgainstText(sanitizeEntityNames(delta.updatedLocations), text).validated, known, text), text), title);
  const { places, renamed } = nameRooms(roomsIndoors(placeByName(onThisLevel(buildingsNotOutsides(listed, known), before, text), known)));
  const listedPeople = dropRemarks(sanitizeEntityNames(delta.updatedCharacters), before.characters, text);
  const teller = isFirstPerson(text) ? narratorOf(listedPeople, text) : undefined;
  const named = separateListed(validateCharactersAgainstText(listedPeople.filter((c) => c !== teller), text).validated);
  // The narrator needn't be named in the chapter, but a name nobody has given yet is the model's own knowledge.
  const isKnown = !!teller && (before.characters.some((c) => c.name.toLowerCase() === teller.name.toLowerCase()) || validateCharactersAgainstText([teller], text).validated.length > 0);
  const narrator = teller && { ...teller, narrator: true, ...(!isKnown && { name: NARRATOR, aliases: [] }) };
  const people = [...(narrator ? [narrator] : []), ...useCommonNames(separateUnproven(named, before.characters, text), before.characters, text).map(({ narrator: _, ...c }) => c as Character)]
    .map((c) => ([c.currentLocation, ...(c.stops ?? [])].some((at) => at && around.has(placeKey(at))) ? renameWhereabouts(c, (at) => (around.has(placeKey(at)) ? around.get(placeKey(at)) : at)) : c));
  const updatedCharacters = renamed.size ? people.map((c) => renameWhereabouts(c, (at) => renamed.get(placeKey(at)) ?? at)) : people;
  const found = addWhereabouts(addParents(places, known), known, updatedCharacters, text);
  // Once more, for the places that were added.
  return { ...delta, updatedCharacters: found.people, updatedLocations: onThisLevel(placeByName(found.places, known), before, text) };
}

/** The first words of a passage, used to find it in the chapter again. */
function extractTextAnchor(text: string, maxLen = 100): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  const trimmed = clean.slice(0, maxLen);
  const lastSpace = trimmed.lastIndexOf(' ');
  return (lastSpace > 0 ? trimmed.slice(0, lastSpace) : trimmed).trim();
}

/** How many chapters back someone's place still says where they may be. */
export const RECENT = 12;

/**
 * Analyze one chapter. Chapters too long for one call are split,
 * and each part is merged into the running result before the next is sent.
 * `onEvent` receives what each part mentioned. `recent` has the titles of the chapters just before (`RECENT`).
 */
export async function analyzeChapterClient(
  bookTitle: string,
  bookAuthor: string,
  chapter: { title: string; text: string },
  previousResult: AnalysisResult | null,
  onEvent?: (event: ChapterEvent) => void,
  recent?: string[],
): Promise<AnalysisResult> {
  const settings = loadAiSettings();
  const asKnown = accentsAsKnown(chapter.text, previousResult?.characters ?? []);
  chapter = { ...chapter, text: asKnown(chapter.text) };
  const contextWindow = settings.provider === 'ollama' ? await ollamaContextFor(settings) : undefined;
  const maxTokens = resolveMaxOutputTokens({ contextWindow, floor: settings.provider === 'gemini' ? 16_384 : 8192 });

  // Known characters and arcs get a fixed share of a small window; hosted models have room to spare.
  const entityBudget = contextWindow ? Math.floor(contextWindow * 3.5 * 0.1) : 40_000;
  const chunkBudget = contextWindow
    ? Math.min(MAX_CHUNK_CHARS, computeTextBudget(
        contextWindow, maxTokens,
        SYSTEM_PROMPT + buildUpdatePromptTiered(bookTitle, bookAuthor, chapter.title, '', '', '', '', '') + 'x'.repeat(entityBudget * 2),
      ))
    : MAX_CHUNK_CHARS;

  const chunks = splitChapterText(chapter.text, chunkBudget);
  if (chunks.length > 1) console.log(`[analyze][client] "${chapter.title}" split into ${chunks.length} parts`);

  let accumulated = previousResult && forgetShortNames(clearStops(previousResult), chapter.text, recent);
  const merge = (before: AnalysisResult, delta: ChapterDelta, chunk: (typeof chunks)[number]) => {
    const grounded = groundInText(JSON.parse(asKnown(JSON.stringify(delta))), chapter.title, chunk.text, before);
    const narrator = narratorOf((grounded.updatedCharacters ?? []).filter((c) => c.narrator));
    const base = nameNarrator(before, narrator);
    const others = (grounded.updatedCharacters ?? []).filter((c) => c !== narrator);
    const { characters: told, talkedAbout } = keepTalkedAbout(others, base.characters, chunk.text);
    const { narrator: _, ...teller } = narrator ?? ({} as Character);
    const updated = narrator ? [teller as Character, ...told] : told;
    grounded.updatedCharacters = updated;
    const locations = grounded.updatedLocations ?? [];
    for (const l of locations) if (l.parentLocation) placed.add(placeKey(l.name));
    const joined = mergeDelta(base, grounded);
    // The reader knows "James Holden" as "Jim Holden", so the chapter calls him that, too.
    const called = knownNames(joined.characters);
    const after = { ...joined, arcs: joined.arcs?.map((a) => ({ ...a, characters: [...new Set((a.characters ?? []).map(called))] })) };
    const characters = updated.filter((c) => !talkedAbout.has(c.name)).map((c) => ({ ...c, name: called(c.name) }));
    for (const c of characters) present.add(c.name);
    const event: ChapterEvent = {
      summary: grounded.summary ?? '',
      characters: [...new Set(characters.map((c) => c.name))],
      locations: locations.map((l) => l.name),
      characterSnapshots: characters,
      locationSnapshots: locations,
      arcSnapshots: grounded.updatedArcs?.length ? grounded.updatedArcs : undefined,
      chapterProgress: (chunk.index + 0.5) / chunk.total,
      textAnchor: extractTextAnchor(chunk.text),
    };
    return { after, event, narrator: narrator?.name };
  };
  const present = new Set<string>(), placed = new Set<string>();
  const updatePrompt = (all: AnalysisResult, chunkText: string, text: string) => {
    const known = hideLeftBehind(all, chunkText);
    const { fullBlock, sketchBlock } = formatCharContext(
      selectContextForText('character', known.characters, chunkText, entityBudget),
    );
    const { fullBlock: arcBlock } = formatArcContext(
      selectContextForText('arc', openArcs(known.arcs ?? []), chunkText, entityBudget),
    );
    const placeBlock = [formatPlaces(known, chunkText, entityBudget - arcBlock.length, recent), levelNote(known, chunkText)].filter(Boolean).join('\n');
    return buildUpdatePromptTiered(bookTitle, bookAuthor, chapter.title, fullBlock, sketchBlock, arcBlock, placeBlock, text);
  };
  const askForDelta = async (prompt: string) =>
    parseAnalysisReply(await callAi(settings, prompt, SYSTEM_PROMPT, { maxTokens, json: DELTA_JSON })) as ChapterDelta;

  /** What happens, for "Do you remember this?". Without it, the reader is asked about arrivals. */
  const askForMoments = async (before: AnalysisResult, after: AnalysisResult, event: ChapterEvent, narrator: string | undefined, text: string) => {
    try {
      const places = event.characterSnapshots.flatMap((c) => stopsOf(c)).concat(event.locations).flatMap((name) => findPlace(after.locations ?? [], name)?.name ?? []);
      const prompt = momentsPrompt(chapter.title, event.characters, [...new Set(places)], text);
      const { moments } = parseAnalysisReply(await callAi(settings, prompt, SYSTEM_PROMPT, { maxTokens: 2048, json: MOMENTS_JSON })) as { moments?: RawMoment[] };
      return groundMoments(moments, text, before, after, narrator);
    } catch (err) {
      console.warn('[analyze] No moments for this chapter:', err);
      return [];
    }
  };

  const confirmDeaths = async (before: AnalysisResult, after: AnalysisResult, text: string) => {
    const dead = newlyDead(before, after), reported = reportedDead(after, text), asked = [...dead, ...reported];
    if (!asked.length) return after;
    try {
      const { fates } = parseAnalysisReply(await callAi(settings, deathPrompt(asked, text, reported.length > 0), SYSTEM_PROMPT, { maxTokens: 2048, json: FATES_JSON })) as { fates?: Array<{ name?: string; fate?: string; quote?: string }> };
      return applyReports(applyFates(after, dead, fates, before, text), reported, fates, text);
    } catch (err) {
      console.warn(`[analyze] Couldn't check whether ${asked.map((c) => c.name).join(', ')} died:`, err);
      return after;
    }
  };

  const checkLastScene = async (after: AnalysisResult, here: Set<string>, text: string) => {
    const scene = apartAtTheEnd(after, here, text);
    if (!scene.length) return after;
    try {
      const { people } = parseAnalysisReply(await callAi(settings, lastScenePrompt(scene, after, here, text), SYSTEM_PROMPT, { maxTokens: 2048, json: LAST_SCENE_JSON })) as { people?: Seen[] };
      return joinLastScene(after, scene, people);
    } catch (err) {
      console.warn('[analyze] Couldn\'t check who is where at the end:', err);
      return after;
    }
  };

  for (const chunk of chunks) {
    const text = `=== ${chapter.title}${chunk.total > 1 ? ` (part ${chunk.index + 1} of ${chunk.total})` : ''} ===\n\n${chunk.text}`;
    const known: AnalysisResult = accumulated ?? { characters: [], summary: '' };

    let delta: ChapterDelta;
    if (accumulated) {
      delta = await askForDelta(updatePrompt(known, chunk.text, text));
    } else {
      const prompt = buildFullPrompt(bookTitle, bookAuthor, chapter.title, text);
      const full = parseAnalysisReply(await callAi(settings, prompt, SYSTEM_PROMPT, { maxTokens, json: FULL_JSON })) as Partial<AnalysisResult>;
      delta = { updatedCharacters: full.characters, updatedLocations: full.locations, updatedArcs: full.arcs, summary: full.summary };
    }

    // Now and then a model lists one or two people and stops. Ask once more, just for the rest.
    const grounded = groundInText(JSON.parse(asKnown(JSON.stringify(delta))), chapter.title, chunk.text, known);
    const soFar = mergeDelta(known, grounded);
    const missing = missingPeople(chunk.text, grounded.updatedCharacters ?? [], known.characters, soFar.locations);
    if (isFirstPerson(chunk.text) && !grounded.updatedCharacters?.some((c) => c.narrator)) missing.push('the narrator, who says "I"');
    if (missing.length) {
      try {
        const more = await askForDelta(updatePrompt(soFar, chunk.text, text) + askForMissing(missing));
        const listed = new Set((delta.updatedCharacters ?? []).map((c) => c.name));
        // The narrator may have been listed all along, without saying so.
        const teller = narratorOf(more.updatedCharacters ?? [])?.name;
        delta = {
          ...delta,
          updatedCharacters: [...(delta.updatedCharacters ?? []).map((c) => (c.name === teller ? { ...c, narrator: true } : c)), ...(more.updatedCharacters ?? []).filter((c) => !listed.has(c.name) || c.aliases?.some((a) => missing.includes(a)))],
          updatedLocations: [...(delta.updatedLocations ?? []), ...(more.updatedLocations ?? [])],
        };
      } catch (err) {
        // What we have is still worth keeping.
        console.warn(`[analyze] Couldn't ask for ${missing.join(', ')}:`, err);
      }
    }
    const { after: merged, event, narrator } = merge(known, delta, chunk);
    const told = await confirmDeaths(known, wokenUp(known, merged, chunk.text), chunk.text);
    // In a chapter read in parts, only the last one has its end.
    const after = chunk.index === chunk.total - 1 ? await checkLastScene(told, new Set(event.characters), chunk.text) : told;
    const now = new Map(after.characters.map((c) => [c.name, c]));
    const moved = new Set(after.characters.filter((c, i) => c.currentLocation !== told.characters[i]?.currentLocation).map((c) => c.name));
    event.characterSnapshots = event.characterSnapshots.map((c) => ({ ...c, status: now.get(c.name)?.status ?? c.status, ...(moved.has(c.name) && { currentLocation: now.get(c.name)!.currentLocation, stops: now.get(c.name)!.stops }) }));
    accumulated = after;
    if (onEvent) {
      const moments = await askForMoments(known, after, event, narrator, chunk.text);
      onEvent({ ...event, ...(moments.length && { moments }) });
    }
  }
  accumulated = comeAlong(setSail(accumulated!, present, placed, chapter.text), previousResult, present);
  const loose = peopleWithoutArc(accumulated!, present);
  if (loose.length) {
    try {
      const { updatedArcs } = parseAnalysisReply(await callAi(settings, arcPrompt(chapter.title, accumulated!.summary, loose, accumulated!.arcs ?? []), SYSTEM_PROMPT, { maxTokens: 2048, json: ARCS_JSON })) as ChapterDelta;
      const names = new Set(accumulated!.characters.map((c) => c.name));
      accumulated = mergeDelta(accumulated!, { updatedArcs: updatedArcs?.map((a) => ({ ...a, characters: (a.characters ?? []).filter((n) => names.has(n)) })).filter((a) => a.name && a.characters.length) });
    } catch (err) {
      console.warn('[analyze] No storylines for the new people:', err);
    }
  }
  if (settings.provider === 'gemini') countChapter();
  if (!settings.verifyFacts) return finishStops(accumulated!);
  return finishStops((await verifyFactsClient(accumulated!, previousResult, chapter.text)).result);
}

/** Check a chapter's facts against its text, using the saved provider settings. */
export async function verifyFactsClient(
  result: AnalysisResult,
  previousResult: AnalysisResult | null,
  chapterText: string,
): Promise<{ result: AnalysisResult; claims: Claim[] }> {
  const settings = loadAiSettings();
  const contextWindow = settings.provider === 'ollama' ? await ollamaContextFor(settings) : undefined;
  const maxTokens = resolveMaxOutputTokens({ contextWindow, floor: 2048 });
  return verifyFacts(result, previousResult, chapterText, async <T,>(system: string, prompt: string, label: string, schema: Record<string, unknown>) => {
    const raw = await callAi(settings, prompt, system, { maxTokens, json: schema });
    try {
      return JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1)) as T;
    } catch {
      console.warn(`[${label}] unreadable reply, skipped`);
      return null;
    }
  }, contextWindow);
}

// ---------------------------------------------------------------------------
// Generic call-and-parse for client-side reconciliation
// ---------------------------------------------------------------------------

async function callAndParseClient<T>(
  settings: AiSettings,
  system: string,
  userPrompt: string,
  label: string,
  json: JsonFormat = true,
): Promise<T | null> {
  const maxRetries = 2;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const raw = await callAi(settings, userPrompt, system, { maxTokens: 8192, json });
      const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/, '').trim();
      try {
        return JSON.parse(cleaned) as T;
      } catch {
        const recovered = recoverPartialJson(cleaned);
        if (recovered) return recovered as unknown as T;
        if (attempt < maxRetries) {
          console.warn(`[${label}] JSON parse failed (attempt ${attempt + 1}), retrying…`);
          continue;
        }
        console.error(`[${label}] JSON parse failed after ${maxRetries + 1} attempts`);
        return null;
      }
    } catch (err) {
      if (attempt < maxRetries && !(err instanceof ProviderUnavailableError)) {
        console.warn(`[${label}] API error (attempt ${attempt + 1}), retrying…`, err);
        continue;
      }
      throw err;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Reconciliation
// ---------------------------------------------------------------------------

export async function reconcileResultClient(
  bookTitle: string,
  bookAuthor: string,
  result: AnalysisResult,
  chapterExcerpts?: string,
): Promise<AnalysisResult> {
  const { reconcileResult } = await import('./reconcile');
  const settings = loadAiSettings();

  const callAndParse = async <T>(system: string, userPrompt: string, label: string): Promise<T | null> => {
    return callAndParseClient<T>(settings, system, userPrompt, label);
  };

  return reconcileResult(result, bookTitle, bookAuthor, chapterExcerpts, callAndParse);
}

// ---------------------------------------------------------------------------
// Merge and split suggestions
// ---------------------------------------------------------------------------

export async function reconcileProposeClient(
  entityType: 'characters' | 'locations' | 'arcs',
  result: AnalysisResult,
  bookTitle: string,
  bookAuthor: string,
  chapterExcerpts?: string,
): Promise<ReconcileProposals> {
  const {
    CHAR_RECONCILE_SYSTEM, buildCharReconcilePrompt, indexProposalsToNamed,
    LOC_RECONCILE_SYSTEM, buildLocReconcilePrompt,
    ARC_RECONCILE_SYSTEM, buildArcReconcilePrompt,
  } = await import('./reconcile');
  const settings = loadAiSettings();

  let system: string;
  let userPrompt: string;
  const characters = result.characters ?? [];
  const locations = result.locations ?? [];
  const arcs = result.arcs ?? [];

  if (entityType === 'characters') {
    system = CHAR_RECONCILE_SYSTEM;
    userPrompt = buildCharReconcilePrompt(bookTitle, bookAuthor, characters, chapterExcerpts);
  } else if (entityType === 'locations') {
    system = LOC_RECONCILE_SYSTEM;
    userPrompt = buildLocReconcilePrompt(bookTitle, bookAuthor, locations, characters, chapterExcerpts);
  } else {
    system = ARC_RECONCILE_SYSTEM;
    userPrompt = buildArcReconcilePrompt(bookTitle, bookAuthor, arcs, characters);
  }

  const raw = await callAndParseClient<{ mergeGroups?: unknown[]; splits?: unknown[] }>(
    settings, system, userPrompt, `reconcile-propose-${entityType}`,
  );

  if (!raw) {
    return { entityType, merges: [], splits: [] };
  }

  const entities = entityType === 'characters' ? characters
    : entityType === 'locations' ? locations
    : arcs;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return indexProposalsToNamed(entityType, entities as any, raw as any);
}
