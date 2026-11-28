'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { EditorTopBar } from '@/components/EditorTopBar';
import { EditorWorkspacePanel } from '@/components/EditorWorkspacePanel';
import { TimelineView } from '@/components/TimelineView';
import { PlayerView } from '@/components/PlayerView';
import { useProject } from '@/lib/sync';
import { Clip, MediaItem, Snapshot, Timeline } from '@/lib/types';
import { buildTimeline } from '@/lib/buildTimeline';
import { diffTimelines } from '@/lib/diff';
import { hasTrackOverlaps, preventOverlaps } from '@/lib/vc';
import { X, Upload } from 'lucide-react';

export default function LeadEditorPage() {
  const params = useParams();
  const projectId = (params?.id as string) || '';

  const { project, setProject, isLoading } = useProject(projectId);

  // Snapshot commit form state
  const [snapshotMsg, setSnapshotMsg] = useState('');
  const [snapshotAuthor, setSnapshotAuthor] = useState('Alex (Lead)');
  const [isCreatingSnapshot, setIsCreatingSnapshot] = useState(false);

  // Collapsible left workspace panel state
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState(true);

  // Playhead scrubber time & playback state shared between player and timeline
  const [playerTime, setPlayerTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isVideoMuted, setIsVideoMuted] = useState<boolean>(true);

  // Selected review for diff view in right panel
  const [selectedReviewId, setSelectedReviewId] = useState<string | null>(null);

  // Compare mode state
  const [selectedHistorySnapshotId, setSelectedHistorySnapshotId] = useState<string | null>(null);
  const [historyCompareSnapshot, setHistoryCompareSnapshot] = useState<Snapshot | null>(null);
  const [highlightClipId, setHighlightClipId] = useState<string | null>(null);

  // Timeline resizer state (default 280px)
  const [timelineHeight, setTimelineHeight] = useState<number>(280);
  const [isResizingTimeline, setIsResizingTimeline] = useState<boolean>(false);
  const startResizeYRef = useRef<number>(0);
  const startHeightRef = useRef<number>(280);

  // Timeline resizer drag event listeners
  const handleStartResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingTimeline(true);
    startResizeYRef.current = e.clientY;
    startHeightRef.current = timelineHeight;
  };

  useEffect(() => {
    if (!isResizingTimeline) return;

    const handleMouseMove = (e: MouseEvent) => {
      const deltaY = e.clientY - startResizeYRef.current;
      const newHeight = Math.max(160, Math.min(520, startHeightRef.current - deltaY));
      setTimelineHeight(newHeight);
    };

    const handleMouseUp = () => {
      setIsResizingTimeline(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizingTimeline]);

  const latestSnapshot = project && project.snapshots.length > 0
    ? project.snapshots[project.snapshots.length - 1]
    : null;

  // Active working timeline for Lead: masterDraft if dirty/uncommitted, otherwise latest snapshot timeline
  const activeTimeline = project?.masterDraft || latestSnapshot?.timeline || { clips: [] };

  // Calculate uncommitted working draft diff between latest snapshot and masterDraft
  const draftDiff = React.useMemo(() => {
    if (!latestSnapshot || !project?.masterDraft) return null;
    return diffTimelines(latestSnapshot.timeline, project.masterDraft);
  }, [latestSnapshot, project?.masterDraft]);

  const hasDraftChanges = Boolean(
    draftDiff && (draftDiff.addedCount > 0 || draftDiff.modifiedCount > 0 || draftDiff.removedCount > 0)
  );

  // Handler to update the active timeline (updates masterDraft only, like uncommitted local edits in git)
  const handleUpdateActiveTimeline = useCallback((updatedTimeline: Timeline) => {
    setProject((prev) => {
      if (!prev) return prev;
      if (prev.snapshots.length === 0 || (prev.snapshots.length === 1 && prev.snapshots[0].timeline.clips.length === 0)) {
        const initialSnap: Snapshot = {
          id: prev.snapshots[0]?.id || `snap_${Date.now()}`,
          parentId: null,
          author: snapshotAuthor || 'Alex (Lead)',
          message: 'Initial cut',
          createdAt: new Date().toISOString(),
          timeline: updatedTimeline,
        };
        return {
          ...prev,
          snapshots: [initialSnap],
          masterDraft: null,
        };
      }

      return {
        ...prev,
        masterDraft: updatedTimeline,
      };
    });
  }, [setProject, snapshotAuthor]);

  // Handler to publish current working draft to Main as a new formal Snapshot (Commit)
  const handlePublishDraft = useCallback((customMsg?: string) => {
    const commitMsg = (customMsg || snapshotMsg).trim() || `Cut update by ${snapshotAuthor || 'Alex (Lead)'}`;
    setProject((prev) => {
      if (!prev) return prev;
      const currentLatest = prev.snapshots.length > 0
        ? prev.snapshots[prev.snapshots.length - 1]
        : null;

      const newSnapshot: Snapshot = {
        id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        parentId: currentLatest ? currentLatest.id : null,
        author: snapshotAuthor.trim() || 'Alex (Lead)',
        message: commitMsg,
        createdAt: new Date().toISOString(),
        timeline: JSON.parse(JSON.stringify(activeTimeline)),
      };

      return {
        ...prev,
        snapshots: [...prev.snapshots, newSnapshot],
        masterDraft: null,
      };
    });

    setSnapshotMsg('');
    setIsCreatingSnapshot(false);
  }, [snapshotMsg, snapshotAuthor, setProject, activeTimeline]);

  // Handler to create a formal new Snapshot
  const handleCreateSnapshotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const msg = snapshotMsg.trim();
    if (!msg) return;
    handlePublishDraft(msg);
  };

  // Directly add a single media item with its full duration to the timeline
  const handleAddMediaToTimeline = useCallback((item: MediaItem) => {
    const isAudio =
      item.name.toLowerCase().endsWith('.mp3') ||
      item.name.toLowerCase().endsWith('.wav') ||
      item.name.toLowerCase().endsWith('.m4a') ||
      item.name.toLowerCase().endsWith('.aac') ||
      item.name.toLowerCase().endsWith('.flac');

    const targetTrack = isAudio ? 'A1' : 'V1';
    const trackClips = activeTimeline.clips.filter((c) => c.track === targetTrack);
    const endOfTrack = trackClips.length > 0
      ? Math.max(...trackClips.map((c) => c.start + c.dur))
      : 0;

    let startPos = parseFloat(endOfTrack.toFixed(2));
    if (playerTime > 0) {
      const isInside = trackClips.some((c) => playerTime >= c.start && playerTime < c.start + c.dur);
      if (!isInside && playerTime >= endOfTrack) {
        startPos = parseFloat(playerTime.toFixed(2));
      }
    }

    const newClip: Clip = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `clip_${Date.now()}`,
      track: targetTrack,
      name: item.name,
      mediaId: item.id,
      start: startPos,
      dur: item.duration,
      sourceIn: 0,
      sourceOut: item.duration,
      speed: 1.0,
    };

    const resolved = preventOverlaps({
      clips: [...activeTimeline.clips, newClip],
    }, newClip.id);

    handleUpdateActiveTimeline(resolved);
  }, [activeTimeline, playerTime, handleUpdateActiveTimeline]);

  // Auto-untangle any overlapping clips on the active master timeline
  useEffect(() => {
    if (activeTimeline && hasTrackOverlaps(activeTimeline)) {
      handleUpdateActiveTimeline(preventOverlaps(activeTimeline));
    }
  }, [activeTimeline, handleUpdateActiveTimeline]);

  // If media items already exist in the project but the timeline is empty, auto-build
  useEffect(() => {
    if (project && project.media.length > 0 && activeTimeline.clips.length === 0) {
      const generatedTimeline = buildTimeline(project.media);
      handleUpdateActiveTimeline(generatedTimeline);
    }
  }, [project, activeTimeline.clips.length, handleUpdateActiveTimeline]);

  // Handler to add media items to project AND auto-sequence them onto the timeline
  const handleMediaAdded = (newItems: MediaItem[]) => {
    setProject((prev) => {
      if (!prev) return prev;
      const allMedia = [...prev.media, ...newItems];
      const generatedTimeline = buildTimeline(allMedia);

      if (prev.snapshots.length === 0) {
        return {
          ...prev,
          media: allMedia,
          snapshots: [
            {
              id: `snap_${Date.now()}`,
              parentId: null,
              author: snapshotAuthor || 'Alex (Lead)',
              message: 'Initial cut from media import',
              createdAt: new Date().toISOString(),
              timeline: generatedTimeline,
            },
          ],
          masterDraft: null,
        };
      }

      return {
        ...prev,
        media: allMedia,
        masterDraft: generatedTimeline,
      };
    });
    setPlayerTime(0);
  };

  // Handler to Combine / Merge Variation
  const handleCombineVariation = (reviewId: string) => {
    if (!project) return;
    const review = project.reviews.find((r) => r.id === reviewId);
    if (!review) return;

    if (latestSnapshot && review.baseSnapshotId !== latestSnapshot.id) {
      return;
    }

    if (hasDraftChanges) {
      return;
    }

    const variation = project.variations.find((v) => v.id === review.variationId);
    if (!variation) return;

    const mergeSnapshot: Snapshot = {
      id: `snap_merge_${Date.now()}`,
      parentId: latestSnapshot ? latestSnapshot.id : null,
      author: 'Alex (Lead)',
      message: `Combined variation: "${variation.name}" (${review.message})`,
      createdAt: new Date().toISOString(),
      timeline: JSON.parse(JSON.stringify(variation.timeline)),
    };

    const updatedReviews = project.reviews.map((r) =>
      r.id === reviewId ? { ...r, status: 'combined' as const } : r
    );

    const updatedVariations = project.variations.map((v) =>
      v.id === variation.id ? { ...v, status: 'combined' as const, baseSnapshotId: mergeSnapshot.id } : v
    );

    setProject({
      ...project,
      snapshots: [...project.snapshots, mergeSnapshot],
      reviews: updatedReviews,
      variations: updatedVariations,
      masterDraft: null,
    });

    setSelectedReviewId(null);
  };

  // Handler to Request Changes on Review
  const handleRequestChanges = (reviewId: string, note: string) => {
    if (!project) return;
    const review = project.reviews.find((r) => r.id === reviewId);
    if (!review) return;

    const updatedReviews = project.reviews.map((r) =>
      r.id === reviewId ? { ...r, status: 'changes-requested' as const, note } : r
    );

    const updatedVariations = project.variations.map((v) =>
      v.id === review.variationId ? { ...v, status: 'editing' as const } : v
    );

    setProject({
      ...project,
      reviews: updatedReviews,
      variations: updatedVariations,
    });
  };

  // Check if a review is open/selected
  const selectedReview = selectedReviewId
    ? project?.reviews.find((r) => r.id === selectedReviewId) || null
    : null;
  const reviewVariation = selectedReview
    ? project?.variations.find((v) => v.id === selectedReview.variationId)
    : null;
  const reviewBaseSnap = selectedReview
    ? project?.snapshots.find((s) => s.id === selectedReview.baseSnapshotId)
    : null;

  // Check if a history snapshot is selected
  const selectedHistorySnapshot = selectedHistorySnapshotId
    ? project?.snapshots.find((s) => s.id === selectedHistorySnapshotId) || null
    : null;

  // Compare mode turns on when a snapshot is selected in History or a review request is open
  const isCompareMode = Boolean(selectedHistorySnapshot || (selectedReview && reviewVariation));

  // Determine display timeline, compareBaseTimeline, editable flag, and timeline title
  let displayTimeline = activeTimeline;
  let compareBaseTimeline: Timeline | null = null;
  let isTimelineEditable = true;
  let timelineTitle = 'Active Cut';

  if (selectedHistorySnapshot) {
    displayTimeline = selectedHistorySnapshot.timeline;
    compareBaseTimeline = historyCompareSnapshot ? historyCompareSnapshot.timeline : { clips: [] };
    isTimelineEditable = false;
    timelineTitle = `Snapshot: ${selectedHistorySnapshot.message}`;
  } else if (selectedReview && reviewVariation) {
    displayTimeline = reviewVariation.timeline;
    compareBaseTimeline = (reviewBaseSnap && reviewBaseSnap.timeline.clips.length > 0)
      ? reviewBaseSnap.timeline
      : (activeTimeline.clips.length > 0 ? activeTimeline : latestSnapshot?.timeline || { clips: [] });
    isTimelineEditable = false;
    timelineTitle = `Review: ${reviewVariation.name}`;
  }

  const handleExitCompare = useCallback(() => {
    setSelectedHistorySnapshotId(null);
    setHistoryCompareSnapshot(null);
    setSelectedReviewId(null);
    setHighlightClipId(null);
  }, []);

  const handleSelectClipFromDiff = useCallback((clipId: string, time: number) => {
    setHighlightClipId(clipId);
    setPlayerTime(time);
  }, []);

  const handleSelectSnapshot = useCallback((selectedSnap: Snapshot | null, compareWithSnap: Snapshot | null) => {
    setSelectedHistorySnapshotId(selectedSnap ? selectedSnap.id : null);
    setHistoryCompareSnapshot(compareWithSnap);
    if (selectedSnap) {
      setSelectedReviewId(null);
    }
    setHighlightClipId(null);
  }, []);

  if (isLoading) {
    return (
      <div className="h-screen w-screen bg-[#121212] flex items-center justify-center text-[#8e8e8e]">
        <div className="flex items-center space-x-2">
          <div className="w-4 h-4 border-2 border-[#ffffff] border-t-transparent rounded-full animate-spin"></div>
          <span>Loading project...</span>
        </div>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="h-screen w-screen bg-[#121212] text-[#f4f4f4] flex flex-col items-center justify-center space-y-4">
        <h2 className="text-xl font-bold text-white">Project Not Found</h2>
        <p className="text-sm text-[#8e8e8e]">
          Could not find a project with ID &quot;{projectId}&quot; in local storage.
        </p>
        <Link
          href="/"
          className="inline-block px-4 py-2 bg-[#ffffff] hover:bg-[#e2e2e2] text-[#000000] rounded-full text-sm font-semibold transition shadow-sm"
        >
          &larr; Return to Home
        </Link>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#181818] text-[#f4f4f4] select-none">
      {/* Top bar (48px) */}
      <EditorTopBar
        projectId={project.id}
        projectName={project.name}
        role="Lead"
        currentSnapshotName={latestSnapshot?.message || 'Initial cut'}
        currentSnapshotId={latestSnapshot?.id}
        hasDraftChanges={hasDraftChanges}
        draftDiffSummary={draftDiff ? { added: draftDiff.addedCount, modified: draftDiff.modifiedCount, removed: draftDiff.removedCount } : null}
        isLeftSidebarOpen={isLeftSidebarOpen}
        onToggleLeftSidebar={() => setIsLeftSidebarOpen((prev) => !prev)}
        onSaveSnapshot={() => {
          if (hasDraftChanges) {
            handlePublishDraft();
          } else {
            setIsCreatingSnapshot(true);
          }
        }}
      />

      {/* Main Workspace: Left Icon Rail + Resizable Content Panel | Center Flex (Player & Timeline) */}
      <div className="flex-1 flex overflow-hidden min-h-0 w-full">
        {/* Left Icon Rail & Resizable Content Panel */}
        <EditorWorkspacePanel
          role="Lead"
          project={project}
          mediaItems={project.media}
          snapshots={project.snapshots}
          onMediaAdded={handleMediaAdded}
          onAddMediaToTimeline={handleAddMediaToTimeline}
          selectedSnapshotId={selectedHistorySnapshotId}
          onSelectSnapshot={handleSelectSnapshot}
          selectedReviewId={selectedReviewId}
          onSelectReviewId={(id) => {
            setSelectedReviewId(id);
            if (id) {
              setSelectedHistorySnapshotId(null);
              setHistoryCompareSnapshot(null);
            }
            setHighlightClipId(null);
          }}
          onCombineVariation={handleCombineVariation}
          onRequestChanges={handleRequestChanges}
          onSaveSnapshot={() => handlePublishDraft()}
          onSelectClip={handleSelectClipFromDiff}
          isOpen={isLeftSidebarOpen}
          onToggleOpen={() => setIsLeftSidebarOpen((prev) => !prev)}
          activeTimeline={activeTimeline}
        />

        {/* Center: Preview Player (16:9) + Resizable Timeline (~280px) taking all remaining width */}
        <main className="flex-1 flex flex-col h-full min-w-0 overflow-hidden bg-[#181818]">
          {/* Top: Clean 16:9 video preview stage */}
          <section className="flex-1 min-h-0 flex flex-col items-center justify-center p-4 overflow-hidden bg-[#181818]">
            <div className="w-full max-w-4xl h-full flex flex-col justify-center min-h-0">
              <PlayerView
                timeline={displayTimeline}
                time={playerTime}
                onTime={setPlayerTime}
                isPlaying={isPlaying}
                onPlayingChange={setIsPlaying}
                isVideoMuted={isVideoMuted}
                onVideoMutedChange={setIsVideoMuted}
              />
            </div>
          </section>

          {/* Draggable Row Resizer Handle */}
          <div
            onMouseDown={handleStartResize}
            className={`h-1 hover:h-1.5 bg-[#282828] hover:bg-[#525252] cursor-row-resize transition-all shrink-0 select-none flex items-center justify-center group ${
              isResizingTimeline ? 'bg-[#525252] h-1.5' : ''
            }`}
            title="Drag to resize timeline"
          >
            <div className="w-8 h-0.5 bg-[#8e8e8e]/30 group-hover:bg-[#ffffff] rounded-full" />
          </div>

          {/* Bottom: Timeline at about 280px tall, resizable */}
          <section
            style={{ height: `${timelineHeight}px` }}
            className="shrink-0 flex flex-col overflow-hidden bg-[#181818]"
          >
            <TimelineView
              timeline={displayTimeline}
              mediaList={project.media}
              editable={isTimelineEditable}
              onUpdateTimeline={isTimelineEditable ? handleUpdateActiveTimeline : undefined}
              time={playerTime}
              onTime={setPlayerTime}
              isPlaying={isPlaying}
              onPlayingChange={setIsPlaying}
              isVideoMuted={isVideoMuted}
              onVideoMutedChange={setIsVideoMuted}
              title={timelineTitle}
              className="border-0 rounded-none h-full"
              compareMode={isCompareMode}
              compareBaseTimeline={compareBaseTimeline}
              onExitCompare={handleExitCompare}
              highlightClipId={highlightClipId}
            />
          </section>
        </main>
      </div>

      {/* Snapshot Creation Modal Dialog */}
      {isCreatingSnapshot && (
        <div className="fixed inset-0 bg-[#000000]/80 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateSnapshotSubmit}
            className="bg-[#181818] border border-[#282828] rounded-2xl p-5 max-w-md w-full space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#282828] pb-3">
              <h3 className="font-bold text-sm text-[#f4f4f4]">Save New Snapshot</h3>
              <button
                type="button"
                onClick={() => setIsCreatingSnapshot(false)}
                className="text-[#8e8e8e] hover:text-[#ffffff] transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[#8e8e8e] font-medium mb-1">Author Name</label>
                <input
                  type="text"
                  value={snapshotAuthor}
                  onChange={(e) => setSnapshotAuthor(e.target.value)}
                  className="w-full bg-[#121212] border border-[#282828] rounded-lg px-2.5 py-1.5 text-[#f4f4f4] focus:outline-none focus:border-[#4b4b4b]"
                  required
                />
              </div>

              <div>
                <label className="block text-[#8e8e8e] font-medium mb-1">Snapshot Message</label>
                <input
                  type="text"
                  placeholder="e.g. Added intro drone cut & synchronized audio"
                  value={snapshotMsg}
                  onChange={(e) => setSnapshotMsg(e.target.value)}
                  className="w-full bg-[#121212] border border-[#282828] rounded-lg px-2.5 py-1.5 text-[#f4f4f4] focus:outline-none focus:border-[#4b4b4b]"
                  required
                  autoFocus
                />
              </div>
            </div>

            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-[#282828]">
              <button
                type="button"
                onClick={() => setIsCreatingSnapshot(false)}
                className="px-3 py-1.5 text-xs text-[#8e8e8e] hover:text-[#ffffff] transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-[#ffffff] hover:bg-[#e2e2e2] text-[#000000] font-semibold text-xs rounded-full transition shadow-sm"
              >
                Save Snapshot
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
