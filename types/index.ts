export interface EbookChapter {
  id: string;
  title: string;
  text: string;
  order: number;
  bookIndex?: number;   // which book in an omnibus (0-based); undefined for standalone
  bookTitle?: string;   // title of that book within the omnibus
  preview?: string;     // first meaningful line of content (~80 chars)
  contentType?: 'story' | 'front-matter' | 'back-matter' | 'structural';
}

export interface ParsedEbook {
  title: string;
  author: string;
  chapters: EbookChapter[];
  books: string[];   // book titles — always at least one entry
  /** Signs that the chapters may not be right, if any (`lib/chapter-check.ts`). */
  doubts?: string[];
}

export interface CharacterRelationship {
  character: string;
  relationship: string;
}

export interface Character {
  name: string;
  aliases: string[];
  importance: 'main' | 'secondary' | 'minor';
  /** Who says "I" in this chapter. Only while a chapter is analyzed. */
  narrator?: boolean;
  status: 'alive' | 'dead' | 'unknown' | 'uncertain';
  lastSeen: string;
  currentLocation: string;
  stops?: string[];                      // places they were in during this chapter, in order; absent if they stayed put
  description: string;
  relationships: CharacterRelationship[];
  recentEvents: string;
}

export interface LocationRelationship {
  location: string;      // the related location name
  relationship: string;  // e.g. "contains", "part of", "adjacent to", "accessible via"
}

/** How big a place is, biggest first. `kind` has the exact word, such as "castle". */
export type PlaceSize = 'cosmos' | 'world' | 'region' | 'settlement' | 'district' | 'site' | 'room';

export interface LocationInfo {
  name: string;
  aliases?: string[];                    // alternative names (e.g. "Ceres" for "Ceres Station")
  arc?: string;                          // narrative arc / storyline this location belongs to
  parentLocation?: string;               // name of the containing/parent location; absent = not known yet
  parentQuote?: string;                  // words from the text showing it is inside the parent
  size?: PlaceSize;
  kind?: string;                         // what the text would call it: "inn", "moon", "ship"
  placedByReader?: boolean;              // the reader chose the parent, so analysis leaves it alone
  moves?: boolean;                       // a ship, train or similar, whose parent changes as it travels
  description: string;                   // 1–2 sentence description of the place
  recentEvents?: string;                 // what happened at this location in the most recent chapter
  relationships?: LocationRelationship[]; // how this place relates to other known places
}

export interface NarrativeArc {
  name: string;
  status: 'active' | 'resolved' | 'dormant';
  characters: string[];   // character names involved
  summary: string;        // current state of this arc
}

export interface ParentArc {
  name: string;
  children: string[];  // child arc names, ordered
  summary: string;     // AI-generated summary of the grouped theme
}

export interface BookDefinition {
  index: number;              // 0-based book order in series
  title: string;              // detected or user-provided book title
  chapterStart: number;       // first chapter order (inclusive)
  chapterEnd: number;         // last chapter order (inclusive)
  excludedChapters: number[]; // chapter orders excluded within this book
  confirmed: boolean;         // user has reviewed/confirmed this book's bounds
  excluded?: boolean;         // entire book excluded from analysis and sidebar
  parentArcs?: ParentArc[];   // per-book thematic arc groupings
  arcGroupingHash?: string;   // hash of bounds at last arc grouping, for staleness detection
  sourceEpub?: string;        // which EPUB file these chapters came from
}

export interface BookContainer {
  books: BookDefinition[];          // always >= 1 entry
  seriesArcs?: ParentArc[];         // series-wide thematic arc groupings (books.length > 1)
  unassignedChapters: number[];     // chapter orders not belonging to any book
}

export interface AnalysisResult {
  characters: Character[];
  locations?: LocationInfo[];
  arcs?: NarrativeArc[];
  summary: string;
}

/** Something that happens in a chapter, in the model's words, never the book's (lib/moments.ts). */
export interface ChapterMoment { what: string; people: string[]; place?: string }

export interface ChapterEvent {
  summary: string;
  characters: string[];
  locations: string[];
  characterSnapshots: Character[];
  locationSnapshots: LocationInfo[];
  arcSnapshots?: NarrativeArc[];
  chapterProgress: number;
  textAnchor?: string;
  moments?: ChapterMoment[]; // in order
}

export interface ReadingPosition {
  chapterIndex: number;
  progress?: number;
}

export interface Snapshot {
  refused?: true;             // the AI's filter wouldn't read this chapter, so nothing is known about it
  index: number;         // chapter index (0-based)
  result: AnalysisResult;
  events?: ChapterEvent[];
  model?: string;        // model used to analyze this chapter (e.g. "qwen2.5:14b", "claude-haiku-4-5")
  analyzedAt?: string;   // the day it was analyzed (e.g. "2026-12-30")
  appVersion?: string;   // Cast Atlas version that processed this chapter (e.g. "0.1.0")
}

export interface QueueJob {
  id: string;
  title: string;
  author: string;
  status: 'waiting' | 'running' | 'done' | 'error';
  progress?: { current: number; total: number; chapterTitle?: string };
  error?: string;
}

export interface BookMeta {
  chapters: Array<{
    id: string;
    title: string;
    order: number;
    bookIndex?: number;
    bookTitle?: string;
    preview?: string;
    contentType?: 'story' | 'front-matter' | 'back-matter' | 'structural';
  }>;
  books?: string[];
}

/** The parts of a character an answer can change. */
export type AnswerFields = Pick<Character, 'currentLocation' | 'stops' | 'aliases' | 'status'>;
export interface AnswerRecord {
  id: string;
  question: string;
  answer: string;
  /** Each person changed in each chapter, as they were and as they became. */
  changes: Array<{ index: number; name: string; before: AnswerFields; after: AnswerFields }>;
  /** People brought back, and from which chapter on. */
  added?: { name: string; from: number };
}

export interface StoredBookState {
  lastAnalyzedIndex: number; // -2 = meta only, -1 = series carry-forward, ≥0 = analyzed
  result: AnalysisResult;
  snapshots: Snapshot[];
  bookMeta?: BookMeta;
  readingBookmark?: number;
  followed?: string[];        // characters the map is limited to; absent = everyone
  focusBooks?: number[];      // books of a series to look at; absent = all (lib/focus-books.ts)
  readingPosition?: ReadingPosition;
  partway?: { index: number; moment: number }; // in the middle of the chapter after the bookmark (lib/partway.ts)
  answered?: string[];        // questions from lib/doubtful.ts the reader has settled
  answers?: AnswerRecord[];   // what those answers changed, to take them back (lib/answer-doubt.ts)
  chapterRange?: { start: number; end: number };
  library?: LibraryVersion;   // the library's file this came from
  container: BookContainer;
}

/** One version of a file in the shared library. */
export interface LibraryVersion { path: string; sha: string }

export interface SavedBookEntry {
  title: string;
  author: string;
  lastAnalyzedIndex: number;
  chapterCount?: number;
  /** The last chapter read; -1 = not started. Shared books are analyzed to the end from the start. */
  read?: number;
  library?: LibraryVersion;
}

/** What a shared book was made with (lib/made-with.ts). */
export interface MadeWith {
  model?: string;
  /** Chapters by each model. */
  models?: Record<string, number>;
  chapters: number;
  /** First and last day of analyzing. */
  from?: string;
  to?: string;
  appVersion?: string;
}

export interface BookExport {
  version: 3;
  madeWith?: MadeWith;
  title: string;
  author: string;
  container: BookContainer;
  bookMeta: BookMeta;
  snapshots: Snapshot[];
  result: AnalysisResult;
  /** Only on the way to the library: what the reader says is better, and the library's file they started from. */
  note?: string;
  basedOn?: LibraryVersion;
}
