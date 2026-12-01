'use client';

import React, { useState } from 'react';
import { FileText, LayoutList } from 'lucide-react';
import { ResolvedConflictRecord, Timeline } from '../lib/types';
import { diffTimelines, renderGitText } from '../lib/diff';

interface DiffViewerProps {
  baseTimeline: Timeline;
  variationTimeline: Timeline;
  onSelectClip?: (clipId: string, time: number) => void;
  resolvedConflicts?: ResolvedConflictRecord[];
}

export interface LegacyClipDiff {
  type: 'added' | 'removed' | 'modified' | 'unchanged';
  clip: any;
  baseClip?: any;
  changes?: string[];
}

/**
 * Backward-compatible helper for legacy test suite
 */
export function computeTimelineDiff(base: Timeline, target: Timeline): LegacyClipDiff[] {
  const result = diffTimelines(base, target);
  return result.items.map((item) => {
    const changes: string[] = [];
    if (item.status === 'modified' && item.before && item.after) {
      if (item.before.track !== item.after.track) {
        changes.push(`Track: ${item.before.track} → ${item.after.track}`);
      }
      if (item.before.start !== item.after.start) {
        changes.push(`Start: ${item.before.start}s → ${item.after.start}s`);
      }
      if (item.before.dur !== item.after.dur) {
        changes.push(`Duration: ${item.before.dur}s → ${item.after.dur}s`);
      }
    }

    return {
      type: item.status,
      clip: item.after || item.before,
      baseClip: item.before || undefined,
      changes: changes.length > 0 ? changes : undefined,
    };
  });
}

export function DiffViewer({
  baseTimeline,
  variationTimeline,
  onSelectClip,
  resolvedConflicts = [],
}: DiffViewerProps) {
  const [viewMode, setViewMode] = useState<'cards' | 'git'>('cards');
  const diffResult = diffTimelines(baseTimeline, variationTimeline);
  const gitText = renderGitText(diffResult);

  const changedItems = diffResult.items.filter((item) => item.status !== 'unchanged');
  const totalChanges = changedItems.length;

  const findResolution = (clipId: string, name: string, track: string) =>
    resolvedConflicts.find(
      (r) => r.clipId === clipId || (r.clipName === name && r.track === track)
    );

  // Resolved conflicts whose chosen result matches Main (e.g. "kept Alex's version")
  // still appear in the review diff so the Lead sees the whole story.
  const unmatchedResolved = resolvedConflicts.filter(
    (r) =>
      !changedItems.some(
        (d) =>
          d.clipId === r.clipId ||
          (d.name === r.clipName && (d.after?.track || d.before?.track) === r.track)
      )
  );

  const baseDuration = baseTimeline.clips.reduce((max, c) => Math.max(max, c.start + c.dur), 0);
  const varDuration = variationTimeline.clips.reduce((max, c) => Math.max(max, c.start + c.dur), 0);
  const durationDelta = varDuration - baseDuration;

  let summarySentence = 'No changes';
  if (totalChanges > 0) {
    const changeLabel = `${totalChanges} ${totalChanges === 1 ? 'change' : 'changes'}`;
    if (Math.abs(durationDelta) >= 0.05) {
      summarySentence = `${changeLabel} · ${Math.abs(durationDelta).toFixed(1)}s ${durationDelta < 0 ? 'shorter' : 'longer'} overall`;
    } else {
      summarySentence = changeLabel;
    }
  }

  return (
    <div className="bg-[#161616] border border-[#262626] rounded-xl p-3 text-xs space-y-2.5">
      {/* Compact Header: One-sentence summary + segmented control */}
      <div className="flex flex-col gap-2 pb-2.5 border-b border-[#262626]">
        <p className="text-[13px] leading-snug text-[var(--text-2)] tabular-nums">
          {summarySentence}
        </p>

        {/* View mode toggle - Cards | Git text (28px tall, 8px radius) */}
        <div className="h-[28px] rounded-[8px] grid grid-cols-2 bg-[#121212] p-0.5 border border-[#262626] text-[11px] w-full">
          <button
            type="button"
            onClick={() => setViewMode('cards')}
            className={`h-full rounded-[6px] transition flex items-center justify-center gap-1.5 ${
              viewMode === 'cards'
                ? 'bg-[var(--bg-raised)] text-[var(--text)] font-medium'
                : 'bg-transparent text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            title="Summary Cards View"
          >
            <LayoutList className="w-3 h-3 shrink-0" />
            <span className="truncate">Cards</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('git')}
            className={`h-full rounded-[6px] transition flex items-center justify-center gap-1.5 ${
              viewMode === 'git'
                ? 'bg-[var(--bg-raised)] text-[var(--text)] font-medium'
                : 'bg-transparent text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
            title="Git Text Diff View"
          >
            <FileText className="w-3 h-3 shrink-0" />
            <span className="truncate">Git text</span>
          </button>
        </div>
      </div>

      {/* Mode 1: Cards View */}
      {viewMode === 'cards' && (
        <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
          {changedItems.map((d, idx) => {
              if (d.status === 'added' && d.after) {
                const res = findResolution(d.after.id, d.after.name, d.after.track);
                return (
                  <div
                    key={`diff-${idx}`}
                    onClick={() => onSelectClip?.(d.after!.id, d.after!.start)}
                    className="px-3 py-2.5 rounded-lg bg-[#1c1c1c] border border-[#282828] hover:border-[#3e3e44] hover:bg-[#222222] cursor-pointer transition space-y-1.5 group"
                    title="Click to scroll timeline to this clip and highlight it"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#4b9b74] shrink-0" />
                        <span className="text-[10px] font-medium bg-[#4b9b74]/10 text-[#86cfb0] border border-[#4b9b74]/25 px-1.5 py-0.5 rounded shrink-0">
                          Added
                        </span>
                        <span className="font-medium text-[#f4f4f5] truncate">{d.after.name}</span>
                        <span className="text-[10px] text-[#71717a] font-mono shrink-0">
                          {d.after.track}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-[10px] text-[#a1a1aa] shrink-0">
                        {d.after.start.toFixed(1)}s &middot; {d.after.dur.toFixed(1)}s
                      </span>
                    </div>
                    {res && (
                      <div>
                        <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-[#242424] border border-[#323236] text-[#a1a1aa]">
                          {res.label}
                        </span>
                      </div>
                    )}
                  </div>
                );
              }

              if (d.status === 'removed' && d.before) {
                const res = findResolution(d.before.id, d.before.name, d.before.track);
                return (
                  <div
                    key={`diff-${idx}`}
                    onClick={() => onSelectClip?.(d.before!.id, d.before!.start)}
                    className="px-3 py-2.5 rounded-lg bg-[#1c1c1c] border border-[#282828] hover:border-[#3e3e44] hover:bg-[#222222] cursor-pointer transition space-y-1.5 group"
                    title="Click to scroll timeline to this removed clip's position"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#b85c62] shrink-0" />
                        <span className="text-[10px] font-medium bg-[#b85c62]/10 text-[#dfa2a6] border border-[#b85c62]/25 px-1.5 py-0.5 rounded shrink-0">
                          Removed
                        </span>
                        <span className="font-medium line-through text-[#a1a1aa] truncate">{d.before.name}</span>
                        <span className="text-[10px] text-[#71717a] font-mono shrink-0">
                          {d.before.track}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums text-[10px] text-[#71717a] shrink-0">
                        {d.before.start.toFixed(1)}s &middot; {d.before.dur.toFixed(1)}s
                      </span>
                    </div>
                    {res && (
                      <div>
                        <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-[#242424] border border-[#323236] text-[#a1a1aa]">
                          {res.label}
                        </span>
                      </div>
                    )}
                  </div>
                );
              }

              if (d.status === 'modified' && d.before && d.after) {
                const res = findResolution(d.after.id, d.after.name, d.after.track);
                return (
                  <div
                    key={`diff-${idx}`}
                    onClick={() => onSelectClip?.(d.after!.id, d.after!.start)}
                    className="px-3 py-2.5 rounded-lg bg-[#1c1c1c] border border-[#282828] hover:border-[#3e3e44] hover:bg-[#222222] cursor-pointer transition space-y-1.5 group"
                    title="Click to scroll timeline to this clip and highlight it"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#c49552] shrink-0" />
                        <span className="font-medium text-[#f4f4f5] truncate">{d.after.name}</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#262626] border border-[#323236] text-[#a1a1aa] font-mono shrink-0">
                          {d.after.track}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 text-[10px] font-medium shrink-0">
                        {d.flags.map((flag) => (
                          <span
                            key={flag}
                            className={`px-1.5 py-0.5 rounded capitalize border ${
                              flag === 'retimed'
                                ? 'bg-[#8b7fc7]/10 text-[#beb5eb] border-[#8b7fc7]/25'
                                : 'bg-[#c49552]/10 text-[#dec08f] border-[#c49552]/25'
                            }`}
                          >
                            {flag}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="text-[10px] text-[#a1a1aa] space-y-0.5 pl-0.5">
                      {d.flags.includes('moved') && (
                        <div>Position: <span className="font-mono tabular-nums text-[#d4d4d8]">{d.before.start.toFixed(1)}s &rarr; {d.after.start.toFixed(1)}s</span> {d.before.track !== d.after.track ? `(${d.before.track} → ${d.after.track})` : ''}</div>
                      )}
                      {d.flags.includes('trimmed') && (
                        <div>Duration: <span className="font-mono tabular-nums text-[#d4d4d8]">{d.before.dur.toFixed(1)}s &rarr; {d.after.dur.toFixed(1)}s</span> <span className="text-[#71717a] font-mono tabular-nums">[{d.after.sourceIn.toFixed(1)}s–{d.after.sourceOut.toFixed(1)}s]</span></div>
                      )}
                      {d.flags.includes('retimed') && (
                        <div>Speed: <span className="font-mono tabular-nums text-[#d4d4d8]">{d.before.speed}x &rarr; {d.after.speed}x</span></div>
                      )}
                    </div>

                    {res && (
                      <div>
                        <span className="inline-block text-[10px] px-1.5 py-0.5 rounded bg-[#242424] border border-[#323236] text-[#a1a1aa]">
                          {res.label}
                        </span>
                      </div>
                    )}
                  </div>
                );
              }

              return null;
            })}

          {unmatchedResolved.map((res) => (
            <div
              key={`resolved-${res.conflictId}`}
              className="px-3 py-2.5 rounded-lg bg-[#1c1c1c] border border-[#282828] flex items-center justify-between gap-2"
            >
              <div className="min-w-0 flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-[#71717a] shrink-0" />
                <span className="font-medium text-[#d4d4d8] truncate">{res.clipName}</span>
                <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#262626] border border-[#323236] text-[#a1a1aa] font-mono shrink-0">
                  {res.track}
                </span>
              </div>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#242424] border border-[#323236] text-[#a1a1aa] shrink-0">
                {res.label}
              </span>
            </div>
          ))}

          {totalChanges === 0 && unmatchedResolved.length === 0 && (
            <div className="text-center py-4 text-[#71717a] text-[11px]">
              No differences between base snapshot and variation.
            </div>
          )}
        </div>
      )}

      {/* Mode 2: Git Text Diff */}
      {viewMode === 'git' && (
        <div className="bg-[#121212] border border-[#262626] rounded-lg p-2.5 font-mono text-[11px] overflow-x-auto max-h-60">
          {gitText ? (
            <pre className="text-[#d4d4d8] whitespace-pre leading-relaxed">
              {gitText.split('\n').map((line, i) => {
                const isHeader = line.startsWith('@@');
                const isMinus = line.startsWith('-');
                const isPlus = line.startsWith('+');

                return (
                  <div
                    key={i}
                    className={
                      isHeader
                        ? 'text-[#93b4f5] font-medium py-0.5'
                        : isMinus
                        ? 'text-[#dfa2a6] bg-[#b85c62]/10 -mx-1 px-1 rounded-sm'
                        : isPlus
                        ? 'text-[#86cfb0] bg-[#4b9b74]/10 -mx-1 px-1 rounded-sm'
                        : 'text-[#8e8e8e]'
                    }
                  >
                    {line}
                  </div>
                );
              })}
            </pre>
          ) : (
            <div className="text-[#71717a] text-center py-2">
              Empty diff (no changes)
            </div>
          )}
        </div>
      )}
    </div>
  );
}
