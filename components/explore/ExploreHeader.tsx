'use client';

import { useRef, useState, useEffect } from 'react';

interface ExploreHeaderProps {
  bookTitle: string;
  /** Set for a series, where the title opens the choice of books. */
  onChooseBooks?: () => void;
  onOpenWorkshop: () => void;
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
  onChooseBooks,
  onOpenWorkshop,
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
      <h1 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">
        {onChooseBooks ? (
          <button onClick={onChooseBooks} aria-label={`${bookTitle}. Choose books`} className="flex min-h-11 max-w-full items-center gap-1.5 text-left">
            <span className="truncate">{bookTitle}</span>
            <svg aria-hidden viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0 text-ink-soft"><path d="m3.5 6 4.5 4.5L12.5 6" /></svg>
          </button>
        ) : bookTitle}
      </h1>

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
