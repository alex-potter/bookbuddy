'use client';

import { useState } from 'react';
import CharacterMap from '@/components/map/CharacterMap';
import BottomNav from '@/components/explore/BottomNav';
import { sampleSnapshots, sampleTitles } from '@/lib/sample-story';

/** The map with an invented story, for working on it without a book or an AI key. */
export default function MapPreview() {
  const [chapter, setChapter] = useState(0);
  const [followed, setFollowed] = useState<string[]>([]);
  const { result } = sampleSnapshots[chapter];
  return (
    <main className="flex h-screen flex-col overflow-hidden bg-paper">
      <header className="flex-shrink-0 border-b border-border bg-paper-raised px-4 py-2.5 font-serif text-sm italic text-ink lg:pl-20">Sample story</header>
      <CharacterMap
        characters={result.characters} snapshots={sampleSnapshots} lastChapter={sampleSnapshots.length - 1}
        chapterIndex={chapter} chapterTitles={sampleTitles} onChapterChange={setChapter} currentResult={result}
        followed={followed} onFollow={setFollowed}
      />
      <BottomNav activeTab="map" onChange={() => {}} />
    </main>
  );
}
