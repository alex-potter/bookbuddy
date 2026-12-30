'use client';

import { useCallback, useState } from 'react';
import { accept } from '@/lib/file-types';
import BookBuddyIcon from './BookBuddyIcon';

interface Props {
  onFile: (file: File) => void;
  parsing: boolean;
}

export default function UploadZone({ onFile, parsing }: Props) {
  const [dragging, setDragging] = useState(false);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer.files[0];
      if (file?.name.endsWith('.epub')) onFile(file);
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
        <h1 className="text-3xl sm:text-4xl font-bold text-ink tracking-tight mb-2">BookBuddy</h1>
        <p className="text-ink-soft">Track characters as you read — spoiler-free</p>
      </div>

      <label
        htmlFor="epub-upload"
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
            <p className="text-ink-soft text-sm font-medium">Parsing EPUB…</p>
          </>
        ) : (
          <>
            <BookBuddyIcon className="w-12 h-12 mb-3 text-[color:var(--rust)]" />
            <p className="text-ink font-semibold text-center px-4">Tap to open EPUB</p>
            <p className="text-ink-soft text-sm mt-1 hidden sm:block">or drop a file here</p>
          </>
        )}
        <input
          id="epub-upload"
          type="file"
          accept={accept('.epub,.bookbuddy,.etbook')}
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
