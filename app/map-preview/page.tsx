'use client';

import { useState } from 'react';
import CharacterMap from '@/components/map/CharacterMap';
import ChapterBar from '@/components/explore/ChapterBar';
import BottomNav from '@/components/explore/BottomNav';
import { sampleSnapshots, sampleTitles } from '@/lib/sample-story';

/** The map with an invented story, for working on it without a book or an AI key. */
export default function MapPreview() {
  const [chapter, setChapter] = useState(0);
  const [followed, setFollowed] = useState<string[]>([]);
  const { result } = sampleSnapshots[chapter];
  return (
    <main className="flex h-full flex-col overflow-hidden bg-paper">
      <header className="flex-shrink-0 border-b border-border bg-paper-raised px-4 py-2.5 text-[15px] font-semibold text-ink lg:pl-20">Sample story</header>
      <CharacterMap
        characters={result.characters} snapshots={sampleSnapshots} lastChapter={sampleSnapshots.length - 1}
        chapterIndex={chapter} chapterTitles={sampleTitles} onChapterChange={setChapter} currentResult={result}
        followed={followed} onFollow={setFollowed}
        bar={({ title, stop, ...step }) => <ChapterBar {...step} title={title} note={stop} onList={() => {}} next={null} onNext={() => {}} progress={null} onStop={() => {}} />}
      />
      <BottomNav activeTab="map" onChange={() => {}} />
    </main>
  );
}
