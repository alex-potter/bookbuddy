'use client';

import { otherNames } from '@/lib/names';
import { normalizeTitle } from '@/lib/normalize-title';
import { useBackToClose } from '@/lib/use-back-to-close';
import { useEffect, useState } from 'react';
import type { AnalysisResult, Character, CharacterRelationship, Snapshot } from '@/types';
import { applyCharacterReconciliation, updateArcReferences } from '@/lib/reconcile';
import { renameCharacter, mergeCharacters, splitCharacter, deleteCharacter } from '@/lib/propagate-edit';
import type { SnapshotTransform } from '@/lib/propagate-edit';
import EntityPicker from './EntityPicker';
import Face from './ui/Face';
import StatusBadge from './ui/StatusBadge';

const IMPORTANCE_LABEL = { main: 'Main', secondary: 'Supporting', minor: 'Minor' };

/** Returns true if any name/alias/name-part of `c` appears as a whole word in `text` */
function mentionedIn(text: string, c: { name: string; aliases: string[] }): boolean {
  const allNames = [c.name, ...(c.aliases ?? [])];
  const candidates = new Set<string>(allNames);
  for (const fullName of allNames) {
    for (const word of fullName.split(/\s+/)) {
      if (word.length >= 3) candidates.add(word);
    }
  }
  return [...candidates].some((term) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?<![a-zA-Z])${escaped}(?![a-zA-Z])`, 'i').test(text);
  });
}

interface TimelineEntry {
  chapterIndex: number;
  chapterTitle: string;
  recentEvents: string;
  location?: string;
  /** Places before the last one, if they moved during the chapter. */
  before: string[];
  interactions: string[];
}

type EditMode = 'view' | 'edit' | 'merge' | 'split' | 'delete';

interface DraftCharacter {
  name: string;
  aliases: string;
  importance: Character['importance'];
  status: Character['status'];
  currentLocation: string;
  description: string;
  recentEvents: string;
  relationships: CharacterRelationship[];
}

function charToDraft(c: Character): DraftCharacter {
  return {
    name: c.name,
    aliases: (c.aliases ?? []).join(', '),
    importance: c.importance,
    status: c.status,
    currentLocation: c.currentLocation ?? '',
    description: c.description ?? '',
    recentEvents: c.recentEvents ?? '',
    relationships: [...(c.relationships ?? [])],
  };
}

function draftToChar(draft: DraftCharacter, original: Character): Character {
  return {
    ...original,
    name: draft.name.trim(),
    aliases: draft.aliases.split(',').map((s) => s.trim()).filter(Boolean),
    importance: draft.importance,
    status: draft.status,
    currentLocation: draft.currentLocation.trim() || 'Unknown',
    description: draft.description.trim(),
    recentEvents: draft.recentEvents.trim(),
    relationships: draft.relationships,
  };
}

interface Props {
  character: Character;
  snapshots?: Snapshot[];
  chapterTitles?: string[];
  currentResult?: AnalysisResult;
  onResultEdit?: (r: AnalysisResult, propagate?: SnapshotTransform) => void;
  onClose: () => void;
  currentChapterIndex?: number;
  onEntityClick?: (type: 'character' | 'location' | 'arc', name: string) => void;
  onChapterJump?: (index: number) => void;
}

export default function CharacterModal({ character, snapshots, chapterTitles, currentResult, onResultEdit, onClose, currentChapterIndex, onEntityClick, onChapterJump }: Props) {
  useBackToClose(() => { if (mode !== 'view') setMode('view'); else onClose(); });
  const [tab, setTab] = useState<'overview' | 'timeline'>('overview');
  const [mode, setMode] = useState<EditMode>('view');
  const [draft, setDraft] = useState<DraftCharacter>(() => charToDraft(character));
  const [splitA, setSplitA] = useState<DraftCharacter>(() => charToDraft(character));
  const [splitB, setSplitB] = useState<DraftCharacter>(() => charToDraft(character));

  const canEdit = !!currentResult && !!onResultEdit;

  // Build deduplicated event timeline from snapshots
  const timeline: TimelineEntry[] = (() => {
    if (!snapshots?.length) return [];
    const entries: TimelineEntry[] = [];
    let lastEvents = '';
    const sorted = [...snapshots].sort((a, b) => a.index - b.index)
      .filter((s) => currentChapterIndex == null || s.index <= currentChapterIndex);
    const charNameSet = new Set(
      [character.name, ...(character.aliases ?? [])].map((n) => n.toLowerCase().trim()).filter(Boolean),
    );
    const matchesCharacter = (c: { name: string; aliases?: string[] }) =>
      [c.name, ...(c.aliases ?? [])].some((n) => charNameSet.has(n.toLowerCase().trim()));

    for (let si = 0; si < sorted.length; si++) {
      const snap = sorted[si];
      const ch = snap.result.characters.find(matchesCharacter);
      if (!ch?.recentEvents || ch.recentEvents === lastEvents) continue;
      const prevEvents = lastEvents;
      lastEvents = ch.recentEvents;

      // Compare against previous snapshot to filter stale mentions
      const prevSnap = si > 0 ? sorted[si - 1] : undefined;
      const prevCharMap = new Map(
        (prevSnap?.result.characters ?? []).map((c) => [c.name, c]),
      );

      const interactions = snap.result.characters
        .filter((c) => {
          if (matchesCharacter(c)) return false;
          if (!mentionedIn(ch.recentEvents, c)) return false;
          // Newly mentioned — wasn't in previous recentEvents
          if (!prevEvents || !mentionedIn(prevEvents, c)) return true;
          // Previously mentioned but their own state changed — still active
          const prev = prevCharMap.get(c.name);
          return !prev || prev.lastSeen !== c.lastSeen || prev.recentEvents !== c.recentEvents;
        })
        .map((c) => c.name);
      entries.push({
        chapterIndex: snap.index,
        chapterTitle: chapterTitles?.[snap.index] ?? `Chapter ${snap.index + 1}`,
        recentEvents: ch.recentEvents,
        location: ch.currentLocation || undefined,
        before: ch.stops?.slice(0, -1) ?? [],
        interactions,
      });
    }
    return entries.reverse();
  })();

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') { if (mode !== 'view') setMode('view'); else onClose(); } }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, mode]);

  // ── Save helpers ──

  function handleSaveEdit() {
    if (!currentResult || !onResultEdit) return;
    const updated = draftToChar(draft, character);
    const oldName = character.name;
    const newName = updated.name;

    // Auto-merge: if newName matches another character's primary name, merge instead of rename
    if (oldName !== newName) {
      const target = currentResult.characters.find(
        (c) => c.name !== oldName && c.name.toLowerCase() === newName.toLowerCase().trim(),
      );
      if (target) {
        const transform = mergeCharacters(target.name, oldName);
        onResultEdit(transform(currentResult), transform);
        onClose();
        return;
      }
    }

    const nameMap = new Map<string, string>();
    if (oldName !== newName) nameMap.set(oldName.toLowerCase(), newName);

    const characters = currentResult.characters.map((c) => {
      if (c.name === oldName) return updated;
      // Update relationships referencing old name
      if (nameMap.size > 0 && c.relationships?.length) {
        return {
          ...c,
          relationships: c.relationships.map((r) => ({
            ...r,
            character: nameMap.get(r.character.toLowerCase()) ?? r.character,
          })),
        };
      }
      return c;
    });
    const arcs = nameMap.size > 0 ? updateArcReferences(currentResult.arcs, nameMap) : currentResult.arcs;

    const propagate = oldName !== newName ? renameCharacter(oldName, newName) : undefined;
    onResultEdit({ ...currentResult, characters, arcs }, propagate);
    onClose();
  }

  function handleMerge(targetName: string) {
    if (!currentResult || !onResultEdit) return;
    const idxA = currentResult.characters.findIndex((c) => c.name === character.name);
    const idxB = currentResult.characters.findIndex((c) => c.name === targetName);
    if (idxA < 0 || idxB < 0) return;
    const charB = currentResult.characters[idxB];

    const mergeGroup = {
      primary: idxA,
      absorb: [idxB],
      reason: 'Manual merge',
      combinedAliases: [...(character.aliases ?? []), charB.name, ...(charB.aliases ?? [])],
    };
    const { characters, nameMap } = applyCharacterReconciliation(
      currentResult.characters, { mergeGroups: [mergeGroup], splits: [] },
    );
    const arcs = updateArcReferences(currentResult.arcs, nameMap);
    onResultEdit({ ...currentResult, characters, arcs }, mergeCharacters(character.name, targetName));
    onClose();
  }

  function handleSplit() {
    if (!currentResult || !onResultEdit) return;
    const idx = currentResult.characters.findIndex((c) => c.name === character.name);
    if (idx < 0) return;

    const split = {
      sourceIndex: idx,
      reason: 'Manual split',
      newEntries: [
        { name: splitA.name.trim(), aliases: splitA.aliases.split(',').map((s) => s.trim()).filter(Boolean), description: splitA.description.trim() },
        { name: splitB.name.trim(), aliases: splitB.aliases.split(',').map((s) => s.trim()).filter(Boolean), description: splitB.description.trim() },
      ],
    };
    const { characters } = applyCharacterReconciliation(
      currentResult.characters, { mergeGroups: [], splits: [split] },
    );
    onResultEdit({ ...currentResult, characters }, splitCharacter(character.name, splitA.name.trim(), splitB.name.trim()));
    onClose();
  }

  function handleDelete() {
    if (!currentResult || !onResultEdit) return;
    const name = character.name;
    const characters = currentResult.characters
      .filter((c) => c.name !== name)
      .map((c) => ({
        ...c,
        relationships: (c.relationships ?? []).filter((r) => r.character !== name),
      }));
    const arcs = (currentResult.arcs ?? []).map((a) => ({
      ...a,
      characters: a.characters.filter((n) => n !== name),
    }));
    onResultEdit({ ...currentResult, characters, arcs }, deleteCharacter(character.name));
    onClose();
  }

  // ── Render helpers ──

  function renderEditForm() {
    return (
      <div className="space-y-4">
        <div>
          <label className="text-xs font-semibold text-ink-dim">Name</label>
          <input
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className="mt-1 w-full text-sm px-3 py-1.5 rounded-lg border bg-transparent outline-none border-border text-ink focus:border-rust"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-ink-dim">Aliases (comma-separated)</label>
          <input
            value={draft.aliases}
            onChange={(e) => setDraft({ ...draft, aliases: e.target.value })}
            className="mt-1 w-full text-sm px-3 py-1.5 rounded-lg border bg-transparent outline-none border-border text-ink focus:border-rust"
          />
        </div>
        <div className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-ink-dim">Importance</label>
            <div className="flex gap-1 mt-1">
              {(['main', 'secondary', 'minor'] as const).map((val) => (
                <button
                  key={val}
                  onClick={() => setDraft({ ...draft, importance: val })}
                  className={`flex-1 text-xs py-1.5 rounded-lg border font-medium transition-colors ${
                    draft.importance === val
                      ? 'bg-rust/20 text-rust border-rust/40'
                      : 'border-border text-ink-dim hover:text-ink'
                  }`}
                >
                  {val.charAt(0).toUpperCase() + val.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div className="flex-1">
            <label className="text-xs font-semibold text-ink-dim">Status</label>
            <div className="flex gap-1 mt-1">
              {(['alive', 'dead', 'unknown', 'uncertain'] as const).map((val) => (
                <button
                  key={val}
                  onClick={() => setDraft({ ...draft, status: val })}
                  className={`flex-1 text-[11px] py-1.5 rounded-lg border font-medium transition-colors ${
                    draft.status === val
                      ? 'bg-rust/20 text-rust border-rust/40'
                      : 'border-border text-ink-dim hover:text-ink'
                  }`}
                >
                  {val.charAt(0).toUpperCase() + val.slice(1)}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div>
          <label className="text-xs font-semibold text-ink-dim">Current Location</label>
          <input
            value={draft.currentLocation}
            onChange={(e) => setDraft({ ...draft, currentLocation: e.target.value })}
            className="mt-1 w-full text-sm px-3 py-1.5 rounded-lg border bg-transparent outline-none border-border text-ink focus:border-rust"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-ink-dim">Description</label>
          <textarea
            value={draft.description}
            onChange={(e) => setDraft({ ...draft, description: e.target.value })}
            rows={3}
            className="mt-1 w-full text-sm px-3 py-1.5 rounded-lg border bg-transparent outline-none border-border text-ink focus:border-rust resize-none"
          />
        </div>
        <div>
          <label className="text-xs font-semibold text-ink-dim">Recent Events</label>
          <textarea
            value={draft.recentEvents}
            onChange={(e) => setDraft({ ...draft, recentEvents: e.target.value })}
            rows={2}
            className="mt-1 w-full text-sm px-3 py-1.5 rounded-lg border bg-transparent outline-none border-border text-ink focus:border-rust resize-none"
          />
        </div>
        {/* Relationships */}
        <div>
          <div className="flex items-center justify-between">
            <label className="text-xs font-semibold text-ink-dim">Relationships</label>
            <button
              onClick={() => setDraft({ ...draft, relationships: [...draft.relationships, { character: '', relationship: '' }] })}
              className="text-[11px] text-rust hover:text-rust font-medium"
            >
              + Add
            </button>
          </div>
          <div className="mt-1 space-y-1.5">
            {draft.relationships.map((rel, i) => (
              <div key={i} className="flex gap-1.5 items-center">
                <input
                  value={rel.character}
                  onChange={(e) => {
                    const rels = [...draft.relationships];
                    rels[i] = { ...rels[i], character: e.target.value };
                    setDraft({ ...draft, relationships: rels });
                  }}
                  placeholder="Character"
                  className="flex-1 text-xs px-2 py-1 rounded-md border bg-transparent outline-none border-border text-ink focus:border-rust"
                />
                <input
                  value={rel.relationship}
                  onChange={(e) => {
                    const rels = [...draft.relationships];
                    rels[i] = { ...rels[i], relationship: e.target.value };
                    setDraft({ ...draft, relationships: rels });
                  }}
                  placeholder="Relationship"
                  className="flex-1 text-xs px-2 py-1 rounded-md border bg-transparent outline-none border-border text-ink focus:border-rust"
                />
                <button
                  onClick={() => setDraft({ ...draft, relationships: draft.relationships.filter((_, j) => j !== i) })}
                  className="flex h-11 w-11 items-center justify-center text-ink-dim hover:text-danger text-xs flex-shrink-0"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </div>
        {/* Action buttons */}
        <div className="flex gap-2 pt-2">
          <button onClick={handleSaveEdit} className="flex-1 text-xs py-2 rounded-lg bg-rust text-white font-semibold hover:bg-rust/90 transition-colors">
            Save
          </button>
          <button onClick={() => { setDraft(charToDraft(character)); setMode('view'); }} className="flex-1 text-xs py-2 rounded-lg border border-border text-ink-soft hover:text-ink transition-colors">
            Cancel
          </button>
        </div>
        {/* Merge / Split / Delete row */}
        <div className="flex gap-2 border-t border-border pt-3">
          <button onClick={() => setMode('merge')} className="text-[11px] px-2.5 py-1 rounded-lg border border-border text-ink-soft hover:text-rust hover:border-rust/40 transition-colors">
            Merge with...
          </button>
          <button onClick={() => { setSplitA(charToDraft(character)); setSplitB(charToDraft(character)); setMode('split'); }} className="text-[11px] px-2.5 py-1 rounded-lg border border-border text-ink-soft hover:text-teal hover:border-teal/40 transition-colors">
            Split into two...
          </button>
          <button onClick={() => setMode('delete')} className="ml-auto text-[11px] px-2.5 py-1 rounded-lg border border-danger/30 text-danger hover:bg-danger/10 transition-colors">
            Delete
          </button>
        </div>
      </div>
    );
  }

  function renderSplitForm() {
    const renderHalf = (label: string, d: DraftCharacter, setD: (d: DraftCharacter) => void) => (
      <div className="flex-1 space-y-2">
        <p className="text-xs font-semibold text-ink-dim">{label}</p>
        <input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Name" className="w-full text-xs px-2 py-1 rounded-md border bg-transparent outline-none border-border text-ink" />
        <input value={d.aliases} onChange={(e) => setD({ ...d, aliases: e.target.value })} placeholder="Aliases" className="w-full text-xs px-2 py-1 rounded-md border bg-transparent outline-none border-border text-ink" />
        <textarea value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} placeholder="Description" rows={3} className="w-full text-xs px-2 py-1 rounded-md border bg-transparent outline-none border-border text-ink resize-none" />
      </div>
    );

    const canConfirm = splitA.name.trim() && splitB.name.trim() && splitA.name.trim() !== splitB.name.trim();

    return (
      <div className="space-y-4">
        <p className="text-xs text-ink-dim">Split <strong className="text-ink">{character.name}</strong> into two separate characters. Edit each side, then confirm.</p>
        <div className="flex gap-3">
          {renderHalf('Character A', splitA, setSplitA)}
          <div className="w-px bg-paper flex-shrink-0" />
          {renderHalf('Character B', splitB, setSplitB)}
        </div>
        <div className="flex gap-2">
          <button onClick={handleSplit} disabled={!canConfirm} className="flex-1 text-xs py-2 rounded-lg bg-teal text-white font-semibold hover:bg-teal transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
            Split
          </button>
          <button onClick={() => setMode('edit')} className="flex-1 text-xs py-2 rounded-lg border border-border text-ink-soft hover:text-ink transition-colors">
            Cancel
          </button>
        </div>
      </div>
    );
  }

  function renderDeleteConfirm() {
    return (
      <div className="space-y-4 text-center py-4">
        <p className="text-sm text-ink">
          Delete <strong>{character.name}</strong>? This cannot be undone.
        </p>
        <p className="text-xs text-ink-dim">
          References to this character will be removed from other characters&apos; relationships and arc character lists.
        </p>
        <div className="flex gap-2 justify-center">
          <button onClick={handleDelete} className="text-xs px-4 py-2 rounded-lg bg-danger text-white font-semibold hover:bg-danger transition-colors">
            Confirm Delete
          </button>
          <button onClick={() => setMode('edit')} className="text-xs px-4 py-2 rounded-lg border border-border text-ink-soft hover:text-ink transition-colors">
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <>
      {mode === 'merge' && currentResult && (
        <EntityPicker
          items={currentResult.characters
            .filter((c) => c.name !== character.name)
            .map((c) => ({ name: c.name, aliases: c.aliases, description: c.description }))}
          label={`Merge "${character.name}" with...`}
          onSelect={handleMerge}
          onClose={() => setMode('edit')}
        />
      )}
      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
        onClick={mode === 'view' ? onClose : undefined}
      >
        {/* Backdrop */}
        <div className="absolute inset-0 bg-black/50" onClick={mode !== 'view' ? () => setMode('view') : undefined} />

        {/* Panel */}
        <div
          className="relative z-10 w-full max-w-lg max-h-[85vh] max-h-[85dvh] flex flex-col bg-paper-raised rounded-2xl border border-border shadow-2xl "
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex-shrink-0 p-5 border-b border-border pb-0">
            <div className="flex items-start gap-4">
              <Face name={character.name} size={52} dead={character.status === 'dead'} />
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-semibold text-ink leading-tight">{character.name}</h2>
                    {otherNames(character.name, character.aliases).length > 0 && (
                      <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-dim">{otherNames(character.name, character.aliases).join(', ')}</p>
                    )}
                  </div>
                  <div className="flex items-center">
                    {canEdit && mode === 'view' && (
                      <button
                        onClick={() => { setDraft(charToDraft(character)); setMode('edit'); setTab('overview'); }}
                        className="-mt-2 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-paper-dark"
                        title="Edit character"
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>
                      </button>
                    )}
                    <button
                      onClick={mode !== 'view' ? () => setMode('view') : onClose}
                      className="-mr-2 -mt-2 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-ink-soft transition-colors hover:bg-paper-dark"
                      aria-label="Close"
                    >
                      ✕
                    </button>
                  </div>
                </div>
                {mode === 'view' && (
                  <div className="mt-2 flex items-center gap-3">
                    <span className="text-xs text-ink-soft">{IMPORTANCE_LABEL[character.importance] ?? 'Minor'} character</span>
                    <StatusBadge status={character.status} />
                  </div>
                )}
              </div>
            </div>

            {/* Tabs — only show in view mode */}
            {mode === 'view' && (
              <div className="flex gap-1 mt-5">
                {([
                  { key: 'overview', label: 'Overview' },
                  ...(timeline.length > 0 ? [{ key: 'timeline', label: `Timeline (${timeline.length})` }] : []),
                ] as const).map(({ key, label }) => (
                  <button
                    key={key}
                    onClick={() => setTab(key as 'overview' | 'timeline')}
                    className={`px-3 py-2.5 text-[13px] font-medium border-b-2 transition-colors -mb-px ${
                      tab === key
                        ? 'border-rust text-ink'
                        : 'border-transparent text-ink-soft hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            {mode !== 'view' && (
              <div className="mt-3 mb-0">
                <span className="text-xs font-semibold text-rust">
                  {mode === 'edit' ? 'Editing' : mode === 'split' ? 'Split' : mode === 'delete' ? 'Delete' : 'Merge'}
                </span>
              </div>
            )}
          </div>

          <div className="flex-1 overflow-y-auto min-h-0 p-5 space-y-5">
            {mode === 'edit' && renderEditForm()}
            {mode === 'split' && renderSplitForm()}
            {mode === 'delete' && renderDeleteConfirm()}

            {mode === 'view' && tab === 'overview' && (
              <>
                {character.description && (
                  <section>
                    <p className="text-xs font-semibold text-ink-dim mb-1.5">About</p>
                    <p className="text-sm text-ink leading-relaxed">{character.description}</p>
                  </section>
                )}
                <section className="grid grid-cols-2 gap-3">
                  <div className="p-3 bg-paper/50 rounded-lg border border-border">
                    <p className="text-[11px] font-semibold text-ink-dim mb-1">Current location</p>
                    {character.currentLocation && character.currentLocation !== 'Unknown' && onEntityClick ? (
                      <button
                        onClick={() => onEntityClick('location', character.currentLocation)}
                        className="min-h-10 text-sm text-ink hover:text-teal hover:underline transition-colors text-left"
                      >
                        {character.currentLocation}
                      </button>
                    ) : (
                      <p className="text-sm text-ink">{character.currentLocation || 'Unknown'}</p>
                    )}
                  </div>
                  <div className="p-3 bg-paper/50 rounded-lg border border-border">
                    <p className="text-[11px] font-semibold text-ink-dim mb-1">Last seen</p>
                    {(() => {
                      const idx = chapterTitles?.findIndex((t) => t === character.lastSeen);
                      return idx != null && idx >= 0 && onChapterJump ? (
                        <button
                          onClick={() => onChapterJump(idx)}
                          className="min-h-10 text-sm text-ink hover:text-teal hover:underline transition-colors text-left"
                        >
                          {normalizeTitle(character.lastSeen)}
                        </button>
                      ) : (
                        <p className="text-sm text-ink">{character.lastSeen ? normalizeTitle(character.lastSeen) : '—'}</p>
                      );
                    })()}
                  </div>
                </section>
                {character.recentEvents && (
                  <section>
                    <p className="text-xs font-semibold text-ink-dim mb-1.5">Recent events</p>
                    <div className="p-3 bg-rust/5 border border-rust/10 rounded-lg">
                      <p className="text-sm text-ink leading-relaxed">{character.recentEvents}</p>
                    </div>
                  </section>
                )}
                {character.relationships?.length > 0 && (
                  <section>
                    <p className="text-xs font-semibold text-ink-dim mb-2">
                      Relationships ({character.relationships.length})
                    </p>
                    <ul className="space-y-2">
                      {character.relationships.map((rel, i) => (
                        <li key={i} className="flex items-start gap-3">
                          <Face name={rel.character} size={30} />
                          <div className="flex-1 min-w-0 pt-0.5">
                            <button
                              onClick={(e) => { e.stopPropagation(); onEntityClick?.('character', rel.character); }}
                              className={`min-h-10 text-sm font-medium text-ink ${onEntityClick ? 'text-left hover:underline cursor-pointer' : ''}`}
                              disabled={!onEntityClick}
                            >{rel.character}</button>
                            <span className="text-sm text-ink-dim"> — {rel.relationship}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            )}

            {mode === 'view' && tab === 'timeline' && (
              <section>
                <p className="text-xs font-semibold text-ink-dim mb-4">
                  Event history · newest first
                </p>
                {timeline.length === 0 ? (
                  <p className="text-sm text-ink-dim text-center py-6">No history yet — analyze more chapters to build a timeline.</p>
                ) : (
                  <ol className="relative border-l border-border space-y-0">
                    {timeline.map((entry, i) => (
                      <li key={i} className="pl-5 pb-6 last:pb-0 relative">
                        <span className="absolute -left-[4.5px] top-1.5 w-2 h-2 rounded-full bg-paper-dark border border-border" />
                        <p className="text-[11px] font-semibold text-ink-dim mb-1">
                          {normalizeTitle(entry.chapterTitle)}
                        </p>
                        {entry.location && entry.location !== 'Unknown' && (
                          <p className="mb-1 text-[13px] text-ink-soft">{entry.before.length ? `${entry.before.join(' → ')} → ` : 'At '}<button
                            onClick={(e) => { e.stopPropagation(); onEntityClick?.('location', entry.location!); }}
                            className={onEntityClick ? 'min-h-10 text-left hover:underline cursor-pointer' : ''}
                            disabled={!onEntityClick}
                          >{entry.location}</button></p>
                        )}
                        {entry.interactions.length > 0 && (
                          <div className="flex flex-wrap gap-1 mb-2">
                            {entry.interactions.map((name) => (
                              <button
                                key={name}
                                onClick={(e) => { e.stopPropagation(); onEntityClick?.('character', name); }}
                                className={`min-h-10 inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-md font-medium bg-paper-dark text-ink ${onEntityClick ? 'hover:brightness-125 transition-all cursor-pointer' : ''}`}
                                disabled={!onEntityClick}
                              >
                                {name}
                              </button>
                            ))}
                          </div>
                        )}
                        <p className="text-sm text-ink leading-relaxed">{entry.recentEvents}</p>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
