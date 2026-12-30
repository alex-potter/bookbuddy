'use client';

import { useBackToClose } from '@/lib/use-back-to-close';
import { useEffect, useState } from 'react';
import { loadBookState } from '@/lib/book-storage';
import { isAppleTouch } from '@/lib/pwa/install-prompt';
import { madeWith, modelName } from '@/lib/made-with';
import { saveFile } from '@/lib/save-file';
import { withoutBookText } from '@/lib/share-book';
import type { StoredBookState } from '@/types';

interface Props {
  title: string;
  author: string;
  onClose: () => void;
}

interface Stats {
  made: ReturnType<typeof madeWith>;
  chaptersAnalyzed: number;
  characters: number;
  locations: number;
  arcs: number;
}

function extractStats(state: StoredBookState): Stats {
  return {
    made: madeWith(state.snapshots),
    chaptersAnalyzed: state.snapshots.length,
    characters: state.result?.characters?.length ?? 0,
    locations: state.result?.locations?.length ?? 0,
    arcs: state.result?.arcs?.length ?? 0,
  };
}

export default function LibrarySubmitModal({ title, author, onClose }: Props) {
  useBackToClose(onClose);
  const [submitted, setSubmitted] = useState(false);
  const [folder, setFolder] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const [github, setGithub] = useState('');
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    loadBookState(title, author).then((state) => {
      if (state) setStats(extractStats(state));
    });
  }, [title, author]);

  async function handleSubmit() {
    const state = await loadBookState(title, author);
    if (!state) return;
    const payload = withoutBookText({
      version: 3,
      title,
      author,
      container: state.container,
      bookMeta: state.bookMeta!,
      snapshots: state.snapshots,
      result: state.result,
    });

    // Create .zip containing the .castatlas file
    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    const filename = `${title} — ${author}.castatlas`;
    zip.file(filename, JSON.stringify(payload));
    const blob = await zip.generateAsync({ type: 'blob' });

    try {
      setFolder(await saveFile(`${title} — ${author}.zip`, blob));
    } catch (err) {
      return setProblem(err instanceof Error ? err.message : 'The file couldn’t be saved.');
    }

    // Open pre-filled GitHub issue
    const params = new URLSearchParams({
      title: `[Library] ${title} — ${author}`,
      body: `## Book Submission

- **Title:** ${title}
- **Author:** ${author}
- **Chapters analyzed:** ${stats?.chaptersAnalyzed ?? 'unknown'}
- **Characters:** ${stats?.characters ?? 'unknown'}
- **Locations:** ${stats?.locations ?? 'unknown'}
- **Model:** ${stats?.made.model ?? 'unknown'}
- **Analyzed:** ${stats?.made.to ?? 'unknown'}

## Attach File

Please drag and drop the downloaded \`.zip\` file into this text area,
or click **Attach files** below.

---
*Submitted via Cast Atlas*`,
    });
    const url = `https://github.com/alex-potter/cast-atlas/issues/new?${params.toString()}`;
    setGithub(url);
    // iPhones block a page that opens this long after the tap, so there is a button too.
    if (!isAppleTouch()) window.open(url, '_blank');

    setSubmitted(true);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70" onClick={onClose}>
      <div
        className="bg-paper-raised border border-border rounded-2xl w-full max-w-md p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-ink text-base">Share with other readers</h2>
          <button onClick={onClose} className="flex h-11 w-11 items-center justify-center text-ink-soft hover:text-ink transition-colors text-lg ">✕</button>
        </div>

        {!submitted ? (
          <>
            <div>
              <p className="text-sm font-medium text-ink">{title}</p>
              <p className="text-xs text-ink-soft">{author}</p>
              {stats?.made.model && <p className="mt-1 text-xs text-ink-soft">Made with {modelName(stats.made.model)}{stats.made.to ? `, ${new Date(`${stats.made.to}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</p>}
            </div>

            {stats && (
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-paper-raised rounded-lg px-3 py-2">
                  <p className="text-xs text-ink-soft">Chapters analyzed</p>
                  <p className="text-sm font-medium text-ink">{stats.chaptersAnalyzed}</p>
                </div>
                <div className="bg-paper-raised rounded-lg px-3 py-2">
                  <p className="text-xs text-ink-soft">Characters</p>
                  <p className="text-sm font-medium text-ink">{stats.characters}</p>
                </div>
                <div className="bg-paper-raised rounded-lg px-3 py-2">
                  <p className="text-xs text-ink-soft">Locations</p>
                  <p className="text-sm font-medium text-ink">{stats.locations}</p>
                </div>
                <div className="bg-paper-raised rounded-lg px-3 py-2">
                  <p className="text-xs text-ink-soft">Story arcs</p>
                  <p className="text-sm font-medium text-ink">{stats.arcs}</p>
                </div>
              </div>
            )}

            <p className="text-xs text-ink-soft">Your map, characters and recaps go in the public library, for anyone to open. None of the book’s text is included. You need a free GitHub account, and your name there will be visible.</p>

            {problem && <p role="alert" className="text-[13px] text-danger">{problem}</p>}
            <button
              onClick={handleSubmit}
              className="w-full py-2.5 rounded-lg text-sm font-semibold bg-rust text-white hover:bg-rust transition-colors"
            >
              Make the file and open GitHub
            </button>
          </>
        ) : (
          <>
            <div className="text-center space-y-2">
              <p className="text-2xl">✓</p>
              <h3 className="font-semibold text-ink">Almost there!</h3>
            </div>

            <ol className="space-y-3 text-sm text-ink-soft">
              <li className="flex gap-2">
                <span className="flex-shrink-0 w-5 h-5 rounded-full bg-rust/15 text-rust text-xs font-bold flex items-center justify-center">1</span>
                <span>A <code className="text-xs bg-paper-dark px-1 rounded">.zip</code> file was saved to {folder ?? 'your device'}</span>
              </li>
              <li className="flex gap-2">
                <span className="flex-shrink-0 w-5 h-5 rounded-full bg-rust/15 text-rust text-xs font-bold flex items-center justify-center">2</span>
                <span>Attach the zip file to the GitHub page, then submit it</span>
              </li>
            </ol>

            <a href={github} target="_blank" rel="noopener noreferrer" className="flex min-h-11 w-full items-center justify-center rounded-lg bg-rust text-sm font-semibold text-white">Open the GitHub page</a>
            <button
              onClick={onClose}
              className="min-h-11 w-full rounded-lg text-sm text-ink-soft"
            >
              Done
            </button>
          </>
        )}
      </div>
    </div>
  );
}
