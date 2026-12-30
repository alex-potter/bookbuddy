'use client';

/** Where the story stands, on every tab except the map. Opens the full recap. */
export default function RecapStrip({ summary, onOpen }: { summary: string; onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="flex w-full flex-shrink-0 items-center gap-3 border-b border-border bg-paper px-4 py-2 text-left lg:pl-20">
      <span className="line-clamp-2 min-w-0 flex-1 text-[13px] leading-relaxed text-ink-soft">{summary}</span>
      <span className="flex-shrink-0 text-[13px] font-medium text-rust">Recap</span>
    </button>
  );
}
