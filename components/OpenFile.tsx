'use client';

import { BOOK_TYPES } from '@/lib/book-parser';
import { BOOK_FILES, useAccept } from '@/lib/file-types';

/** The one way to open a file: an ebook, or a book exported from this app. */
export default function OpenFile({ onFile, parsing }: { onFile: (file: File) => void; parsing: boolean }) {
  const types = useAccept(`${BOOK_TYPES},${BOOK_FILES}`);
  return (
    <label className={`relative flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-rust px-4 text-[15px] font-semibold text-rust focus-within:ring-2 focus-within:ring-rust ${parsing ? 'pointer-events-none opacity-50' : ''}`}>
      <span aria-live="polite">{parsing ? 'Opening your book…' : 'Open a book file'}</span>
      <input
        type="file" accept={types} disabled={parsing} className="sr-only"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }}
      />
    </label>
  );
}
