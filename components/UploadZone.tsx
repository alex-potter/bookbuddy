'use client';

import { useCallback, useState } from 'react';
import { BOOK_TYPES } from '@/lib/book-parser';
import { BOOK_FILES, useAccept } from '@/lib/file-types';
import BrandIcon from './BrandIcon';

interface Props {
  onFile: (file: File) => void;
  parsing: boolean;
}

export default function UploadZone({ onFile, parsing }: Props) {
  const [dragging, setDragging] = useState(false);
  const types = useAccept(`${BOOK_TYPES},${BOOK_FILES}`);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer.files[0];
      if (file) onFile(file);
    },
    [onFile],
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) onFile(file);
    },
    [onFile],
  );

  return (
    <div className="flex flex-col items-center justify-center min-h-[60vh] gap-8 px-4">
      <div className="text-center">
        <h1 className="text-3xl sm:text-4xl font-bold text-ink tracking-tight mb-2">Cast Atlas</h1>
        <p className="text-ink-soft">Know where everyone is in your book. No spoilers.</p>
      </div>

      <label
        htmlFor="book-upload"
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={`
          relative flex flex-col items-center justify-center w-full max-w-sm h-52 rounded-2xl border-2 border-dashed
          cursor-pointer transition-all duration-200
          ${dragging
            ? 'border-rust bg-rust/5'
            : 'border-border bg-paper-raised hover:border-border active:bg-paper-dark '
          }
          ${parsing ? 'pointer-events-none opacity-50' : ''}
        `}
      >
        {parsing ? (
          <>
            <div className="w-8 h-8 border-2 border-rust border-t-transparent rounded-full animate-spin mb-3" />
            <p className="text-ink-soft text-sm font-medium">Opening your book…</p>
          </>
        ) : (
          <>
            <BrandIcon className="w-12 h-12 mb-3 text-[color:var(--rust)]" />
            <p className="text-ink font-semibold text-center px-4">Tap to open a book</p>
            <p className="text-ink-soft text-sm mt-1 text-center px-4">EPUB, Kindle, FB2, HTML or text</p>
          </>
        )}
        <input
          id="book-upload"
          type="file"
          accept={types}
          className="sr-only"
          onChange={handleChange}
          disabled={parsing}
        />
      </label>

      <div className="text-center text-sm text-ink-soft max-w-xs">
        <p>Your book is processed entirely in your browser.</p>
        <p className="mt-1">Only the text <em className="text-ink-soft">you&apos;ve already read</em> is sent to the model — no spoilers, ever.</p>
      </div>
    </div>
  );
}
