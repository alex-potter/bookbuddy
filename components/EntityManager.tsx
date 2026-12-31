'use client';

import { useState, useRef, useEffect } from 'react';
import type { AnalysisResult, Snapshot } from '@/types';
import type { SnapshotTransform } from '@/lib/propagate-edit';
import { mergeCharacters, splitCharacter, deleteCharacter, mergeLocations, splitLocation, deleteLocation, mergeArcs, splitArc, deleteArc } from '@/lib/propagate-edit';
import { aggregateEntities } from '@/lib/aggregate-entities';
import type { AggregatedCharacter, AggregatedLocation, AggregatedArc } from '@/lib/aggregate-entities';
import { findStringDuplicates } from '@/lib/reconcile';
import type { ReconcileProposals } from '@/lib/reconcile';
import CharacterModal from './CharacterModal';
import LocationModal from './LocationModal';
import NarrativeArcModal from './NarrativeArcModal';
import EntityPicker from './EntityPicker';
import Face from './ui/Face';
import { otherNames } from '@/lib/names';
import { shortTitle } from '@/lib/normalize-title';


type EntityTab = 'characters' | 'locations' | 'arcs';

interface Props {
  snapshots: Snapshot[];
  currentResult: AnalysisResult;
  chapterTitles: string[];
  onResultEdit: (result: AnalysisResult, propagate?: SnapshotTransform) => void;
  aggregated?: { characters: AggregatedCharacter[]; locations: AggregatedLocation[]; arcs: AggregatedArc[] };
  bookTitle: string;
  bookAuthor: string;
  currentChapterIndex?: number;
}

interface RowInfo { name: string; note: string; isCurrent: boolean; first: number; face?: boolean; dead?: boolean }

function composeTransforms(fns: SnapshotTransform[]): SnapshotTransform {
  return (r) => fns.reduce((acc, fn) => fn(acc), r);
}

export default function EntityManager({ snapshots, currentResult, chapterTitles, onResultEdit, aggregated: aggregatedProp, bookTitle, bookAuthor, currentChapterIndex }: Props) {
  const [entityTab, setEntityTab] = useState<EntityTab>('characters');
  const [search, setSearch] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [selectedEntity, setSelectedEntity] = useState<string | null>(null);
  const [expandedHistorical, setExpandedHistorical] = useState<string | null>(null);
  const [mergeTarget, setMergeTarget] = useState<{ name: string; type: EntityTab } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [batchMergeOpen, setBatchMergeOpen] = useState(false);

  // AI proposal review state
  const [proposals, setProposals] = useState<ReconcileProposals | null>(null);
  const [proposalStatus, setProposalStatus] = useState<'idle' | 'loading' | 'reviewing' | 'error'>('idle');
  const [proposalError, setProposalError] = useState<string | null>(null);
  const [acceptedIds, setAcceptedIds] = useState<Set<string>>(new Set());
  const [rejectedIds, setRejectedIds] = useState<Set<string>>(new Set());

  // AI progress tracking
  const [evalProgress, setEvalProgress] = useState<{
    phase: string; entityCount?: number; entityType?: string;
    startTime: number; elapsed: number;
  } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const handleEntityClick = (type: 'character' | 'location' | 'arc', name: string) => {
    const tabMap = { character: 'characters', location: 'locations', arc: 'arcs' } as const;
    setEntityTab(tabMap[type]);
    setSelectedEntity(name);
  };

  const aggregated = aggregatedProp ?? aggregateEntities(snapshots, currentResult);

  const q = search.toLowerCase().trim();

  function matchesSearch(name: string, aliases?: string[]): boolean {
    if (!q) return true;
    if (name.toLowerCase().includes(q)) return true;
    return (aliases ?? []).some((a) => a.toLowerCase().includes(q));
  }

  // Filter helpers
  const filteredChars = aggregated.characters.filter((e) => {
    return matchesSearch(e.character.name, e.character.aliases);
  });
  const filteredLocs = aggregated.locations.filter((e) => {
    return matchesSearch(e.location.name, e.location.aliases);
  });
  const filteredArcs = aggregated.arcs.filter((e) => {
    return matchesSearch(e.arc.name);
  });

  // Counts
  const counts = {
    characters: { total: filteredChars.length, current: filteredChars.filter((e) => e.isCurrent).length },
    locations: { total: filteredLocs.length, current: filteredLocs.filter((e) => e.isCurrent).length },
    arcs: { total: filteredArcs.length, current: filteredArcs.filter((e) => e.isCurrent).length },
  };

  function handleHistoricalMerge(name: string, targetName: string) {
    let transform: SnapshotTransform;
    if (entityTab === 'characters') {
      transform = mergeCharacters(targetName, name);
    } else if (entityTab === 'locations') {
      transform = mergeLocations(targetName, name);
    } else {
      transform = mergeArcs(targetName, name);
    }
    onResultEdit(transform(currentResult), transform);
    setExpandedHistorical(null);
    setMergeTarget(null);
  }

  function handleHistoricalDelete(name: string) {
    if (!confirm(`Delete “${name}” from every chapter?`)) return;
    let transform: SnapshotTransform;
    if (entityTab === 'characters') {
      transform = deleteCharacter(name);
    } else if (entityTab === 'locations') {
      transform = deleteLocation(name);
    } else {
      transform = deleteArc(name);
    }
    onResultEdit(transform(currentResult), transform);
    setExpandedHistorical(null);
  }

  function toggleSelect(name: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function handleBatchMerge(targetName: string) {
    const transforms = [...selected].map(name => {
      if (entityTab === 'characters') return mergeCharacters(targetName, name);
      if (entityTab === 'locations') return mergeLocations(targetName, name);
      return mergeArcs(targetName, name);
    });
    const composed = composeTransforms(transforms);
    onResultEdit(composed(currentResult), composed);
    setSelected(new Set());
    setBatchMergeOpen(false);
  }

  function handleBatchDelete() {
    if (!confirm(`Delete ${selected.size} from every chapter?`)) return;
    const transforms = [...selected].map(name => {
      if (entityTab === 'characters') return deleteCharacter(name);
      if (entityTab === 'locations') return deleteLocation(name);
      return deleteArc(name);
    });
    const composed = composeTransforms(transforms);
    onResultEdit(composed(currentResult), composed);
    setSelected(new Set());
  }

  // ── AI Evaluate ──────────────────────────────────────────────────────────
  async function evaluateEntities(type: EntityTab) {
    const ac = new AbortController();
    abortRef.current = ac;
    setProposalStatus('loading');
    setProposalError(null);
    const startTime = Date.now();
    setEvalProgress({ phase: 'preparing', startTime, elapsed: 0 });
    timerRef.current = setInterval(() => {
      setEvalProgress((prev) => prev ? { ...prev, elapsed: Math.floor((Date.now() - prev.startTime) / 1000) } : null);
    }, 1000);

    try {
      const entityCount = (currentResult[type] ?? []).length;
      setEvalProgress((prev) => prev ? { ...prev, phase: 'calling_ai', entityCount, entityType: type } : null);
      const { reconcileProposeClient } = await import('@/lib/ai-client');
      const proposals = await reconcileProposeClient(
        type, currentResult, bookTitle, bookAuthor,
        currentResult.summary ?? undefined,
      );
      if (ac.signal.aborted) return;
      setProposals(proposals);
      setAcceptedIds(new Set());
      setRejectedIds(new Set());
      setProposalStatus('reviewing');
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        setProposalStatus('idle');
      } else {
        setProposalError(err instanceof Error ? err.message : 'Unknown error');
        setProposalStatus('error');
      }
    } finally {
      if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
      abortRef.current = null;
      setEvalProgress(null);
    }
  }

  function clearProposals() {
    abortRef.current?.abort();
    setProposals(null);
    setProposalStatus('idle');
    setProposalError(null);
    setAcceptedIds(new Set());
    setRejectedIds(new Set());
  }

  function quickScan(type: EntityTab) {
    const entities = type === 'characters'
      ? currentResult.characters
      : type === 'locations'
        ? currentResult.locations ?? []
        : (currentResult.arcs ?? []).map((a) => ({ name: a.name }));
    const result = findStringDuplicates(entities, type);
    setProposals(result);
    setAcceptedIds(new Set());
    setRejectedIds(new Set());
    setProposalStatus('reviewing');
  }

  function cancelEvaluate() {
    abortRef.current?.abort();
  }

  function removeAbsorbedName(proposalId: string, nameToRemove: string) {
    setProposals((prev) => {
      if (!prev) return prev;
      const updated = prev.merges.map((m) => {
        if (m.id !== proposalId) return m;
        return {
          ...m,
          absorbedNames: m.absorbedNames.filter((n) => n !== nameToRemove),
          combinedAliases: (m.combinedAliases ?? []).filter((a) => a.toLowerCase() !== nameToRemove.toLowerCase()),
        };
      });
      const remaining = updated.filter((m) => m.absorbedNames.length > 0);
      const droppedIds = prev.merges.filter((m) => m.id === proposalId && updated.find((u) => u.id === m.id)!.absorbedNames.length === 0).map((m) => m.id);
      if (droppedIds.length > 0) {
        setAcceptedIds((s) => { const next = new Set(s); droppedIds.forEach((id) => next.delete(id)); return next; });
        setRejectedIds((s) => { const next = new Set(s); droppedIds.forEach((id) => next.delete(id)); return next; });
      }
      return { ...prev, merges: remaining };
    });
  }

  function promoteToPrimary(proposalId: string, nameToPromote: string) {
    setProposals((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        merges: prev.merges.map((m) => {
          if (m.id !== proposalId) return m;
          const oldPrimary = m.primaryName;
          return {
            ...m,
            primaryName: nameToPromote,
            absorbedNames: m.absorbedNames.filter((n) => n !== nameToPromote).concat(oldPrimary),
            combinedAliases: m.combinedAliases
              .filter((a) => a.toLowerCase() !== nameToPromote.toLowerCase())
              .concat(
                m.combinedAliases.some((a) => a.toLowerCase() === oldPrimary.toLowerCase()) ? [] : [oldPrimary]
              ),
          };
        }),
      };
    });
  }

  function toggleAccept(id: string) {
    setAcceptedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setRejectedIds((prev) => { const next = new Set(prev); next.delete(id); return next; });
  }

  function toggleReject(id: string) {
    setRejectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setAcceptedIds((prev) => { const next = new Set(prev); next.delete(id); return next; });
  }

  function applyAccepted() {
    if (!proposals) return;

    const acceptedMerges = proposals.merges.filter((m) => acceptedIds.has(m.id));
    const acceptedSplits = proposals.splits.filter((s) => acceptedIds.has(s.id));
    if (acceptedMerges.length === 0 && acceptedSplits.length === 0) return;

    const transforms: SnapshotTransform[] = [];
    const type = proposals.entityType;

    // Splits first (so split entities exist before merges reference them)
    for (const sp of acceptedSplits) {
      if (type === 'characters') transforms.push(splitCharacter(sp.sourceName, sp.newNames[0], sp.newNames[1]));
      else if (type === 'locations') transforms.push(splitLocation(sp.sourceName, sp.newNames[0], sp.newNames[1]));
      else transforms.push(splitArc(sp.sourceName, sp.newNames[0], sp.newNames[1]));
    }

    // Then merges (one transform per absorbed name)
    for (const mg of acceptedMerges) {
      for (const absorbed of mg.absorbedNames) {
        if (type === 'characters') transforms.push(mergeCharacters(mg.primaryName, absorbed));
        else if (type === 'locations') transforms.push(mergeLocations(mg.primaryName, absorbed));
        else transforms.push(mergeArcs(mg.primaryName, absorbed));
      }
    }

    const composed = composeTransforms(transforms);
    let patchedResult = composed(currentResult);

    // Enrich split entries with LLM-suggested descriptions/aliases/summaries
    for (const sp of acceptedSplits) {
      for (const entry of sp.newEntries) {
        if (type === 'characters') {
          patchedResult = {
            ...patchedResult,
            characters: patchedResult.characters.map((c) =>
              c.name === entry.name ? {
                ...c,
                ...(entry.aliases?.length ? { aliases: entry.aliases } : {}),
                ...(entry.description ? { description: entry.description } : {}),
              } : c,
            ),
          };
        } else if (type === 'locations') {
          patchedResult = {
            ...patchedResult,
            locations: patchedResult.locations?.map((l) =>
              l.name === entry.name ? {
                ...l,
                ...(entry.aliases?.length ? { aliases: entry.aliases } : {}),
                ...(entry.description ? { description: entry.description } : {}),
              } : l,
            ),
          };
        } else {
          patchedResult = {
            ...patchedResult,
            arcs: patchedResult.arcs?.map((a) =>
              a.name === entry.name ? {
                ...a,
                ...(entry.summary ? { summary: entry.summary } : {}),
              } : a,
            ),
          };
        }
      }
    }

    // Enrich merged entities with LLM-suggested combinedAliases
    for (const mg of acceptedMerges) {
      if (!mg.combinedAliases.length) continue;
      if (type === 'characters') {
        patchedResult = {
          ...patchedResult,
          characters: patchedResult.characters.map((c) =>
            c.name === mg.primaryName ? {
              ...c,
              aliases: [...new Set([
                ...c.aliases,
                ...mg.combinedAliases,
              ].map(s => s.trim()).filter(s => s && s.toLowerCase() !== c.name.toLowerCase()))],
            } : c,
          ),
        };
      } else if (type === 'locations') {
        patchedResult = {
          ...patchedResult,
          locations: patchedResult.locations?.map((l) =>
            l.name === mg.primaryName ? {
              ...l,
              aliases: (() => {
                const all = new Set([
                  ...(l.aliases ?? []),
                  ...mg.combinedAliases,
                ].map(s => s.trim()).filter(s => s && s.toLowerCase() !== l.name.toLowerCase()));
                return all.size > 0 ? [...all] : undefined;
              })(),
            } : l,
          ),
        };
      }
      // Arcs have no aliases — nothing to patch
    }


    onResultEdit(patchedResult, composed);
    clearProposals();
  }

  const acceptedCount = acceptedIds.size;

  // Current entities for merge picker
  const currentPickerItems = entityTab === 'characters'
    ? currentResult.characters.map((c) => ({ name: c.name, aliases: c.aliases, description: c.description }))
    : entityTab === 'locations'
      ? (currentResult.locations ?? []).map((l) => ({ name: l.name, aliases: l.aliases, description: l.description }))
      : (currentResult.arcs ?? []).map((a) => ({ name: a.name, description: a.summary }));

  const kinds = { characters: 'People', locations: 'Places', arcs: 'Storylines' } as const;
  const isBusy = proposalStatus === 'loading' || proposalStatus === 'reviewing';
  const button = 'min-h-11 rounded-xl border border-border px-3 text-[13px] text-ink disabled:opacity-40';
  const rows: RowInfo[] = entityTab === 'characters'
    ? filteredChars.map((e) => ({ name: e.character.name, note: [otherNames(e.character.name, e.character.aliases).join(', '), e.character.status === 'dead' ? 'dead' : ''].filter(Boolean).join(' · '), isCurrent: e.isCurrent, face: true, dead: e.character.status === 'dead', first: e.firstSeenIndex }))
    : entityTab === 'locations'
      ? filteredLocs.map((e) => ({ name: e.location.name, note: [e.location.kind, e.location.parentLocation && `in ${e.location.parentLocation}`, otherNames(e.location.name, e.location.aliases).join(', ')].filter(Boolean).join(' · '), isCurrent: e.isCurrent, first: e.firstSeenIndex }))
      : filteredArcs.map((e) => ({ name: e.arc.name, note: e.arc.characters.slice(0, 5).join(', '), isCurrent: e.isCurrent, first: e.firstSeenIndex }));
  const suggestions = proposals ? [...proposals.merges.map((item) => ({ type: 'merge' as const, item })), ...proposals.splits.map((item) => ({ type: 'split' as const, item }))] : [];

  return (
    <div>
      <div role="tablist" className="mb-3 flex rounded-xl border border-border p-1">
        {(['characters', 'locations', 'arcs'] as const).map((t) => (
          <button
            key={t} role="tab" aria-selected={entityTab === t}
            onClick={() => { setEntityTab(t); setExpandedHistorical(null); setSelected(new Set()); setSelecting(false); setBatchMergeOpen(false); clearProposals(); }}
            className={`min-h-11 flex-1 rounded-lg text-sm ${entityTab === t ? 'bg-paper-dark font-semibold text-ink' : 'text-ink-soft'}`}
          >
            {kinds[t]} <span className="text-xs font-normal text-ink-soft">{counts[t].total}</span>
          </button>
        ))}
      </div>

      {proposalStatus === 'loading' ? (
        <div className="mb-3 flex items-center gap-3 rounded-2xl border border-border bg-paper-raised p-3" aria-live="polite">
          <span className="h-5 w-5 flex-shrink-0 animate-spin rounded-full border-2 border-rust border-t-transparent" />
          <p className="min-w-0 flex-1 text-[13px] text-ink">The AI is looking for duplicates…{evalProgress && evalProgress.elapsed > 3 ? ` ${evalProgress.elapsed}s` : ''}</p>
          <button onClick={cancelEvaluate} className={button}>Stop</button>
        </div>
      ) : proposalStatus === 'reviewing' && proposals ? (
        <div className="mb-4 rounded-2xl border border-border bg-paper-raised p-4">
          {suggestions.length === 0 ? (
            <>
              <p className="mb-3 text-sm text-ink">No duplicates found.</p>
              <button onClick={clearProposals} className={`${button} w-full`}>OK</button>
            </>
          ) : (
            <>
              <p className="mb-1 text-sm font-semibold text-ink">Are these the same?</p>
              <p className="mb-3 text-[13px] leading-snug text-ink-soft">Nothing changes until you tap the button at the end.</p>
              <ul className="space-y-3">
                {suggestions.map(({ type, item }) => (
                  <li key={item.id} className="rounded-xl border border-border p-3">
                    <p className="text-[15px] leading-snug text-ink">
                      {type === 'merge'
                        ? <><strong>{item.primaryName}</strong> and {item.absorbedNames.join(', ')}</>
                        : <><strong>{item.sourceName}</strong> may be two: {item.newNames.join(' and ')}</>}
                    </p>
                    {item.reason && <p className="mt-1 text-[13px] leading-snug text-ink-soft">{item.reason}</p>}
                    {type === 'merge' && (
                      <label className="mt-2 flex items-center gap-2 text-[13px] text-ink-soft">Keep the name
                        <select value={item.primaryName} onChange={(e) => promoteToPrimary(item.id, e.target.value)} className="h-11 min-w-0 flex-1 appearance-none truncate rounded-xl border border-border bg-paper px-3 text-base text-ink">
                          {[item.primaryName, ...item.absorbedNames].map((n) => <option key={n}>{n}</option>)}
                        </select>
                      </label>
                    )}
                    {type === 'merge' && item.absorbedNames.length > 1 && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {item.absorbedNames.map((n) => <button key={n} onClick={() => removeAbsorbedName(item.id, n)} className={button}>Not {n}</button>)}
                      </div>
                    )}
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button onClick={() => toggleReject(item.id)} aria-pressed={rejectedIds.has(item.id)} className={`${button} ${rejectedIds.has(item.id) ? 'border-ink-dim bg-paper-dark' : ''}`}>{type === 'merge' ? 'Different' : 'Just one'}</button>
                      <button onClick={() => toggleAccept(item.id)} aria-pressed={acceptedIds.has(item.id)} className={`${button} ${acceptedIds.has(item.id) ? 'border-rust bg-rust/10 font-semibold' : ''}`}>{type === 'merge' ? 'The same' : 'Two'}</button>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button onClick={clearProposals} className={button}>Cancel</button>
                <button onClick={applyAccepted} disabled={acceptedCount === 0} className="min-h-11 rounded-xl bg-rust px-3 text-[13px] font-semibold text-white disabled:opacity-40">{acceptedCount ? `Change ${acceptedCount}` : 'Change'}</button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="mb-3 grid grid-cols-2 gap-2">
          <button onClick={() => quickScan(entityTab)} disabled={isBusy} className={button}>Find similar names</button>
          <button onClick={() => evaluateEntities(entityTab)} disabled={isBusy} className={button}>Ask the AI to check</button>
        </div>
      )}
      {proposalStatus === 'error' && proposalError && <p role="alert" className="mb-3 text-[13px] leading-snug text-danger">{proposalError}</p>}

      <div className="mb-2 flex items-center gap-2">
        <input
          type="search" aria-label="Search" placeholder={`Search ${kinds[entityTab].toLowerCase()}`} value={search} onChange={(e) => setSearch(e.target.value)}
          className="h-11 min-w-0 flex-1 rounded-xl border border-border bg-paper-raised px-3 text-base text-ink placeholder:text-ink-dim"
        />
        <button onClick={() => { setSelecting(!selecting); setSelected(new Set()); }} aria-pressed={selecting} className={`${button} ${selecting ? 'border-rust text-rust' : ''}`}>{selecting ? 'Done' : 'Select'}</button>
      </div>

      <ul>
        {rows.map((r) => (
          <li key={r.name}>
            <button
              onClick={() => (selecting ? toggleSelect(r.name) : r.isCurrent ? setSelectedEntity(r.name) : setExpandedHistorical(expandedHistorical === r.name ? null : r.name))}
              {...(selecting && { role: 'checkbox', 'aria-checked': selected.has(r.name) })}
              className="flex min-h-[56px] w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left"
            >
              {r.face && <Face name={r.name} size={36} dead={r.dead} />}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] text-ink">{r.name}</span>
                <span className="block truncate text-[13px] text-ink-soft">{r.isCurrent ? r.note : `No longer listed · first in ${shortTitle(chapterTitles[r.first] ?? '')}`}</span>
              </span>
              {selecting && <span aria-hidden className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border text-xs ${selected.has(r.name) ? 'border-rust bg-rust text-white' : 'border-border'}`}>{selected.has(r.name) && '✓'}</span>}
            </button>
            {!selecting && expandedHistorical === r.name && (
              <div className="mb-2 grid grid-cols-2 gap-2 px-2">
                <button onClick={() => setMergeTarget({ name: r.name, type: entityTab })} className={button}>Same as…</button>
                <button onClick={() => handleHistoricalDelete(r.name)} className={`${button} text-danger`}>Delete</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {rows.length === 0 && <p className="py-6 text-center text-sm text-ink-soft">Nothing matches that.</p>}

      {selecting && selected.size > 0 && (
        <div className="sticky bottom-0 mt-2 flex items-center gap-2 rounded-2xl border border-border bg-paper-raised p-2 shadow-lg">
          <span className="min-w-0 flex-1 px-2 text-[13px] text-ink-soft">{selected.size} selected</span>
          <button onClick={handleBatchDelete} className={`${button} text-danger`}>Delete</button>
          <button onClick={() => setBatchMergeOpen(true)} className="min-h-11 rounded-xl bg-rust px-4 text-[13px] font-semibold text-white">Same as…</button>
        </div>
      )}

      {/* Entity modals — fall back to aggregated data for historical-only entities */}
      {selectedEntity && entityTab === 'characters' && (() => {
        let char = currentResult.characters.find((c) => c.name === selectedEntity);
        const inCurrent = !!char;
        if (!char) {
          char = aggregated.characters.find((e) => e.character.name === selectedEntity)?.character;
        }
        if (!char) return null;
        return (
          <CharacterModal
            character={char}
            snapshots={snapshots}
            chapterTitles={chapterTitles}
            currentResult={inCurrent ? currentResult : undefined}
            onResultEdit={inCurrent ? onResultEdit : undefined}
            currentChapterIndex={currentChapterIndex}
            onClose={() => setSelectedEntity(null)}
            onEntityClick={handleEntityClick}
          />
        );
      })()}
      {selectedEntity && entityTab === 'locations' && (() => {
        const inCurrent = currentResult.locations?.some((l) => l.name === selectedEntity);
        return (
          <LocationModal
            locationName={selectedEntity}
            snapshots={snapshots}
            chapterTitles={chapterTitles}
            currentResult={inCurrent ? currentResult : undefined}
            onResultEdit={inCurrent ? onResultEdit : undefined}
            currentChapterIndex={currentChapterIndex}
            onClose={() => setSelectedEntity(null)}
            onEntityClick={handleEntityClick}
          />
        );
      })()}
      {selectedEntity && entityTab === 'arcs' && (() => {
        const inCurrent = currentResult.arcs?.some((a) => a.name === selectedEntity);
        return (
          <NarrativeArcModal
            arcName={selectedEntity}
            snapshots={snapshots}
            chapterTitles={chapterTitles}
            currentResult={inCurrent ? currentResult : undefined}
            onResultEdit={inCurrent ? onResultEdit : undefined}
            currentChapterIndex={currentChapterIndex}
            onClose={() => setSelectedEntity(null)}
            onEntityClick={handleEntityClick}
          />
        );
      })()}

      {/* Merge picker for historical entities */}
      {mergeTarget && (
        <EntityPicker
          items={currentPickerItems.filter((i) => i.name !== mergeTarget.name)}
          label={`“${mergeTarget.name}” is the same as…`}
          onSelect={(targetName) => handleHistoricalMerge(mergeTarget.name, targetName)}
          onClose={() => setMergeTarget(null)}
        />
      )}

      {/* Batch merge picker */}
      {batchMergeOpen && (
        <EntityPicker
          items={currentPickerItems.filter((i) => !selected.has(i.name))}
          label="They are the same as…"
          onSelect={handleBatchMerge}
          onClose={() => setBatchMergeOpen(false)}
        />
      )}
    </div>
  );
}
