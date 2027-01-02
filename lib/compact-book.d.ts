import type { AnalysisResult, BookExport, Snapshot } from '@/types';

interface Book { snapshots: Snapshot[]; result: AnalysisResult }
/** A book whose chapters hold numbers in place of people, places and storylines. */
export type Compact<T extends Book> = Omit<T, 'snapshots' | 'result'> & { snapshots: unknown[]; result: unknown; entries: unknown[] };

export function storeOnce<T extends Book>(book: T): Compact<T>;
export function spreadOut<T extends Book>(book: T | Compact<T>): T;
export function forFile(book: BookExport): unknown;
export function fromFile<T>(file: T): T;
