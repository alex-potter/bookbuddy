'use client';

import { useRef, useState, useEffect } from 'react';

interface ExploreHeaderProps {
  bookTitle: string;
  /** The bookmark, by the chapter's own name. */
  chapter: string | null;
  onChapterPillTap: () => void;
  onOpenWorkshop: () => void;
  /** The map has its own search button. */
  onSearch?: () => void;
  onOpenChat: () => void;
  onOpenSettings: () => void;
  onReport?: () => void;
  onAnswers?: () => void;
  onChangeBook: () => void;
  onToggleTheme: () => void;
  isDark: boolean;
  hasStoredState: boolean;
}

export default function ExploreHeader({
  bookTitle,
  chapter,
  onChapterPillTap,
  onOpenWorkshop,
  onSearch,
  onOpenChat,
  onOpenSettings,
  onReport,
  onAnswers,
  onChangeBook,
  onToggleTheme,
  isDark,
  hasStoredState,
}: ExploreHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    }
    if (menuOpen) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  return (
    <header className="bg-paper-raised border-b border-border pl-4 pr-1 py-1 flex items-center justify-between gap-2 flex-shrink-0 lg:pl-20">
      <h1 className="font-serif italic text-ink text-sm truncate min-w-0 flex-1">
        {bookTitle}
      </h1>

      <button
        onClick={onChapterPillTap}
        aria-label={chapter ? `You have read up to ${chapter}. Change it` : 'Say how far you have read'}
        className="flex min-h-11 max-w-[45%] flex-shrink-0 items-center gap-1.5 rounded-full bg-paper-dark px-3.5 text-[13px] text-ink-soft"
      >
        <svg aria-hidden viewBox="0 0 12 16" width="9" height="12" fill="currentColor" className="flex-shrink-0 text-rust"><path d="M1 0h10a1 1 0 0 1 1 1v15l-6-4-6 4V1a1 1 0 0 1 1-1Z" /></svg>
        <span className="truncate">{chapter ?? 'Not started'}</span>
      </button>

      {onSearch && (
        <button onClick={onSearch} aria-label="Search" className="flex h-11 w-11 flex-shrink-0 items-center justify-center text-ink-soft">
          <svg aria-hidden viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="9" cy="9" r="5.5" /><path d="m13.5 13.5 3.5 3.5" /></svg>
        </button>
      )}
      <div className="relative flex-shrink-0" ref={menuRef}>
        <button
          onClick={() => setMenuOpen(!menuOpen)}
          className="flex h-11 w-11 items-center justify-center text-ink-soft hover:text-ink transition-colors rounded-lg"
          aria-label="More actions"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <circle cx="8" cy="2.5" r="1.5"/>
            <circle cx="8" cy="8" r="1.5"/>
            <circle cx="8" cy="13.5" r="1.5"/>
          </svg>
        </button>
        {menuOpen && (
          <div className="absolute right-0 top-full mt-1 z-50 bg-paper-raised border border-border rounded-lg shadow-lg py-1 min-w-[200px]">
            <button
              onClick={() => { onOpenWorkshop(); setMenuOpen(false); }}
              className="min-h-11 w-full px-4 text-left text-[15px] text-ink"
            >
              Chapters
            </button>
            {hasStoredState && (
              <button
                onClick={() => { onOpenChat(); setMenuOpen(false); }}
                className="min-h-11 w-full px-4 text-left text-[15px] text-ink"
              >
                Chat
              </button>
            )}
            <button
              onClick={() => { onOpenSettings(); setMenuOpen(false); }}
              className="min-h-11 w-full px-4 text-left text-[15px] text-ink"
            >
              Settings
            </button>
            {onAnswers && (
              <button
                onClick={() => { onAnswers(); setMenuOpen(false); }}
                className="min-h-11 w-full px-4 text-left text-[15px] text-ink"
              >
                My answers
              </button>
            )}
            {onReport && (
              <button
                onClick={() => { onReport(); setMenuOpen(false); }}
                className="min-h-11 w-full px-4 text-left text-[15px] text-ink"
              >
                Something looks wrong
              </button>
            )}
            <button
              onClick={() => { onToggleTheme(); setMenuOpen(false); }}
              className="min-h-11 w-full px-4 text-left text-[15px] text-ink"
            >
              {isDark ? 'Light mode' : 'Dark mode'}
            </button>
            <button
              onClick={() => { onChangeBook(); setMenuOpen(false); }}
              className="min-h-11 w-full px-4 text-left text-[15px] text-ink"
            >
              Change book
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
