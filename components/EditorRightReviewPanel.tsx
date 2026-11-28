'use client';

import React, { useState } from 'react';
import { GitMerge, AlertTriangle, FileSearch, MessageSquare, Check, X, Send } from 'lucide-react';
import { Project, ReviewRequest, Snapshot, Timeline } from '@/lib/types';
import { DiffViewer } from './DiffViewer';

interface EditorRightReviewPanelProps {
  project: Project;
  selectedReviewId: string | null;
  onSelectReviewId: (id: string | null) => void;
  onCombineVariation: (reviewId: string) => void;
  onRequestChanges: (reviewId: string, note: string) => void;
  latestSnapshot: Snapshot | null;
  activeTimeline: Timeline;
  onSelectClip?: (clipId: string, time: number) => void;
}

export function EditorRightReviewPanel({
  project,
  selectedReviewId,
  onSelectReviewId,
  onCombineVariation,
  onRequestChanges,
  latestSnapshot,
  activeTimeline,
  onSelectClip,
}: EditorRightReviewPanelProps) {
  const [requestChangeNote, setRequestChangeNote] = useState('');
  const [isRequestingChanges, setIsRequestingChanges] = useState(false);

  const openReviews = project.reviews.filter((r) => r.status === 'open');
  const selectedReview = selectedReviewId
    ? project.reviews.find((r) => r.id === selectedReviewId) || null
    : null;

  // Selected review variation & base snapshot
  const selectedVariation = selectedReview
    ? project.variations.find((v) => v.id === selectedReview.variationId)
    : null;

  const baseSnap = selectedReview
    ? project.snapshots.find((s) => s.id === selectedReview.baseSnapshotId)
    : null;

  const effectiveBaseTimeline = baseSnap && baseSnap.timeline.clips.length > 0
    ? baseSnap.timeline
    : activeTimeline.clips.length > 0
      ? activeTimeline
      : latestSnapshot?.timeline || { clips: [] };

  const revClash = Boolean(
    latestSnapshot &&
    selectedReview &&
    selectedReview.status === 'open' &&
    selectedReview.baseSnapshotId !== latestSnapshot.id
  );

  const handleSendFeedback = () => {
    if (!selectedReview) return;
    const note = requestChangeNote.trim();
    if (!note) return;
    onRequestChanges(selectedReview.id, note);
    setRequestChangeNote('');
    setIsRequestingChanges(false);
  };

  return (
    <aside className="w-[340px] shrink-0 h-full border-l border-[#222226] bg-[#121214] flex flex-col select-none overflow-hidden">
      {/* Header */}
      <div className="h-10 border-b border-[#222226] px-3.5 flex items-center justify-between bg-[#121214] shrink-0">
        <div className="flex items-center space-x-2">
          <span className="font-bold text-xs text-[#ffffff]">Review</span>
          <span className="text-[10px] tabular-nums px-2 py-0.2 rounded-full bg-[#1c1c20] text-[#8e8e93] border border-[#222226]">
            {openReviews.length} Open
          </span>
        </div>
      </div>

      {/* Review requests list & Diff Viewer container */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 min-h-0">
        {project.reviews.length === 0 ? (
          <div className="py-12 text-center text-[#8e8e93] text-xs space-y-2">
            <MessageSquare className="w-6 h-6 mx-auto text-[#8e8e93]/50" />
            <p className="font-medium text-[#ffffff]">No review requests yet</p>
            <p className="text-[11px] text-[#8e8e93]/70 px-4">
              Collaborators can propose cut variations and send review requests to this panel.
            </p>
          </div>
        ) : (
          <>
            {/* Review Cards Selector */}
            <div className="space-y-2">
              <span className="text-[10px] font-semibold text-[#8e8e93] uppercase tracking-wider block">
                Incoming Requests ({project.reviews.length})
              </span>

              <div className="space-y-1.5">
                {project.reviews.map((rev) => {
                  const variation = project.variations.find((v) => v.id === rev.variationId);
                  const isSelected = selectedReview?.id === rev.id;
                  const isClash = Boolean(
                    latestSnapshot &&
                    rev.status === 'open' &&
                    rev.baseSnapshotId !== latestSnapshot.id
                  );

                  return (
                    <div
                      key={rev.id}
                      onClick={() => onSelectReviewId(isSelected ? null : rev.id)}
                      className={`p-2.5 rounded-lg border cursor-pointer transition select-none ${
                        isSelected
                          ? 'border-[#5b8def] bg-[#181d28]'
                          : 'border-[#222226] bg-[#16181f] hover:border-[#2c303a]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="text-xs font-semibold text-[#ffffff] truncate">
                          {variation?.name || 'Variation'}
                        </span>
                        <span
                          className={`text-[9px] font-medium uppercase px-1.5 py-0.2 rounded-full border ${
                            rev.status === 'combined'
                              ? 'bg-[#4aa56b]/15 text-[#4aa56b] border-[#4aa56b]/30'
                              : rev.status === 'changes-requested'
                              ? 'bg-[#c9605f]/15 text-[#c9605f] border-[#c9605f]/30'
                              : 'bg-[#1c1c20] text-[#8e8e93] border-[#222226]'
                          }`}
                        >
                          {rev.status}
                        </span>
                      </div>

                      <p className="text-[11px] text-[#8e8e93] line-clamp-2 mb-1">{rev.message}</p>

                      <div className="flex items-center justify-between text-[10px] text-[#8e8e93]">
                        <span>by {variation?.author || 'Collaborator'}</span>
                        {isClash && (
                          <span className="text-[#c9973a] flex items-center gap-0.5">
                            <AlertTriangle className="w-2.5 h-2.5" />
                            <span>Clash</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Selected Review's Diff & Details */}
            {selectedReview && selectedVariation && (
              <div className="pt-2 border-t border-[#222226] space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-[#ffffff]">
                    Diff: {selectedVariation.name}
                  </span>
                  <span className="text-[#8e8e93] text-[10px]">
                    Base: {baseSnap?.message || 'Snapshot'}
                  </span>
                </div>

                {/* Diff Viewer (Summary Cards / Git text) */}
                <DiffViewer
                  baseTimeline={effectiveBaseTimeline}
                  variationTimeline={selectedVariation.timeline}
                  onSelectClip={onSelectClip}
                />
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Actions Bar */}
      {selectedReview && selectedReview.status === 'open' ? (
        <div className="p-3 border-t border-[#222226] bg-[#121214] space-y-2 shrink-0">
          {revClash && (
            <div className="p-2 rounded bg-[#c9973a]/12 border border-[#c9973a]/30 text-[11px] text-[#c9973a] flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>Main snapshot has updated. Collaborator must rebase before combining.</span>
            </div>
          )}

          {isRequestingChanges ? (
            <div className="space-y-2">
              <label className="block text-[11px] text-[#8e8e93] font-medium">
                Feedback for Collaborator:
              </label>
              <textarea
                rows={2}
                value={requestChangeNote}
                onChange={(e) => setRequestChangeNote(e.target.value)}
                placeholder="e.g. Trim opening clip by 1s..."
                className="w-full bg-[#000000] border border-[#222226] rounded-md p-2 text-xs text-[#ffffff] focus:outline-none focus:border-[#5b8def]"
              />
              <div className="flex items-center justify-end space-x-2">
                <button
                  type="button"
                  onClick={() => setIsRequestingChanges(false)}
                  className="px-2.5 py-1 text-xs text-[#8e8e93] hover:text-[#ffffff]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSendFeedback}
                  className="px-3 py-1 bg-[#c9605f] hover:bg-[#d87170] text-[#ffffff] text-xs font-semibold rounded-md transition"
                >
                  Send Feedback
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center space-x-2">
              {/* Combine Button */}
              <button
                type="button"
                onClick={() => onCombineVariation(selectedReview.id)}
                disabled={revClash}
                className={`flex-1 py-2 px-3 text-xs font-semibold rounded-md transition flex items-center justify-center gap-1.5 ${
                  revClash
                    ? 'bg-[#1c1c20] text-[#8e8e93]/50 border border-[#222226] cursor-not-allowed'
                    : 'bg-[#ffffff] hover:bg-[#e2e2e6] text-[#000000] shadow-sm'
                }`}
                title={revClash ? 'Rebase required by collaborator' : 'Merge variation into Main'}
              >
                <GitMerge className="w-3.5 h-3.5" />
                <span>Combine</span>
              </button>

              {/* Request Changes Button */}
              <button
                type="button"
                onClick={() => setIsRequestingChanges(true)}
                className="py-2 px-3 bg-transparent hover:bg-[#1a1a1e] text-[#c9605f] border border-[#222226] text-xs font-medium rounded-md transition shrink-0"
              >
                Request changes
              </button>
            </div>
          )}
        </div>
      ) : selectedReview && selectedReview.status !== 'open' ? (
        <div className="p-3 border-t border-[#222226] bg-[#121214] text-center text-xs text-[#8e8e93] shrink-0">
          Review status: <strong className="uppercase text-[#ffffff]">{selectedReview.status}</strong>
        </div>
      ) : null}
    </aside>
  );
}
