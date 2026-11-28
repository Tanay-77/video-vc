'use client';

import React, { useState } from 'react';
import { Send, GitBranch, RefreshCw, Plus, AlertCircle, CheckCircle2 } from 'lucide-react';
import { Project, Snapshot, Variation } from '@/lib/types';
import { DiffViewer } from './DiffViewer';

interface EditorRightCollaboratorPanelProps {
  project: Project;
  activeVariation: Variation | null;
  selectedVariationId: string | null;
  onSelectVariationId: (id: string) => void;
  isCreatingVariation: boolean;
  onToggleCreatingVariation: (creating: boolean) => void;
  onCreateVariation: (e: React.FormEvent) => void;
  varName: string;
  setVarName: (val: string) => void;
  varAuthor: string;
  setVarAuthor: (val: string) => void;
  varBaseSnapshotId: string;
  setVarBaseSnapshotId: (val: string) => void;
  selectedBaseSnap: Snapshot | null;
  baseSnapshot: Snapshot | null;
  totalChangesCount: number;
  isBaseSnapshotOutdated: boolean;
  onSyncWithMain: () => void;
  onSubmitReview: (e: React.FormEvent) => void;
  reviewMessage: string;
  setReviewMessage: (val: string) => void;
  reviewSuccessMsg: string | null;
  currentReview: any;
  onSelectClip?: (clipId: string, time: number) => void;
}

export function EditorRightCollaboratorPanel({
  project,
  activeVariation,
  selectedVariationId,
  onSelectVariationId,
  isCreatingVariation,
  onToggleCreatingVariation,
  onCreateVariation,
  varName,
  setVarName,
  varAuthor,
  setVarAuthor,
  varBaseSnapshotId,
  setVarBaseSnapshotId,
  selectedBaseSnap,
  baseSnapshot,
  totalChangesCount,
  isBaseSnapshotOutdated,
  onSyncWithMain,
  onSubmitReview,
  reviewMessage,
  setReviewMessage,
  reviewSuccessMsg,
  currentReview,
  onSelectClip,
}: EditorRightCollaboratorPanelProps) {
  const [isComposingReview, setIsComposingReview] = useState(false);

  return (
    <aside className="w-[340px] shrink-0 h-full border-l border-[#222226] bg-[#121214] flex flex-col select-none overflow-hidden">
      {/* Header */}
      <div className="h-10 border-b border-[#222226] px-3.5 flex items-center justify-between bg-[#121214] shrink-0">
        <div className="flex items-center space-x-2 min-w-0">
          <GitBranch className="w-3.5 h-3.5 text-[#8e8e93] shrink-0" />
          <span className="font-bold text-xs text-[#ffffff]">Variation</span>
          {activeVariation && (
            <span
              className="text-[9px] font-semibold uppercase px-2 py-0.2 rounded-full bg-[#1c1c20] text-[#8e8e93] border border-[#222226] shrink-0"
            >
              {activeVariation.status}
            </span>
          )}
        </div>

        {!isCreatingVariation && (
          <button
            type="button"
            onClick={() => onToggleCreatingVariation(true)}
            className="text-[11px] px-2 py-0.5 bg-transparent hover:bg-[#1a1c22] text-[#8e8e93] hover:text-[#ffffff] rounded border border-[#222226] transition flex items-center gap-1"
          >
            <Plus className="w-3 h-3" />
            <span>New variation</span>
          </button>
        )}
      </div>

      {/* Main Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 min-h-0">
        {/* If creating variation or no variations exist */}
        {isCreatingVariation || !activeVariation ? (
          <div className="space-y-3">
            <div className="border-b border-[#222226] pb-2">
              <h3 className="text-xs font-bold text-[#ffffff]">Create New Variation</h3>
              <p className="text-[11px] text-[#8e8e93]">
                Start an editable variation branch based on a snapshot checkpoint.
              </p>
            </div>

            <form onSubmit={onCreateVariation} className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-[#8e8e93] mb-1">
                  Collaborator Name <span className="text-[#c9605f]">*</span>
                </label>
                <input
                  type="text"
                  value={varAuthor}
                  onChange={(e) => setVarAuthor(e.target.value)}
                  className="w-full bg-[#000000] border border-[#222226] rounded-md px-2.5 py-1.5 text-xs text-[#ffffff] focus:outline-none focus:border-[#5b8def]"
                  required
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#8e8e93] mb-1">
                  Variation Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. Dynamic B-roll Intro"
                  value={varName}
                  onChange={(e) => setVarName(e.target.value)}
                  className="w-full bg-[#000000] border border-[#222226] rounded-md px-2.5 py-1.5 text-xs text-[#ffffff] focus:outline-none focus:border-[#5b8def]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#8e8e93] mb-1">
                  Base Snapshot
                </label>
                <select
                  value={varBaseSnapshotId || (selectedBaseSnap ? selectedBaseSnap.id : '')}
                  onChange={(e) => setVarBaseSnapshotId(e.target.value)}
                  className="w-full bg-[#000000] border border-[#222226] rounded-md px-2.5 py-1.5 text-xs text-[#ffffff] focus:outline-none cursor-pointer"
                >
                  {[...project.snapshots].reverse().map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.message} ({s.timeline.clips.length} clip{s.timeline.clips.length !== 1 ? 's' : ''})
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-2 flex items-center justify-between">
                {activeVariation && (
                  <button
                    type="button"
                    onClick={() => onToggleCreatingVariation(false)}
                    className="text-xs text-[#8e8e93] hover:text-[#ffffff]"
                  >
                    Cancel
                  </button>
                )}
                <button
                  type="submit"
                  className="px-3.5 py-1.5 bg-[#ffffff] hover:bg-[#e2e2e6] text-[#000000] font-semibold rounded-md text-xs transition shadow-sm"
                >
                  Start Editing &rarr;
                </button>
              </div>
            </form>
          </div>
        ) : (
          <>
            {/* Variation Switcher if multiple exist */}
            {project.variations.length > 1 && (
              <div className="space-y-1">
                <span className="text-[10px] font-semibold text-[#8e8e93] uppercase tracking-wider block">
                  Switch Variation ({project.variations.length})
                </span>
                <select
                  value={activeVariation.id}
                  onChange={(e) => onSelectVariationId(e.target.value)}
                  className="w-full bg-[#000000] border border-[#222226] rounded-md px-2.5 py-1.5 text-xs text-[#ffffff] focus:outline-none cursor-pointer"
                >
                  {project.variations.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.status})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Outdated base snapshot alert */}
            {isBaseSnapshotOutdated && (
              <div className="p-2.5 bg-[#c9973a]/12 border border-[#c9973a]/30 rounded-lg text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 text-[#c9973a] font-semibold">
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                  <span>Main has new updates</span>
                </div>
                <p className="text-[11px] text-[#8e8e93]">
                  Lead editor pushed changes. Rebase trims to stay in sync.
                </p>
                <button
                  type="button"
                  onClick={onSyncWithMain}
                  className="w-full py-1 bg-[#ffffff] hover:bg-[#e2e2e6] text-[#000000] font-semibold rounded text-xs transition shadow-sm"
                >
                  Sync from Main
                </button>
              </div>
            )}

            {/* Review feedback note if changes were requested */}
            {currentReview?.note && (
              <div className="p-2.5 bg-[#000000] border border-[#222226] rounded-lg text-xs space-y-1">
                <span className="text-[#c9605f] font-semibold block">Lead Feedback:</span>
                <p className="text-[#8e8e93] text-[11px]">{currentReview.note}</p>
              </div>
            )}

            {/* Review Success Confirmation */}
            {reviewSuccessMsg && (
              <div className="p-2.5 bg-[#4aa56b]/15 border border-[#4aa56b]/30 rounded-lg text-xs text-[#4aa56b] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{reviewSuccessMsg}</span>
              </div>
            )}

            {/* Changes vs Base Snapshot Diff */}
            {baseSnapshot && (
              <div className="space-y-2 pt-1 border-t border-[#222226]">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#ffffff] truncate">
                    Changes since &quot;{baseSnapshot.message}&quot;
                  </span>
                  <span className="text-[10px] tabular-nums px-1.5 py-0.2 rounded bg-[#1c1c20] text-[#8e8e93] border border-[#222226] shrink-0">
                    {totalChangesCount} {totalChangesCount === 1 ? 'change' : 'changes'}
                  </span>
                </div>

                <DiffViewer
                  baseTimeline={baseSnapshot.timeline}
                  variationTimeline={activeVariation.timeline}
                  onSelectClip={onSelectClip}
                />
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Bar: Send for Review */}
      {activeVariation && !isCreatingVariation && (
        <div className="p-3 border-t border-[#222226] bg-[#121214] shrink-0 space-y-2">
          {currentReview?.status === 'open' ? (
            <div className="p-2 rounded bg-[#1c1c20] border border-[#222226] text-center text-xs text-[#8e8e93]">
              <span className="text-[#ffffff] font-medium block">Sent for review</span>
              <span className="text-[10px]">Awaiting Lead Editor review</span>
            </div>
          ) : (
            <form onSubmit={onSubmitReview} className="space-y-2">
              <input
                type="text"
                placeholder="Optional review message or notes..."
                value={reviewMessage}
                onChange={(e) => setReviewMessage(e.target.value)}
                className="w-full bg-[#000000] border border-[#222226] rounded-md px-2.5 py-1.5 text-xs text-[#ffffff] focus:outline-none focus:border-[#5b8def]"
              />
              <button
                type="submit"
                className="w-full py-2 bg-[#ffffff] hover:bg-[#e2e2e6] text-[#000000] font-semibold rounded-md text-xs transition flex items-center justify-center gap-1.5 shadow-sm"
              >
                <Send className="w-3.5 h-3.5 fill-current" />
                <span>Send for review</span>
              </button>
            </form>
          )}
        </div>
      )}
    </aside>
  );
}
