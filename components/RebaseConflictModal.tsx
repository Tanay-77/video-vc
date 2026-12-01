'use client';

import React, { useState, useEffect } from 'react';
import { X, AlertTriangle, Check, Trash2 } from 'lucide-react';
import { ConflictResolutionChoice } from '../lib/types';
import { RebaseConflict } from '../lib/vc';

interface RebaseConflictModalProps {
  isOpen: boolean;
  conflicts: RebaseConflict[];
  leadAuthorName?: string;
  onCancel: () => void;
  onResolve: (choices: Record<string, ConflictResolutionChoice>) => void;
}

export function RebaseConflictModal({
  isOpen,
  conflicts,
  leadAuthorName = 'Alex',
  onCancel,
  onResolve,
}: RebaseConflictModalProps) {
  const [choices, setChoices] = useState<Record<string, ConflictResolutionChoice>>({});

  useEffect(() => {
    if (isOpen) {
      setChoices({});
    }
  }, [isOpen, conflicts]);

  if (!isOpen || conflicts.length === 0) return null;

  const leadFirstName = (leadAuthorName || 'Alex').trim().split(/[\s(]+/)[0] || 'Alex';
  const resolvedCount = conflicts.filter((c) => Boolean(choices[c.id])).length;
  const allResolved = resolvedCount === conflicts.length;

  const setChoice = (conflictId: string, choice: ConflictResolutionChoice) => {
    setChoices((prev) => ({ ...prev, [conflictId]: choice }));
  };

  return (
    <div
      className="fixed inset-0 bg-[#000000]/80 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="rebase-conflict-title"
    >
      <div className="bg-[#181818] border border-[#282828] rounded-2xl max-w-2xl w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#282828] flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#c49552] shrink-0" />
              <h3 id="rebase-conflict-title" className="font-semibold text-sm text-[#f4f4f5]">
                Resolve Merge Conflicts
              </h3>
              <span className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-full bg-[#242424] border border-[#323236] text-[#a1a1aa]">
                {resolvedCount}/{conflicts.length} resolved
              </span>
            </div>
            <p className="text-xs text-[#8e8e8e]">
              Both you and {leadFirstName} modified the same clip{conflicts.length > 1 ? 's' : ''}. Choose which version to keep before syncing.
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="text-[#8e8e8e] hover:text-[#ffffff] p-1 rounded-md transition"
            aria-label="Cancel sync"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Conflict Items */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {conflicts.map((conflict, idx) => {
            const selected = choices[conflict.id];
            const isDeleteConflict = conflict.kind !== 'both-edited';

            // Shared timeline scale so Lead & Your mini strips align proportionally
            const spanCandidates = [
              conflict.baseClip.start + conflict.baseClip.dur,
              conflict.leadClip ? conflict.leadClip.start + conflict.leadClip.dur : 0,
              conflict.varClip ? conflict.varClip.start + conflict.varClip.dur : 0,
            ];
            const minStart = Math.max(
              0,
              Math.min(
                conflict.baseClip.start,
                conflict.leadClip ? conflict.leadClip.start : conflict.baseClip.start,
                conflict.varClip ? conflict.varClip.start : conflict.baseClip.start
              ) - 0.5
            );
            const maxEnd = Math.max(...spanCandidates, minStart + 2) + 0.5;
            const totalSpan = Math.max(1, maxEnd - minStart);

            const toPct = (val: number) => ((val - minStart) / totalSpan) * 100;

            const leadBtnLabel =
              conflict.kind === 'lead-deleted-you-edited'
                ? 'Keep deletion'
                : conflict.kind === 'you-deleted-lead-edited'
                  ? 'Keep edited clip'
                  : `Keep ${leadFirstName}'s version`;

            const varBtnLabel =
              conflict.kind === 'you-deleted-lead-edited'
                ? 'Keep deletion'
                : conflict.kind === 'lead-deleted-you-edited'
                  ? 'Keep edited clip'
                  : 'Keep my version';

            return (
              <div
                key={conflict.id}
                className="bg-[#121212] border border-[#262626] rounded-xl p-3.5 space-y-3"
              >
                {/* Clip Header */}
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0">
                    {conflicts.length > 1 && (
                      <span className="text-[10px] font-mono text-[#71717a]">#{idx + 1}</span>
                    )}
                    <span className="font-medium text-xs text-[#f4f4f5] truncate">
                      {conflict.clipName}
                    </span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-[#242424] border border-[#323236] text-[#a1a1aa] font-mono shrink-0">
                      {conflict.track}
                    </span>
                  </div>
                  <span className="text-[11px] text-[#a1a1aa]">
                    {isDeleteConflict
                      ? 'Keep deletion or keep the edited clip?'
                      : `Base: ${conflict.baseClip.start.toFixed(1)}s–${(conflict.baseClip.start + conflict.baseClip.dur).toFixed(1)}s (${conflict.baseClip.dur.toFixed(1)}s)`}
                  </span>
                </div>

                {/* Side-by-side comparison strips */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Lead Option */}
                  <div
                    className={`rounded-xl border p-3 space-y-2.5 transition ${
                      selected === 'lead'
                        ? 'bg-[#1e1e1e] border-[#a1a1aa]/60'
                        : 'bg-[#161616] border-[#262626]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#e4e4e7]">
                        {conflict.leadSummary}
                      </span>
                      <span className="text-[10px] text-[#71717a] uppercase tracking-wider shrink-0">
                        Main
                      </span>
                    </div>

                    {/* Mini Timeline Strip (Lead) */}
                    <div className="space-y-1">
                      <div className="h-9 bg-[#121212] border border-[#262626] rounded-lg relative overflow-hidden">
                        {/* Base clip ghost reference */}
                        <div
                          style={{
                            left: `${toPct(conflict.baseClip.start)}%`,
                            width: `${Math.max(4, toPct(conflict.baseClip.start + conflict.baseClip.dur) - toPct(conflict.baseClip.start))}%`,
                          }}
                          className="absolute top-1.5 bottom-1.5 rounded border border-dashed border-[#52525b]/50 pointer-events-none"
                          title={`Base: ${conflict.baseClip.start.toFixed(1)}s–${(conflict.baseClip.start + conflict.baseClip.dur).toFixed(1)}s`}
                        />
                        {conflict.leadClip ? (
                          <div
                            style={{
                              left: `${toPct(conflict.leadClip.start)}%`,
                              width: `${Math.max(6, toPct(conflict.leadClip.start + conflict.leadClip.dur) - toPct(conflict.leadClip.start))}%`,
                            }}
                            className="absolute top-1.5 bottom-1.5 rounded bg-[#2a2a2e] border border-[#a1a1aa]/60 px-1.5 flex items-center justify-between text-[10px] font-mono tabular-nums text-[#f4f4f5] overflow-hidden"
                          >
                            <span className="truncate">{conflict.leadClip.start.toFixed(1)}s</span>
                            <span className="text-[#a1a1aa] shrink-0">{conflict.leadClip.dur.toFixed(1)}s</span>
                          </div>
                        ) : (
                          <div className="absolute inset-0 flex items-center justify-center gap-1 text-[10px] text-[#dfa2a6]">
                            <Trash2 className="w-3 h-3" />
                            <span>Deleted on Main</span>
                          </div>
                        )}
                      </div>
                      <div className="flex justify-between text-[9px] font-mono tabular-nums text-[#71717a] px-0.5">
                        <span>{minStart.toFixed(1)}s</span>
                        <span>{maxEnd.toFixed(1)}s</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setChoice(conflict.id, 'lead')}
                      className={`w-full py-1.5 rounded-lg text-xs font-medium transition flex items-center justify-center gap-1.5 border ${
                        selected === 'lead'
                          ? 'bg-[#f4f4f5] text-[#121212] border-[#f4f4f5]'
                          : 'bg-[#242424] hover:bg-[#2c2c30] text-[#e4e4e7] border-[#323236]'
                      }`}
                    >
                      {selected === 'lead' && <Check className="w-3.5 h-3.5" />}
                      <span>{leadBtnLabel}</span>
                    </button>
                  </div>

                  {/* Collaborator (You) Option */}
                  <div
                    className={`rounded-xl border p-3 space-y-2.5 transition ${
                      selected === 'mine'
                        ? 'bg-[#1e1e1e] border-[#a1a1aa]/60'
                        : 'bg-[#161616] border-[#262626]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#e4e4e7]">
                        {conflict.varSummary}
                      </span>
                      <span className="text-[10px] text-[#71717a] uppercase tracking-wider shrink-0">
                        Yours
                      </span>
                    </div>

                    {/* Mini Timeline Strip (You) */}
                    <div className="space-y-1">
                      <div className="h-9 bg-[#121212] border border-[#262626] rounded-lg relative overflow-hidden">
                        {/* Base clip ghost reference */}
                        <div
                          style={{
                            left: `${toPct(conflict.baseClip.start)}%`,
                            width: `${Math.max(4, toPct(conflict.baseClip.start + conflict.baseClip.dur) - toPct(conflict.baseClip.start))}%`,
                          }}
                          className="absolute top-1.5 bottom-1.5 rounded border border-dashed border-[#52525b]/50 pointer-events-none"
                          title={`Base: ${conflict.baseClip.start.toFixed(1)}s–${(conflict.baseClip.start + conflict.baseClip.dur).toFixed(1)}s`}
                        />
                        {conflict.varClip ? (
                          <div
                            style={{
                              left: `${toPct(conflict.varClip.start)}%`,
                              width: `${Math.max(6, toPct(conflict.varClip.start + conflict.varClip.dur) - toPct(conflict.varClip.start))}%`,
                            }}
                            className="absolute top-1.5 bottom-1.5 rounded bg-[#2a2722] border border-[#c49552]/65 px-1.5 flex items-center justify-between text-[10px] font-mono tabular-nums text-[#f4f4f5] overflow-hidden"
                          >
                            <span className="truncate">{conflict.varClip.start.toFixed(1)}s</span>
                            <span className="text-[#dec08f] shrink-0">{conflict.varClip.dur.toFixed(1)}s</span>
                          </div>
                        ) : (
                          <div className="absolute inset-0 flex items-center justify-center gap-1 text-[10px] text-[#dfa2a6]">
                            <Trash2 className="w-3 h-3" />
                            <span>Deleted in Variation</span>
                          </div>
                        )}
                      </div>
                      <div className="flex justify-between text-[9px] font-mono tabular-nums text-[#71717a] px-0.5">
                        <span>{minStart.toFixed(1)}s</span>
                        <span>{maxEnd.toFixed(1)}s</span>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setChoice(conflict.id, 'mine')}
                      className={`w-full py-1.5 rounded-lg text-xs font-medium transition flex items-center justify-center gap-1.5 border ${
                        selected === 'mine'
                          ? 'bg-[#f4f4f5] text-[#121212] border-[#f4f4f5]'
                          : 'bg-[#242424] hover:bg-[#2c2c30] text-[#e4e4e7] border-[#323236]'
                      }`}
                    >
                      {selected === 'mine' && <Check className="w-3.5 h-3.5" />}
                      <span>{varBtnLabel}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#282828] bg-[#181818] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-[#8e8e8e]">
            {allResolved
              ? 'All conflicts answered. Ready to complete sync.'
              : `Select a choice for all ${conflicts.length} clip${conflicts.length > 1 ? 's' : ''} to sync.`}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-1.5 text-xs text-[#8e8e8e] hover:text-[#ffffff] transition"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!allResolved}
              onClick={() => onResolve(choices)}
              className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition ${
                allResolved
                  ? 'bg-[#f4f4f5] hover:bg-[#e4e4e7] text-[#121212]'
                  : 'bg-[#242424] text-[#71717a] border border-[#2e2e32] cursor-not-allowed'
              }`}
            >
              Complete sync
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
