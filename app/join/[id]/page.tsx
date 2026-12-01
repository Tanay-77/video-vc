'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { EditorTopBar } from '@/components/EditorTopBar';
import { EditorWorkspacePanel, WorkspaceTab } from '@/components/EditorWorkspacePanel';
import { TimelineView } from '@/components/TimelineView';
import { PlayerView } from '@/components/PlayerView';
import { useProject } from '@/lib/sync';
import {
  Clip,
  ConflictResolutionChoice,
  MediaItem,
  ReviewRequest,
  Snapshot,
  Timeline,
  Variation,
} from '@/lib/types';
import { buildTimeline } from '@/lib/buildTimeline';
import { diffTimelines } from '@/lib/diff';
import {
  detectRebaseConflicts,
  hasTrackOverlaps,
  preventOverlaps,
  RebaseConflict,
  rebaseVariation,
} from '@/lib/vc';
import { RebaseConflictModal } from '@/components/RebaseConflictModal';
import { X, Send, CheckCircle2 } from 'lucide-react';

export default function CollaboratorPage() {
  const params = useParams();
  const projectId = (params?.id as string) || '';

  const { project, setProject, isLoading } = useProject(projectId);

  // Active variation selection
  const [selectedVariationId, setSelectedVariationId] = useState<string | null>(null);

  // Collapsible left workspace panel state & active tab
  const [isLeftSidebarOpen, setIsLeftSidebarOpen] = useState(true);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('media');
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);

  // Playhead scrubber time & playback state shared between player and timeline
  const [playerTime, setPlayerTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isVideoMuted, setIsVideoMuted] = useState<boolean>(true);

  // Compare mode state
  const [selectedHistorySnapshotId, setSelectedHistorySnapshotId] = useState<string | null>(null);
  const [historyCompareSnapshot, setHistoryCompareSnapshot] = useState<Snapshot | null>(null);
  const [highlightClipId, setHighlightClipId] = useState<string | null>(null);
  const [isCompareWithBase, setIsCompareWithBase] = useState<boolean>(false);

  // New variation form state
  const [isCreatingVariation, setIsCreatingVariation] = useState(false);
  const [varName, setVarName] = useState('');
  const [varAuthor, setVarAuthor] = useState('Jordan (Collaborator)');
  const [varBaseSnapshotId, setVarBaseSnapshotId] = useState('');

  // Timeline resizer state (default 280px)
  const [timelineHeight, setTimelineHeight] = useState<number>(280);
  const [isResizingTimeline, setIsResizingTimeline] = useState<boolean>(false);
  const startResizeYRef = useRef<number>(0);
  const startHeightRef = useRef<number>(280);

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

  // Helper to resolve the best initial clips from Lead's snapshots, masterDraft, or project media
  const getInitialSourceTimeline = useCallback((proj: typeof project): { timeline: Timeline; baseSnapId: string } => {
    if (!proj) return { timeline: { clips: [] }, baseSnapId: '' };

    const latestSnap = proj.snapshots.length > 0 ? proj.snapshots[proj.snapshots.length - 1] : null;
    const snapWithClips = [...proj.snapshots].reverse().find((s) => s.timeline.clips.length > 0) || latestSnap;

    if (latestSnap && latestSnap.timeline.clips.length > 0) {
      return {
        timeline: JSON.parse(JSON.stringify(latestSnap.timeline)),
        baseSnapId: latestSnap.id,
      };
    }

    if (snapWithClips && snapWithClips.timeline.clips.length > 0) {
      return {
        timeline: JSON.parse(JSON.stringify(snapWithClips.timeline)),
        baseSnapId: snapWithClips.id,
      };
    }

    if (proj.masterDraft && proj.masterDraft.clips.length > 0) {
      return {
        timeline: JSON.parse(JSON.stringify(proj.masterDraft)),
        baseSnapId: latestSnap?.id || '',
      };
    }

    if (proj.media && proj.media.length > 0) {
      return {
        timeline: buildTimeline(proj.media),
        baseSnapId: latestSnap?.id || '',
      };
    }

    return {
      timeline: { clips: [] },
      baseSnapId: latestSnap?.id || '',
    };
  }, []);

  // Automatically create an active editable variation when opening a collaborator page (no form needed)
  const autoInitRef = useRef<string | null>(null);
  useEffect(() => {
    if (isLoading || !project) return;
    if (project.variations.length > 0) {
      if (!selectedVariationId || !project.variations.some((v) => v.id === selectedVariationId)) {
        setSelectedVariationId(project.variations[0].id);
      }
      return;
    }

    if (autoInitRef.current === project.id) return;
    autoInitRef.current = project.id;

    const { timeline: clonedTimeline, baseSnapId } = getInitialSourceTimeline(project);
    const newVarId = `var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const initialVariation: Variation = {
      id: newVarId,
      name: "Jordan's Cut",
      author: 'Jordan (Collaborator)',
      baseSnapshotId: baseSnapId,
      timeline: clonedTimeline,
      status: 'editing',
    };

    setProject((prev) => {
      if (!prev || prev.variations.length > 0) return prev;
      return {
        ...prev,
        variations: [initialVariation],
      };
    });
    setSelectedVariationId(newVarId);
    setIsCreatingVariation(false);
  }, [isLoading, project, selectedVariationId, getInitialSourceTimeline, setProject]);

  // Submit review & rebase conflict modal state
  const [reviewMessage, setReviewMessage] = useState('');
  const [reviewSuccessMsg, setReviewSuccessMsg] = useState<string | null>(null);
  const [syncSuccessMsg, setSyncSuccessMsg] = useState<string | null>(null);
  const [pendingConflicts, setPendingConflicts] = useState<RebaseConflict[]>([]);

  const latestSnapshot = project && project.snapshots.length > 0
    ? project.snapshots[project.snapshots.length - 1]
    : null;

  // The newest snapshot that contains clips
  const latestWithClips = project
    ? [...project.snapshots].reverse().find((s) => s.timeline.clips.length > 0) || latestSnapshot
    : null;

  // Active variation: selected one or default to the first one available
  const activeVariation =
    project?.variations.find((v) => v.id === selectedVariationId) ||
    project?.variations[0] ||
    null;

  // Sync URL query (?new=1 or ?branch=1) cleanly if present
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('new') === '1' || urlParams.get('branch') === '1') {
        setWorkspaceTab('variation');
      }
    }
  }, []);

  // Selected base snapshot for variation creation
  const selectedBaseSnap = React.useMemo(() => {
    if (!project || project.snapshots.length === 0) return null;
    if (varBaseSnapshotId) {
      const found = project.snapshots.find((s) => s.id === varBaseSnapshotId);
      if (found) return found;
    }
    return latestWithClips || latestSnapshot || project.snapshots[0];
  }, [project, varBaseSnapshotId, latestWithClips, latestSnapshot]);

  // Associated review request if any
  const currentReview = activeVariation
    ? [...(project?.reviews || [])].reverse().find((r) => r.variationId === activeVariation.id)
    : null;

  // Base snapshot for this variation
  const baseSnapshot = activeVariation
    ? project?.snapshots.find((s) => s.id === activeVariation.baseSnapshotId) || latestSnapshot
    : latestSnapshot;

  // Compute diff between active variation and base snapshot
  const variationToBaseDiff = React.useMemo(() => {
    if (!activeVariation || !baseSnapshot) return null;
    return diffTimelines(baseSnapshot.timeline, activeVariation.timeline);
  }, [activeVariation, baseSnapshot]);

  const hasVariationChanges = Boolean(
    variationToBaseDiff &&
    (variationToBaseDiff.addedCount > 0 ||
      variationToBaseDiff.modifiedCount > 0 ||
      variationToBaseDiff.removedCount > 0)
  );

  const totalChangesCount = variationToBaseDiff
    ? variationToBaseDiff.addedCount + variationToBaseDiff.modifiedCount + variationToBaseDiff.removedCount
    : 0;

  // Check if Main has moved ahead of this variation's base snapshot
  const isBaseSnapshotOutdated = Boolean(
    activeVariation &&
    latestSnapshot &&
    activeVariation.baseSnapshotId !== latestSnapshot.id
  );

  // Execute rebase once there are zero conflicts or all conflicts have explicit resolutions
  const executeSyncWithMain = useCallback(
    (choices?: Record<string, ConflictResolutionChoice>) => {
      if (!activeVariation || !latestSnapshot) return;

      setProject((prev) => {
        if (!prev) return prev;
        const currentMain = prev.snapshots.length > 0 ? prev.snapshots[prev.snapshots.length - 1] : null;
        if (!currentMain) return prev;

        let rebased: Variation;
        if (!hasVariationChanges || activeVariation.status === 'combined') {
          rebased = {
            ...activeVariation,
            baseSnapshotId: currentMain.id,
            timeline: JSON.parse(JSON.stringify(currentMain.timeline)),
            status: activeVariation.status === 'combined' ? 'combined' : 'editing',
            resolvedConflicts: undefined,
          };
        } else {
          const baseSnap =
            prev.snapshots.find((s) => s.id === activeVariation.baseSnapshotId) ||
            (prev.snapshots.length > 1 ? prev.snapshots[prev.snapshots.length - 2] : prev.snapshots[0]);
          rebased = rebaseVariation(activeVariation, baseSnap, currentMain, choices);
        }

        const updatedVariations = prev.variations.map((v) => {
          if (v.id === activeVariation.id) {
            return rebased;
          }
          return v;
        });

        const updatedReviews = prev.reviews.map((r) => {
          if (r.variationId === activeVariation.id && r.status === 'open') {
            return {
              ...r,
              baseSnapshotId: currentMain.id,
            };
          }
          return r;
        });

        return {
          ...prev,
          variations: updatedVariations,
          reviews: updatedReviews,
        };
      });

      setPendingConflicts([]);
      setSyncSuccessMsg(`Synced variation "${activeVariation.name}" with Main!`);
      setTimeout(() => setSyncSuccessMsg(null), 3000);
    },
    [activeVariation, latestSnapshot, setProject, hasVariationChanges]
  );

  // Sync Lead's pushed snapshot into the active variation (pauses with conflict UI if same clips diverged)
  const handleSyncWithMain = useCallback(() => {
    if (!project || !activeVariation || !latestSnapshot) return;

    if (hasVariationChanges && activeVariation.status !== 'combined') {
      const baseSnap =
        project.snapshots.find((s) => s.id === activeVariation.baseSnapshotId) ||
        (project.snapshots.length > 1 ? project.snapshots[project.snapshots.length - 2] : project.snapshots[0]);
      if (baseSnap) {
        const conflicts = detectRebaseConflicts(activeVariation, baseSnap, latestSnapshot);
        if (conflicts.length > 0) {
          setPendingConflicts(conflicts);
          return;
        }
      }
    }

    executeSyncWithMain();
  }, [project, activeVariation, latestSnapshot, hasVariationChanges, executeSyncWithMain]);

  // Handler to update the active variation timeline
  const handleUpdateVariationTimeline = useCallback((updatedTimeline: Timeline) => {
    if (!activeVariation) return;

    setProject((prev) => {
      if (!prev) return prev;
      const updatedVariations = prev.variations.map((v) => {
        if (v.id === activeVariation.id) {
          return {
            ...v,
            timeline: updatedTimeline,
            status: 'editing' as const,
          };
        }
        return v;
      });

      return {
        ...prev,
        variations: updatedVariations,
      };
    });
  }, [activeVariation, setProject]);

  // Instant 1-click handler to create a new variation without a name-filling form
  const handleInstantCreateVariation = useCallback((customBaseSnapId?: string) => {
    if (!project) return;
    const baseSnapId =
      customBaseSnapId ||
      varBaseSnapshotId ||
      (latestWithClips ? latestWithClips.id : latestSnapshot ? latestSnapshot.id : '');
    const baseSnap = project.snapshots.find((s) => s.id === baseSnapId) || latestWithClips || latestSnapshot;

    const sourceClips =
      baseSnap && baseSnap.timeline.clips.length > 0
        ? baseSnap.timeline.clips
        : project.masterDraft && project.masterDraft.clips.length > 0
          ? project.masterDraft.clips
          : latestWithClips && latestWithClips.timeline.clips.length > 0
            ? latestWithClips.timeline.clips
            : project.media && project.media.length > 0
              ? buildTimeline(project.media).clips
              : [];

    const nextNumber = project.variations.length + 1;
    const autoName = customBaseSnapId && baseSnap
      ? `Cut from "${baseSnap.message.slice(0, 24)}"`
      : nextNumber === 1
        ? "Jordan's Cut"
        : `Jordan's Cut #${nextNumber}`;

    const newVarId = `var_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newVariation: Variation = {
      id: newVarId,
      name: autoName,
      author: 'Jordan (Collaborator)',
      baseSnapshotId: baseSnapId,
      timeline: { clips: JSON.parse(JSON.stringify(sourceClips)) },
      status: 'editing',
    };

    setProject((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        variations: [...prev.variations, newVariation],
      };
    });

    setSelectedVariationId(newVarId);
    setSelectedHistorySnapshotId(null);
    setHistoryCompareSnapshot(null);
    setIsCreatingVariation(false);
  }, [project, varBaseSnapshotId, latestWithClips, latestSnapshot, setProject]);

  // Backward-compatible form submit handler
  const handleCreateVariation = (e: React.FormEvent) => {
    e.preventDefault();
    handleInstantCreateVariation();
  };

  // Handler to submit Review Request to Lead
  const handleSubmitReview = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeVariation || !project) return;
    const msg = reviewMessage.trim() || `Refined and updated variation "${activeVariation.name}" (${totalChangesCount > 0 ? `${totalChangesCount} clip changes` : 'edits ready for review'})`;

    const baseSnapObj = project.snapshots.find((s) => s.id === activeVariation.baseSnapshotId);
    const validBaseSnapId = baseSnapObj
      ? activeVariation.baseSnapshotId
      : (latestWithClips ? latestWithClips.id : activeVariation.baseSnapshotId);

    const newReview: ReviewRequest = {
      id: `rev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      variationId: activeVariation.id,
      baseSnapshotId: validBaseSnapId,
      message: msg,
      status: 'open',
    };

    setProject((prev) => {
      if (!prev) return prev;
      const updatedVariations = prev.variations.map((v) =>
        v.id === activeVariation.id ? { ...v, status: 'in-review' as const } : v
      );
      const hasOpenReview = prev.reviews.some(
        (r) => r.variationId === activeVariation.id && r.status === 'open'
      );
      const updatedReviews = hasOpenReview
        ? prev.reviews.map((r) =>
            r.variationId === activeVariation.id && r.status === 'open'
              ? { ...r, message: msg, baseSnapshotId: validBaseSnapId }
              : r
          )
        : [...prev.reviews, newReview];

      return {
        ...prev,
        variations: updatedVariations,
        reviews: updatedReviews,
      };
    });

    setIsReviewModalOpen(false);
    setReviewSuccessMsg(`Sent for review!`);
    setTimeout(() => setReviewSuccessMsg(null), 3500);
    setReviewMessage('');
  };

  // Handler to add media items to project AND sequence onto variation
  const handleMediaAdded = (newItems: MediaItem[]) => {
    setProject((prev) => {
      if (!prev) return prev;
      const allMedia = [...prev.media, ...newItems];
      const generatedTimeline = buildTimeline(allMedia);

      let updatedVariations = [...prev.variations];
      if (activeVariation) {
        updatedVariations = updatedVariations.map((v) =>
          v.id === activeVariation.id
            ? { ...v, timeline: generatedTimeline, status: 'editing' as const }
            : v
        );
      }

      return {
        ...prev,
        media: allMedia,
        variations: updatedVariations,
      };
    });
    setPlayerTime(0);
  };

  // Directly add single media item to variation timeline
  const handleAddMediaToTimeline = useCallback((item: MediaItem) => {
    if (!activeVariation) return;

    const isAudio =
      item.name.toLowerCase().endsWith('.mp3') ||
      item.name.toLowerCase().endsWith('.wav') ||
      item.name.toLowerCase().endsWith('.m4a') ||
      item.name.toLowerCase().endsWith('.aac') ||
      item.name.toLowerCase().endsWith('.flac');

    const targetTrack = isAudio ? 'A1' : 'V1';
    const trackClips = activeVariation.timeline.clips.filter((c) => c.track === targetTrack);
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
      clips: [...activeVariation.timeline.clips, newClip],
    }, newClip.id);

    handleUpdateVariationTimeline(resolved);
  }, [activeVariation, playerTime, handleUpdateVariationTimeline]);

  // Auto-untangle any overlapping clips on variation timeline
  useEffect(() => {
    if (activeVariation && hasTrackOverlaps(activeVariation.timeline)) {
      handleUpdateVariationTimeline(preventOverlaps(activeVariation.timeline));
    }
  }, [activeVariation, handleUpdateVariationTimeline]);

  // Check if a history snapshot is selected
  const selectedHistorySnapshot = selectedHistorySnapshotId
    ? project?.snapshots.find((s) => s.id === selectedHistorySnapshotId) || null
    : null;

  const isCompareMode = Boolean(selectedHistorySnapshot || isCompareWithBase);

  let activeDisplayTimeline = activeVariation
    ? activeVariation.timeline
    : getInitialSourceTimeline(project).timeline;
  let compareBaseTimeline: Timeline | null = null;
  let isTimelineEditable = Boolean(activeVariation);
  let timelineTitle = activeVariation ? `Variation: ${activeVariation.name}` : 'Base Cut';

  if (selectedHistorySnapshot) {
    activeDisplayTimeline = selectedHistorySnapshot.timeline;
    compareBaseTimeline = historyCompareSnapshot ? historyCompareSnapshot.timeline : { clips: [] };
    isTimelineEditable = false;
    timelineTitle = `Snapshot: ${selectedHistorySnapshot.message}`;
  } else if (isCompareWithBase && baseSnapshot) {
    compareBaseTimeline = baseSnapshot.timeline;
    timelineTitle = `Compare: ${activeVariation?.name || 'Variation'} vs ${baseSnapshot.message}`;
  }

  const handleExitCompare = useCallback(() => {
    setSelectedHistorySnapshotId(null);
    setHistoryCompareSnapshot(null);
    setIsCompareWithBase(false);
    setHighlightClipId(null);
  }, []);

  const handleSelectClipFromDiff = useCallback((clipId: string, time: number) => {
    setIsCompareWithBase(true);
    setHighlightClipId(clipId);
    setPlayerTime(time);
  }, []);

  const handleSelectSnapshot = useCallback((selectedSnap: Snapshot | null, compareWithSnap: Snapshot | null) => {
    setSelectedHistorySnapshotId(selectedSnap ? selectedSnap.id : null);
    setHistoryCompareSnapshot(compareWithSnap);
    if (selectedSnap) {
      setIsCompareWithBase(false);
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
        role="Collaborator"
        currentSnapshotName={baseSnapshot?.message || latestSnapshot?.message || 'Initial cut'}
        currentSnapshotId={baseSnapshot?.id}
        isBaseSnapshotOutdated={isBaseSnapshotOutdated}
        isLeftSidebarOpen={isLeftSidebarOpen}
        onToggleLeftSidebar={() => setIsLeftSidebarOpen((prev) => !prev)}
        onSyncFromMain={handleSyncWithMain}
        onNewVariation={() => {
          handleInstantCreateVariation();
          setWorkspaceTab('variation');
          setIsLeftSidebarOpen(true);
        }}
        onSendForReview={() => {
          if (!activeVariation) {
            handleInstantCreateVariation();
          }
          setIsReviewModalOpen(true);
        }}
        activeVariationName={activeVariation?.name}
        activeVariationStatus={activeVariation?.status}
      />

      {/* Main Workspace: Left Icon Rail + Resizable Content Panel | Center Flex (Player & Timeline) */}
      <div className="flex-1 flex overflow-hidden min-h-0 w-full">
        {/* Left Icon Rail & Resizable Content Panel */}
        <EditorWorkspacePanel
          role="Collaborator"
          project={project}
          mediaItems={project.media}
          snapshots={project.snapshots}
          onMediaAdded={handleMediaAdded}
          onAddMediaToTimeline={handleAddMediaToTimeline}
          onBranchFromSnapshot={(snapId) => {
            setVarBaseSnapshotId(snapId);
            handleInstantCreateVariation(snapId);
            setWorkspaceTab('variation');
            setIsLeftSidebarOpen(true);
          }}
          selectedSnapshotId={selectedHistorySnapshotId}
          onSelectSnapshot={handleSelectSnapshot}
          activeVariation={activeVariation}
          selectedVariationId={selectedVariationId}
          onSelectVariationId={(id) => {
            setSelectedVariationId(id);
            setIsCreatingVariation(false);
          }}
          isCreatingVariation={false}
          onToggleCreatingVariation={() => handleInstantCreateVariation()}
          onCreateVariation={handleCreateVariation}
          varName={varName}
          setVarName={setVarName}
          varAuthor={varAuthor}
          setVarAuthor={setVarAuthor}
          varBaseSnapshotId={varBaseSnapshotId}
          setVarBaseSnapshotId={setVarBaseSnapshotId}
          selectedBaseSnap={selectedBaseSnap}
          baseSnapshot={baseSnapshot}
          totalChangesCount={totalChangesCount}
          isBaseSnapshotOutdated={isBaseSnapshotOutdated}
          onSyncWithMain={handleSyncWithMain}
          onSubmitReview={handleSubmitReview}
          reviewMessage={reviewMessage}
          setReviewMessage={setReviewMessage}
          reviewSuccessMsg={reviewSuccessMsg || syncSuccessMsg}
          currentReview={currentReview}
          onSelectClip={handleSelectClipFromDiff}
          isOpen={isLeftSidebarOpen}
          onToggleOpen={() => setIsLeftSidebarOpen((prev) => !prev)}
          activeTimeline={activeDisplayTimeline}
          activeTab={workspaceTab}
          onTabChange={setWorkspaceTab}
        />

        {/* Center: Preview Player (16:9) + Resizable Timeline (~280px) taking all remaining width */}
        <main className="flex-1 flex flex-col h-full min-w-0 overflow-hidden bg-[#181818]">
          {/* Top: Clean 16:9 video preview stage */}
          <section className="flex-1 min-h-0 flex flex-col items-center justify-center p-4 overflow-hidden bg-[#181818]">
            <div className="w-full max-w-4xl h-full flex flex-col justify-center min-h-0">
              <PlayerView
                timeline={activeDisplayTimeline}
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
              timeline={activeDisplayTimeline}
              mediaList={project.media}
              editable={isTimelineEditable}
              onUpdateTimeline={isTimelineEditable ? handleUpdateVariationTimeline : undefined}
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

      {/* Send for Review Modal Dialog (Write a note & submit) */}
      {isReviewModalOpen && activeVariation && (
        <div className="fixed inset-0 bg-[#000000]/80 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitReview}
            className="bg-[#181818] border border-[#282828] rounded-2xl p-5 max-w-md w-full space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#282828] pb-3">
              <div>
                <h3 className="font-bold text-sm text-[#f4f4f4]">Send Variation for Review</h3>
                <p className="text-[11px] text-[#8e8e8e]">
                  {activeVariation.name} &bull; {totalChangesCount} change{totalChangesCount !== 1 ? 's' : ''} since base snapshot
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsReviewModalOpen(false)}
                className="text-[#8e8e8e] hover:text-[#ffffff] transition p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <label className="block text-[#8e8e8e] font-medium">
                Note for Lead (optional)
              </label>
              <textarea
                rows={4}
                value={reviewMessage}
                onChange={(e) => setReviewMessage(e.target.value)}
                placeholder="Write a note describing your edits or asking for feedback..."
                className="w-full bg-[#121212] border border-[#282828] rounded-xl px-3 py-2 text-xs text-[#f4f4f4] placeholder-[#8e8e8e]/60 focus:outline-none focus:border-[#4b4b4b] resize-none"
                autoFocus
              />
            </div>

            <div className="flex items-center justify-end space-x-2 pt-2 border-t border-[#282828]">
              <button
                type="button"
                onClick={() => setIsReviewModalOpen(false)}
                className="px-3 py-1.5 text-xs text-[#8e8e8e] hover:text-[#ffffff] transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-[#ffffff] hover:bg-[#e2e2e2] text-[#000000] font-semibold text-xs rounded-full transition shadow-sm flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{activeVariation.status === 'in-review' ? 'Resend for Review' : 'Send for Review'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Rebase Conflict Resolver Modal */}
      <RebaseConflictModal
        isOpen={pendingConflicts.length > 0}
        conflicts={pendingConflicts}
        leadAuthorName={latestSnapshot?.author}
        onCancel={() => setPendingConflicts([])}
        onResolve={executeSyncWithMain}
      />

      {/* Confirmation Toast when review is sent */}
      {reviewSuccessMsg && (
        <div className="fixed bottom-4 right-4 z-50 bg-[#181818] border border-[#282828] text-[#f4f4f5] rounded-xl px-3.5 py-2.5 shadow-2xl flex items-center gap-2 text-xs font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#4b9b74]" />
          <span>{reviewSuccessMsg}</span>
        </div>
      )}
    </div>
  );
}
