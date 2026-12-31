'use client';

import type React from 'react';

export type ExploreTab = 'map' | 'chapter' | 'lookup';

interface BottomNavProps {
  activeTab: ExploreTab;
  onChange: (tab: ExploreTab) => void;
}

const TABS: { key: ExploreTab; label: string; icon: React.JSX.Element }[] = [
  {
    key: 'map',
    label: 'Map',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10"/>
        <line x1="2" y1="12" x2="22" y2="12"/>
        <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
      </svg>
    ),
  },
  {
    key: 'chapter',
    label: 'Chapter',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 6.5C10 5 7 4.5 3 4.5v14c4 0 7 .5 9 2 2-1.5 5-2 9-2v-14c-4 0-7 .5-9 2Zm0 0v14"/>
      </svg>
    ),
  },
  {
    key: 'lookup',
    label: 'Look up',
    icon: (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="10.5" cy="10.5" r="6.5"/>
        <path d="m15.5 15.5 5 5"/>
      </svg>
    ),
  },
];

export default function BottomNav({ activeTab, onChange }: BottomNavProps) {
  return (
    <nav className="flex-shrink-0 z-40 bg-paper-raised border-t border-border flex items-center justify-around lg:fixed lg:left-0 lg:top-0 lg:h-full lg:w-16 lg:flex-col lg:justify-start lg:pt-4 lg:gap-2 lg:border-t-0 lg:border-r">
      {TABS.map(({ key, label, icon }) => {
        const active = activeTab === key;
        return (
          <button
            key={key}
            onClick={() => onChange(key)}
            className={`flex flex-col items-center gap-0.5 py-2 px-3 min-h-14 flex-1 lg:flex-none transition-colors ${
              active ? 'text-rust' : 'text-ink-soft'
            }`}
          >
            {icon}
            <span className="text-[11px] font-medium">{label}</span>
            {active && <span className="w-1 h-1 rounded-full bg-rust" />}
          </button>
        );
      })}
    </nav>
  );
}
