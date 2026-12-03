'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  FolderOpen,
  Film,
  History,
  GitMerge,
  GitBranch,
  Search,
  Plus,
  Play,
  Music,
  Check,
  X,
  RefreshCw,
  Send,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronDown,
  Upload,
  Loader2,
  FileText,
} from 'lucide-react';
import { MediaItem, Project, ReviewRequest, Snapshot, Timeline, Variation } from '@/lib/types';
import { saveMedia, getMediaUrl } from '@/lib/media';
import { diffTimelines } from '@/lib/diff';
import { DiffViewer } from './DiffViewer';

export type WorkspaceTab = 'media' | 'history' | 'review' | 'variation';

export interface EditorWorkspacePanelProps {
  role: 'Lead' | 'Collaborator';
  project: Project;
  mediaItems: MediaItem[];
  snapshots: Snapshot[];
  onMediaAdded: (items: MediaItem[]) => void;
  onAddMediaToTimeline?: (item: MediaItem) => void;
  // History tab props
  selectedSnapshotId?: string | null;
  onSelectSnapshot?: (selectedSnap: Snapshot | null, compareWithSnap: Snapshot | null) => void;
  onBranchFromSnapshot?: (snapshotId: string) => void;
  // Lead Review tab props
  selectedReviewId?: string | null;
  onSelectReviewId?: (id: string | null) => void;
  onCombineVariation?: (reviewId: string) => void;
  onRequestChanges?: (reviewId: string, note: string) => void;
  onSaveSnapshot?: () => void;
  // Collaborator Variation tab props
  activeVariation?: Variation | null;
  selectedVariationId?: string | null;
  onSelectVariationId?: (id: string) => void;
  isCreatingVariation?: boolean;
  onToggleCreatingVariation?: (creating: boolean) => void;
  onCreateVariation?: (e: React.FormEvent) => void;
  varName?: string;
  setVarName?: (val: string) => void;
  varAuthor?: string;
  setVarAuthor?: (val: string) => void;
  varBaseSnapshotId?: string;
  setVarBaseSnapshotId?: (val: string) => void;
  selectedBaseSnap?: Snapshot | null;
  baseSnapshot?: Snapshot | null;
  totalChangesCount?: number;
  isBaseSnapshotOutdated?: boolean;
  onSyncWithMain?: () => void;
  onSubmitReview?: (e: React.FormEvent) => void;
  reviewMessage?: string;
  setReviewMessage?: (val: string) => void;
  reviewSuccessMsg?: string | null;
  currentReview?: ReviewRequest | null;
  // Common compare & select props
  onSelectClip?: (clipId: string, time: number) => void;
  isOpen: boolean;
  onToggleOpen: () => void;
  activeTimeline: Timeline;
  activeTab?: WorkspaceTab;
  onTabChange?: (tab: WorkspaceTab) => void;
}

export function EditorWorkspacePanel({
  role,
  project,
  mediaItems,
  snapshots,
  onMediaAdded,
  onAddMediaToTimeline,
  selectedSnapshotId,
  onSelectSnapshot,
  onBranchFromSnapshot,
  selectedReviewId,
  onSelectReviewId,
  onCombineVariation,
  onRequestChanges,
  onSaveSnapshot,
  activeVariation,
  selectedVariationId,
  onSelectVariationId,
  isCreatingVariation = false,
  onToggleCreatingVariation,
  onCreateVariation,
  varName = '',
  setVarName,
  varAuthor = '',
  setVarAuthor,
  varBaseSnapshotId = '',
  setVarBaseSnapshotId,
  selectedBaseSnap,
  baseSnapshot,
  totalChangesCount = 0,
  isBaseSnapshotOutdated = false,
  onSyncWithMain,
  onSubmitReview,
  reviewMessage = '',
  setReviewMessage,
  reviewSuccessMsg,
  currentReview,
  onSelectClip,
  isOpen,
  onToggleOpen,
  activeTimeline,
  activeTab: controlledTab,
  onTabChange,
}: EditorWorkspacePanelProps) {
  // Tab state
  const defaultTab: WorkspaceTab = role === 'Lead' ? 'media' : 'media';
  const [internalTab, setInternalTab] = useState<WorkspaceTab>(defaultTab);
  const activeTab = controlledTab !== undefined ? controlledTab : internalTab;

  const handleTabClick = (tab: WorkspaceTab) => {
    if (!isOpen) {
      onToggleOpen();
    }
    if (onTabChange) onTabChange(tab);
    setInternalTab(tab);

    // Clear notification dots on tab open
    if (tab === 'review') {
      setReviewDotCount(0);
    } else if (tab === 'history') {
      setSnapshotDotCount(0);
    }
  };

  // Resizable panel width state (default 320px, min 280px, max 480px)
  const [panelWidth, setPanelWidth] = useState<number>(320);
  const [isResizing, setIsResizing] = useState<boolean>(false);
  const startXRef = useRef<number>(0);
  const startWidthRef = useRef<number>(320);

  const handleStartResize = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizing(true);
    startXRef.current = e.clientX;
    startWidthRef.current = panelWidth;
  };

  useEffect(() => {
    if (!isResizing) return;
    const handleMouseMove = (e: MouseEvent) => {
      const deltaX = e.clientX - startXRef.current;
      const newWidth = Math.max(280, Math.min(480, startWidthRef.current + deltaX));
      setPanelWidth(newWidth);
    };
    const handleMouseUp = () => {
      setIsResizing(false);
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  // Media Tab State
  const [searchQuery, setSearchQuery] = useState('');
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [previewMediaItem, setPreviewMediaItem] = useState<MediaItem | null>(null);

  // History Tab: "Compare with" selection
  const [historyCompareTargetId, setHistoryCompareTargetId] = useState<string>('prev');

  // Review Tab State
  const [requestChangeNote, setRequestChangeNote] = useState('');
  const [isRequestingChanges, setIsRequestingChanges] = useState(false);

  // Notifications & Toast State
  const [reviewDotCount, setReviewDotCount] = useState<number>(0);
  const [snapshotDotCount, setSnapshotDotCount] = useState<number>(0);
  const [toast, setToast] = useState<{ message: string; tab: WorkspaceTab } | null>(null);
  const prevReviewsLengthRef = useRef<number>(project.reviews.length);
  const prevSnapshotsLengthRef = useRef<number>(project.snapshots.length);
  const toastTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Media URLs map for previews
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});

  useEffect(() => {
    let isMounted = true;
    mediaItems.forEach((m) => {
      if (!mediaUrls[m.id]) {
        getMediaUrl(m.id)
          .then((url) => {
            if (isMounted && url) {
              setMediaUrls((prev) => ({ ...prev, [m.id]: url }));
            }
          })
          .catch(() => {});
      }
    });
    return () => {
      isMounted = false;
    };
  }, [mediaItems, mediaUrls]);

  // Listen for new review requests (Lead)
  useEffect(() => {
    if (role === 'Lead') {
      if (project.reviews.length > prevReviewsLengthRef.current) {
        const newReview = project.reviews[project.reviews.length - 1];
        if (newReview && newReview.status === 'open') {
          const v = project.variations.find((item) => item.id === newReview.variationId);
          const author = v?.author || 'Collaborator';
          if (activeTab !== 'review' || !isOpen) {
            setReviewDotCount((prev) => prev + 1);
          }
          // Show toast for 4 seconds
          showToast(`New review request from ${author}`, 'review');
        }
      }
    }
    prevReviewsLengthRef.current = project.reviews.length;
  }, [project.reviews, project.variations, role, activeTab, isOpen]);

  // Listen for new snapshots (Collaborator)
  useEffect(() => {
    if (role === 'Collaborator') {
      if (project.snapshots.length > prevSnapshotsLengthRef.current) {
        const newSnap = project.snapshots[project.snapshots.length - 1];
        if (newSnap) {
          if (activeTab !== 'history' || !isOpen) {
            setSnapshotDotCount((prev) => prev + 1);
          }
          // Show toast for 4 seconds
          showToast(`${newSnap.author} saved a new snapshot`, 'history');
        }
      }
    }
    prevSnapshotsLengthRef.current = project.snapshots.length;
  }, [project.snapshots, role, activeTab, isOpen]);

  const showToast = (message: string, tab: WorkspaceTab) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ message, tab });
    toastTimerRef.current = setTimeout(() => {
      setToast(null);
    }, 4000);
  };

  const handleToastView = () => {
    if (!toast) return;
    handleTabClick(toast.tab);
    setToast(null);
  };

  // Filtered media items
  const filteredMedia = useMemo(() => {
    if (!searchQuery.trim()) return mediaItems;
    const q = searchQuery.toLowerCase();
    return mediaItems.filter((m) => m.name.toLowerCase().includes(q));
  }, [mediaItems, searchQuery]);

  // Media drag & drop upload
  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (!e.dataTransfer.files || e.dataTransfer.files.length === 0) return;

    const files = Array.from(e.dataTransfer.files).filter((f) =>
      f.type.startsWith('video/') || f.type.startsWith('audio/') || f.name.match(/\.(mp4|mp3|wav|ogg|m4a|aac)$/i)
    );

    if (files.length === 0) {
      setStatusMsg('Please drop valid .mp4, .mp3, or .wav media files.');
      return;
    }

    setIsUploading(true);
    setStatusMsg(`Uploading ${files.length} file${files.length !== 1 ? 's' : ''}...`);

    try {
      const addedItems: MediaItem[] = [];
      for (const file of files) {
        const item = await saveMedia(file);
        addedItems.push(item);
      }
      onMediaAdded(addedItems);
      setStatusMsg(`Added ${addedItems.length} file${addedItems.length !== 1 ? 's' : ''} to Library.`);
      setTimeout(() => setStatusMsg(null), 3000);
    } catch (err: any) {
      setStatusMsg(`Upload failed: ${err.message || 'IndexedDB error'}`);
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || e.target.files.length === 0) return;
    const files = Array.from(e.target.files);
    setIsUploading(true);
    setStatusMsg(`Uploading ${files.length} file${files.length !== 1 ? 's' : ''}...`);

    try {
      const addedItems: MediaItem[] = [];
      for (const file of files) {
        const item = await saveMedia(file);
        addedItems.push(item);
      }
      onMediaAdded(addedItems);
      setStatusMsg(`Added ${addedItems.length} file${addedItems.length !== 1 ? 's' : ''} to Library.`);
      setTimeout(() => setStatusMsg(null), 3000);
    } catch (err: any) {
      setStatusMsg(`Upload failed: ${err.message || 'IndexedDB error'}`);
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Helper format time duration (0:04 or 12.4s)
  const formatDurationDisplay = (durSec: number) => {
    const mins = Math.floor(durSec / 60);
    const secs = Math.floor(durSec % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  // Lead review calculations & merge conflict detection
  const openReviews = project.reviews.filter((r) => r.status === 'open');
  const latestMainSnapshot = snapshots.length > 0 ? snapshots[snapshots.length - 1] : null;

  const hasMainDraftConflict = useMemo(() => {
    if (!project.masterDraft || !latestMainSnapshot) return false;
    const d = diffTimelines(latestMainSnapshot.timeline, project.masterDraft);
    return d.addedCount + d.modifiedCount + d.removedCount > 0;
  }, [project.masterDraft, latestMainSnapshot]);

  const selectedReview = selectedReviewId
    ? project.reviews.find((r) => r.id === selectedReviewId) || null
    : null;
  const selectedVariation = selectedReview
    ? project.variations.find((v) => v.id === selectedReview.variationId)
    : null;
  const reviewBaseSnap = selectedReview
    ? project.snapshots.find((s) => s.id === selectedReview.baseSnapshotId)
    : null;
  const effectiveBaseTimeline = reviewBaseSnap && reviewBaseSnap.timeline.clips.length > 0
    ? reviewBaseSnap.timeline
    : activeTimeline.clips.length > 0
      ? activeTimeline
      : snapshots[snapshots.length - 1]?.timeline || { clips: [] };

  const hasSnapshotClash = Boolean(
    selectedReview &&
    selectedReview.status === 'open' &&
    latestMainSnapshot &&
    latestMainSnapshot.id !== selectedReview.baseSnapshotId
  );

  const hasReviewConflict = Boolean(
    selectedReview &&
    selectedReview.status === 'open' &&
    (hasSnapshotClash || hasMainDraftConflict)
  );

  const conflictingClips = useMemo(() => {
    if (!hasReviewConflict || !selectedVariation) return [];
    const baseTl = reviewBaseSnap?.timeline || effectiveBaseTimeline;
    const mainDiff = diffTimelines(baseTl, activeTimeline);
    const varDiff = diffTimelines(baseTl, selectedVariation.timeline);

    const mainChanged = new Set(
      mainDiff.items.filter((i) => i.status !== 'unchanged').map((i) => i.clipId)
    );
    const mainChangedNames = new Set(
      mainDiff.items.filter((i) => i.status !== 'unchanged').map((i) => i.name)
    );

    const overlaps: string[] = [];
    varDiff.items
      .filter((i) => i.status !== 'unchanged')
      .forEach((i) => {
        if ((mainChanged.has(i.clipId) || mainChangedNames.has(i.name)) && !overlaps.includes(i.name)) {
          overlaps.push(i.name);
        }
      });
    return overlaps;
  }, [hasReviewConflict, selectedVariation, reviewBaseSnap, effectiveBaseTimeline, activeTimeline]);

  // History snapshot compare calculations
  const selectedSnap = selectedSnapshotId
    ? snapshots.find((s) => s.id === selectedSnapshotId) || null
    : null;

  const compareBaseForSnapshot = useMemo(() => {
    if (!selectedSnap) return null;
    if (historyCompareTargetId === 'prev') {
      const idx = snapshots.findIndex((s) => s.id === selectedSnap.id);
      return idx > 0 ? snapshots[idx - 1] : null;
    }
    return snapshots.find((s) => s.id === historyCompareTargetId) || null;
  }, [selectedSnap, historyCompareTargetId, snapshots]);

  // Tab Header titles
  const tabTitles: Record<WorkspaceTab, string> = {
    media: 'Library',
    history: 'History',
    review: 'Review',
    variation: 'Variation',
  };

  return (
    <div className="flex h-full select-none shrink-0 relative">
      {/* 1. Left Icon Rail (48px wide) */}
      <nav
        aria-label="Workspace Navigation"
        className="w-12 h-full bg-[#181818] border-r border-[#282828] flex flex-col justify-between items-center py-2.5 shrink-0 z-20"
      >
        {/* Top: Tab Icons */}
        <div className="flex flex-col items-center space-y-2 w-full px-1">
          {/* Media / Library Icon */}
          <button
            type="button"
            onClick={() => handleTabClick('media')}
            className={`relative w-9 h-9 rounded-xl flex items-center justify-center transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#181818] ${
              isOpen && activeTab === 'media'
                ? 'bg-[#242424] text-[#ffffff] shadow-sm'
                : 'text-[#8e8e8e] hover:text-[#ffffff] hover:bg-[#242424]'
            }`}
            title="Library (Media)"
            aria-label="Library (Media)"
          >
            <FolderOpen className="w-4 h-4" />
          </button>

          {/* History Icon */}
          <button
            type="button"
            onClick={() => handleTabClick('history')}
            className={`relative w-9 h-9 rounded-xl flex items-center justify-center transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#181818] ${
              isOpen && activeTab === 'history'
                ? 'bg-[#242424] text-[#ffffff] shadow-sm'
                : 'text-[#8e8e8e] hover:text-[#ffffff] hover:bg-[#242424]'
            }`}
            title={role === 'Collaborator' ? 'History (Read-only checkpoints)' : 'History (Snapshots)'}
            aria-label="History"
          >
            <History className="w-4 h-4" />
            {/* Notification Dot for Collaborator (New Lead Snapshot) */}
            {role === 'Collaborator' && snapshotDotCount > 0 && (
              <span className="absolute -top-1 -right-1 bg-[#ececef] text-[#121214] font-bold text-[9px] min-w-[15px] h-[15px] px-1 rounded-full flex items-center justify-center shadow-sm pointer-events-none">
                {snapshotDotCount > 9 ? '9+' : snapshotDotCount}
              </span>
            )}
          </button>

          {/* Lead: Review Icon | Collaborator: Variation Icon */}
          {role === 'Lead' ? (
            <button
              type="button"
              onClick={() => handleTabClick('review')}
              className={`relative w-9 h-9 rounded-xl flex items-center justify-center transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#181818] ${
                isOpen && activeTab === 'review'
                  ? 'bg-[#242424] text-[#ffffff] shadow-sm'
                  : 'text-[#8e8e8e] hover:text-[#ffffff] hover:bg-[#242424]'
              }`}
              title="Review (Review requests)"
              aria-label="Review requests"
            >
              <GitMerge className="w-4 h-4" />
              {/* Notification Dot for Lead (New Open Review Request) */}
              {reviewDotCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-[#ececef] text-[#121214] font-bold text-[9px] min-w-[15px] h-[15px] px-1 rounded-full flex items-center justify-center shadow-sm pointer-events-none">
                  {reviewDotCount > 9 ? '9+' : reviewDotCount}
                </span>
              )}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => handleTabClick('variation')}
              className={`relative w-9 h-9 rounded-xl flex items-center justify-center transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#181818] ${
                isOpen && activeTab === 'variation'
                  ? 'bg-[#242424] text-[#ffffff] shadow-sm'
                  : 'text-[#8e8e8e] hover:text-[#ffffff] hover:bg-[#242424]'
              }`}
              title="Variation (Private edit & review submission)"
              aria-label="Variation"
            >
              <GitBranch className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Bottom: Toggle Panel Collapse Button */}
        <div className="flex flex-col items-center w-full px-1">
          <button
            type="button"
            onClick={onToggleOpen}
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[#8e8e8e] hover:text-[#ffffff] hover:bg-[#242424] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
            title={isOpen ? 'Collapse panel' : 'Expand panel'}
            aria-label={isOpen ? 'Collapse panel' : 'Expand panel'}
          >
            {isOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
          </button>
        </div>
      </nav>

      {/* 2. Content Panel (Resizable between 280px and 480px, default 320px) */}
      {isOpen && (
        <div
          style={{ width: `${panelWidth}px` }}
          className="h-full bg-[#181818] border-r border-[#282828] flex flex-col min-w-0 relative z-10 overflow-hidden"
          onDragOver={(e) => {
            e.preventDefault();
            setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={handleDropFiles}
        >
          {/* Panel Top Header Bar */}
          <div className="h-11 px-3.5 border-b border-[#282828] flex items-center justify-between shrink-0 bg-[#181818]">
            <h2 className="text-sm font-semibold text-[#f4f4f4] tracking-tight">
              {tabTitles[activeTab]}
            </h2>
            <div className="flex items-center space-x-1">
              <button
                type="button"
                onClick={onToggleOpen}
                className="p-1 rounded-md text-[#8e8e8e] hover:text-[#ffffff] hover:bg-[#242424] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                title="Collapse sidebar panel"
              >
                <PanelLeftClose className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* TAB 1: MEDIA (LIBRARY) */}
          {activeTab === 'media' && (
            <div className="flex-1 flex flex-col min-h-0 overflow-hidden relative">
              {/* Top Search & Add Row */}
              <div className="p-3 border-b border-[#282828] flex items-center gap-2 shrink-0">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-[#8e8e8e] absolute left-2.5 top-2.5 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search project media..."
                    className="w-full bg-[#242424] border border-[#282828] rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-[#f4f4f4] placeholder-[#8e8e8e]/70 focus:outline-none focus:border-[#4b4b4b]"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2 top-2 text-[#8e8e8e] hover:text-[#ffffff]"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileInputChange}
                  accept="video/*,audio/*,.mp4,.mp3,.wav"
                  multiple
                  className="hidden"
                />

                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 bg-[#242424] hover:bg-[#2e2e2e] border border-[#282828] text-xs font-semibold text-[#f4f4f4] rounded-lg transition flex items-center gap-1 shrink-0 shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
                  title="Upload video (.mp4) or audio (.mp3, .wav)"
                >
                  {isUploading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>Add</span>
                </button>
              </div>

              {/* Status Message Banner if any */}
              {statusMsg && (
                <div className="px-3 py-1.5 bg-[#181818] border-b border-[#282828] text-[11px] text-[#93c5fd] flex items-center justify-between">
                  <span>{statusMsg}</span>
                  <button onClick={() => setStatusMsg(null)} className="text-[#8e8e8e] hover:text-[#ffffff]">
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* 2-Column Thumbnail Grid (Reference image inspiration) */}
              <div className="flex-1 overflow-y-auto p-3">
                {filteredMedia.length === 0 ? (
                  <div className="h-48 border border-dashed border-[#282828] rounded-xl flex flex-col items-center justify-center p-4 text-center text-xs text-[#8e8e8e]">
                    <Upload className="w-6 h-6 mb-2 opacity-50" />
                    <span>No media found</span>
                    <span className="text-[10px] text-[#8e8e8e]/70 mt-1">
                      Drag and drop .mp4, .mp3, or .wav files here or click Add.
                    </span>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5">
                    {filteredMedia.map((item) => {
                      const isAudio = Boolean(item.name.toLowerCase().match(/\.(mp3|wav|ogg|m4a|aac|flac)$/i));
                      const itemUrl = mediaUrls[item.id];
                      return (
                        <div
                          key={item.id}
                          className="group bg-[#242424] border border-[#282828] hover:border-[#3e3e3e] rounded-xl overflow-hidden transition flex flex-col justify-between select-none"
                        >
                          {/* Card Preview Area */}
                          <div className="relative aspect-video w-full bg-[#181818] overflow-hidden flex items-center justify-center">
                            {isAudio ? (
                              /* Audio Waveform Card Visualizer (like the user reference image!) */
                              <div className="w-full h-full bg-[#242424] border-b border-[#282828] flex items-center justify-center p-2 relative overflow-hidden">
                                <svg
                                  viewBox="0 0 100 40"
                                  className="w-full h-full opacity-90 text-[#34d399]"
                                  preserveAspectRatio="none"
                                >
                                  {/* Simulated Symmetric Waveform Path */}
                                  <path
                                    d="M 0 20 Q 5 8, 10 20 T 20 20 T 30 10 T 40 28 T 50 6 T 60 25 T 70 8 T 80 28 T 90 12 T 100 20"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.5"
                                    strokeLinecap="round"
                                  />
                                  <path
                                    d="M 0 20 Q 5 32, 10 20 T 20 20 T 30 30 T 40 12 T 50 34 T 60 15 T 70 32 T 80 12 T 90 28 T 100 20"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.5"
                                    strokeLinecap="round"
                                  />
                                </svg>
                              </div>
                            ) : (
                              /* Video Thumbnail Preview */
                              <div className="w-full h-full bg-[#181818] flex items-center justify-center relative">
                                {itemUrl ? (
                                  <video
                                    src={itemUrl}
                                    preload="auto"
                                    playsInline
                                    muted
                                    onLoadedMetadata={(e) => {
                                      const v = e.currentTarget;
                                      if (v.duration && isFinite(v.duration) && v.duration > 0.1) {
                                        try {
                                          v.currentTime = Math.min(0.5, v.duration * 0.15);
                                        } catch {
                                          // ignore seek errors on metadata load
                                        }
                                      }
                                    }}
                                    className="w-full h-full object-cover pointer-events-none"
                                  />
                                ) : (
                                  <div className="flex flex-col items-center justify-center text-[#8e8e8e]">
                                    <Film className="w-5 h-5 opacity-40 text-[#60a5fa]" />
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Duration Pill Badge at bottom-left */}
                            <div className="absolute bottom-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#000000]/80 text-[#f4f4f4] font-mono tabular-nums text-[10px] font-semibold tracking-tight shadow">
                              {formatDurationDisplay(item.duration)}
                            </div>

                            {/* Hover Quick Add to Timeline Button */}
                            {onAddMediaToTimeline && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onAddMediaToTimeline(item);
                                }}
                                className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 px-2 py-0.5 bg-[#ffffff] hover:bg-[#e2e2e6] text-[#000000] rounded text-[10px] font-bold transition shadow-md flex items-center gap-0.5"
                                title="Add to Timeline"
                              >
                                <Plus className="w-3 h-3" />
                                <span>Add</span>
                              </button>
                            )}
                          </div>

                          {/* Card Footer: Icon + Filename */}
                          <div className="p-2 flex items-center gap-1.5 min-w-0 bg-[#242424]">
                            <button
                              type="button"
                              onClick={() => setPreviewMediaItem(item)}
                              className="text-[#8e8e8e] hover:text-[#ffffff] transition shrink-0"
                              title={`Preview ${item.name}`}
                            >
                              {isAudio ? (
                                <Music className="w-3 h-3 text-[#8e8e8e]" />
                              ) : (
                                <Play className="w-3 h-3 text-[#8e8e8e] fill-current" />
                              )}
                            </button>
                            <span className="text-[11px] text-[#f4f4f4] font-medium truncate" title={item.name}>
                              {item.name}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Drag Drop Overlay */}
              {isDraggingOver && (
                <div className="absolute inset-0 bg-[#181818]/90 border-2 border-dashed border-[#5b8def] z-30 flex flex-col items-center justify-center p-4 text-center pointer-events-none">
                  <Upload className="w-8 h-8 text-[#5b8def] mb-2 animate-bounce" />
                  <span className="font-semibold text-sm text-[#ffffff]">Drop files to add to Library</span>
                  <span className="text-xs text-[#8e8e8e] mt-1">Accepts .mp4 video, .mp3 and .wav audio</span>
                </div>
              )}

              {/* Quick Preview Modal if active */}
              {previewMediaItem && (
                <div className="absolute inset-x-2 bottom-2 bg-[#121212] border border-[#282828] rounded-xl p-2.5 shadow-2xl z-40 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[#ffffff]">
                    <span className="truncate font-semibold text-[11px]">{previewMediaItem.name}</span>
                    <button
                      type="button"
                      onClick={() => setPreviewMediaItem(null)}
                      className="text-[#8e8e8e] hover:text-[#ffffff]"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {mediaUrls[previewMediaItem.id] && (
                    previewMediaItem.name.match(/\.(mp3|wav|ogg|m4a|aac|flac)$/i) ? (
                      <audio src={mediaUrls[previewMediaItem.id]} controls autoPlay className="w-full h-8" />
                    ) : (
                      <video src={mediaUrls[previewMediaItem.id]} controls autoPlay className="w-full max-h-40 rounded object-contain bg-black" />
                    )
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: HISTORY */}
          {activeTab === 'history' && (
            <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-3 space-y-4">
              {/* Snapshots List */}
              <div className="space-y-2">
                <div className="text-[11px] text-[#8e8e8e] flex items-center justify-between font-medium">
                  <span>Checkpoints ({snapshots.length})</span>
                  <span>{role === 'Collaborator' ? 'Read-only' : 'Lead log'}</span>
                </div>

                {[...snapshots].reverse().map((snap, idx) => {
                  const isSelected = selectedSnapshotId === snap.id;
                  const isLatest = idx === 0;

                  return (
                    <div
                      key={snap.id}
                      onClick={() => {
                        if (isSelected) {
                          onSelectSnapshot?.(null, null);
                        } else {
                          onSelectSnapshot?.(snap, compareBaseForSnapshot);
                        }
                      }}
                      className={`p-2.5 rounded-xl border cursor-pointer transition select-none flex flex-col gap-1 ${
                        isSelected
                          ? 'border-[#525252] bg-[#242424]'
                          : 'border-[#282828] bg-[#121212] hover:border-[#3e3e3e]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-semibold text-[#ffffff] truncate">
                          {snap.message}
                        </span>
                        {isLatest && (
                          <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-[#242424] text-[#8e8e8e] border border-[#282828] font-medium shrink-0">
                            Latest
                          </span>
                        )}
                      </div>

                      <div className="text-[10px] text-[#8e8e8e] flex items-center justify-between gap-2">
                        <span className="truncate">
                          {snap.author} · {new Date(snap.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {snap.timeline.clips.length} clip{snap.timeline.clips.length !== 1 ? 's' : ''}
                        </span>
                        {role === 'Collaborator' && onBranchFromSnapshot && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onBranchFromSnapshot(snap.id);
                            }}
                            className="text-[#5b8def] hover:underline font-semibold shrink-0"
                            title="Branch new variation from this snapshot"
                          >
                            Branch
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Selected Snapshot Diff Section (if row selected) */}
              {selectedSnap && (
                <div className="border-t border-[#282828] pt-3 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#ffffff]">Snapshot Diff</span>
                    {/* Compare with select */}
                    <div className="flex items-center gap-1.5 text-[11px] text-[#8e8e8e]">
                      <span>Compare with:</span>
                      <select
                        value={historyCompareTargetId}
                        onChange={(e) => {
                          setHistoryCompareTargetId(e.target.value);
                          const target = e.target.value === 'prev'
                            ? (snapshots.findIndex((s) => s.id === selectedSnap.id) > 0 ? snapshots[snapshots.findIndex((s) => s.id === selectedSnap.id) - 1] : null)
                            : snapshots.find((s) => s.id === e.target.value) || null;
                          onSelectSnapshot?.(selectedSnap, target);
                        }}
                        className="bg-[#121212] border border-[#282828] rounded px-1.5 py-0.5 text-[#ffffff] text-[10px]"
                      >
                        <option value="prev">Previous snapshot</option>
                        {snapshots
                          .filter((s) => s.id !== selectedSnap.id)
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.message}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  {/* Change Cards using DiffViewer */}
                  <DiffViewer
                    baseTimeline={compareBaseForSnapshot?.timeline || { clips: [] }}
                    variationTimeline={selectedSnap.timeline}
                    onSelectClip={onSelectClip}
                  />
                </div>
              )}
            </div>
          )}

          {/* TAB 3: REVIEW (LEAD ONLY) */}
          {activeTab === 'review' && role === 'Lead' && (
            <div className="flex-1 flex flex-col min-h-0 justify-between">
              {/* Requests List & Diff Details */}
              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                <div className="text-[11px] text-[#8e8e8e] font-medium flex items-center justify-between">
                  <span>Review Requests ({project.reviews.length})</span>
                  <span>{openReviews.length} open</span>
                </div>

                {/* Review Requests Cards */}
                {project.reviews.length === 0 ? (
                  <div className="p-4 border border-dashed border-[#282828] rounded-xl text-center text-xs text-[#8e8e8e]">
                    No review requests submitted yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {[...project.reviews].reverse().map((rev) => {
                      const isSelected = selectedReviewId === rev.id;
                      const revVariation = project.variations.find((v) => v.id === rev.variationId);
                      const variationName = revVariation?.name || 'Variation Cut';
                      const revAuthor = revVariation?.author || 'Collaborator';

                      return (
                        <div
                          key={rev.id}
                          onClick={() => {
                            if (isSelected) {
                              onSelectReviewId?.(null);
                            } else {
                              onSelectReviewId?.(rev.id);
                            }
                          }}
                          className={`p-2.5 rounded-xl border cursor-pointer transition select-none flex flex-col gap-1.5 ${
                            isSelected
                              ? 'border-[#525252] bg-[#242424]'
                              : 'border-[#282828] bg-[#121212] hover:border-[#3e3e3e]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-semibold text-[#ffffff] truncate">
                              {variationName}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {rev.status === 'open' && ((latestMainSnapshot && latestMainSnapshot.id !== rev.baseSnapshotId) || hasMainDraftConflict) && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded font-medium bg-[#b85c62]/10 text-[#dfa2a6] border border-[#b85c62]/25">
                                  Conflict
                                </span>
                              )}
                              <span
                                className={`text-[10px] px-1.5 py-0.5 rounded font-medium capitalize shrink-0 ${
                                  rev.status === 'open'
                                    ? 'bg-[#4b9b74]/10 text-[#86cfb0] border border-[#4b9b74]/25'
                                    : rev.status === 'combined'
                                    ? 'bg-[#242424] text-[#a1a1aa] border border-[#323236]'
                                    : 'bg-[#c49552]/10 text-[#dec08f] border border-[#c49552]/25'
                                }`}
                              >
                                {rev.status.replace('-', ' ')}
                              </span>
                            </div>
                          </div>

                          <div className="text-[10px] text-[#8e8e8e]">
                            by <strong className="text-[#ffffff]">{revAuthor}</strong>
                          </div>

                          {rev.message && (
                            <p className="text-[11px] text-[#e2e2e6] italic bg-[#000000]/60 p-1.5 rounded border border-[#282828]">
                              &ldquo;{rev.message}&rdquo;
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Selected Review Details & DiffViewer */}
                {selectedReview && selectedVariation && (
                  <div className="border-t border-[#282828] pt-3 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#ffffff]">
                        Review Diff: {selectedVariation.name}
                      </span>
                    </div>

                    {/* Inline Merge Conflict Banner */}
                    {hasReviewConflict && (
                      <div className="p-3 bg-[#161616] border border-[#b85c62]/35 rounded-xl space-y-2 text-xs">
                        <div className="flex items-center gap-2 font-medium text-[#dfa2a6]">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {hasSnapshotClash
                              ? 'Merge conflict · Main has moved ahead'
                              : 'Merge conflict · Unsaved edits on Main'}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#a1a1aa] leading-relaxed">
                          {hasSnapshotClash
                            ? `This variation branched from "${reviewBaseSnap?.message || 'an earlier snapshot'}", but Main is now on "${latestMainSnapshot?.message}". Collaborator must click "Sync with main" to rebase before combining.`
                            : 'You have uncommitted edits on the Main timeline. Save a Main snapshot first so the collaborator can rebase cleanly onto your edits.'}
                        </p>
                        {conflictingClips.length > 0 && (
                          <div className="text-[11px] text-[#d4d4d8] bg-[#121212] border border-[#262626] rounded-lg px-2.5 py-1.5">
                            Both edited: <span className="font-mono text-[#dfa2a6]">{conflictingClips.join(', ')}</span>
                          </div>
                        )}
                        {!hasSnapshotClash && hasMainDraftConflict && onSaveSnapshot && (
                          <button
                            type="button"
                            onClick={onSaveSnapshot}
                            className="w-full py-1.5 bg-[var(--bg-raised)] hover:bg-[#2c2c30] text-[var(--text)] border border-[#36363a] font-medium text-[11px] rounded-lg transition"
                          >
                            Save Main snapshot first
                          </button>
                        )}
                      </div>
                    )}

                    <DiffViewer
                      baseTimeline={effectiveBaseTimeline}
                      variationTimeline={selectedVariation.timeline}
                      onSelectClip={onSelectClip}
                      resolvedConflicts={selectedVariation.resolvedConflicts}
                    />

                    {/* Change request note input when active */}
                    {isRequestingChanges && selectedReview.status === 'open' && (
                      <div className="p-3 bg-[#121212] border border-[#282828] rounded-xl space-y-2 text-xs">
                        <label className="block text-[#8e8e8e] font-medium">Feedback Note</label>
                        <textarea
                          value={requestChangeNote}
                          onChange={(e) => setRequestChangeNote(e.target.value)}
                          placeholder="e.g. Trim 2 seconds off the intro transition..."
                          rows={2}
                          className="w-full bg-[#121212] border border-[#282828] rounded-md p-2 text-xs text-[#ffffff] focus:outline-none focus:border-[#5b8def]"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setIsRequestingChanges(false)}
                            className="px-2.5 py-1 text-xs text-[#8e8e8e] hover:text-[#ffffff]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onRequestChanges?.(selectedReview.id, requestChangeNote);
                              setIsRequestingChanges(false);
                            }}
                            className="px-3 py-1 bg-[#c9605f] hover:bg-[#b05251] text-[#ffffff] font-semibold rounded text-xs"
                          >
                            Submit Feedback
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Pinned Bottom Actions Bar for Review */}
              {selectedReview && selectedReview.status === 'open' && (
                <div className="p-3 border-t border-[#282828] bg-[#181818] flex items-center justify-between gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsRequestingChanges(!isRequestingChanges)}
                    className="flex-1 py-1.5 bg-[#1e1e1e] hover:bg-[#242424] text-[#dfa2a6] border border-[#2e2e32] font-medium text-xs rounded-lg transition"
                  >
                    Request changes
                  </button>
                  <button
                    type="button"
                    disabled={hasReviewConflict}
                    onClick={() => onCombineVariation?.(selectedReview.id)}
                    title={
                      hasReviewConflict
                        ? 'Resolve merge conflict before combining'
                        : 'Combine this variation into Main'
                    }
                    className={`flex-1 py-1.5 font-semibold text-xs rounded-lg transition shadow-sm ${
                      hasReviewConflict
                        ? 'bg-[#242424] text-[#71717a] border border-[#2e2e32] cursor-not-allowed'
                        : 'bg-[#f4f4f5] hover:bg-[#e4e4e7] text-[#121212]'
                    }`}
                  >
                    {hasReviewConflict ? 'Conflict — Blocked' : 'Combine'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 4: VARIATION (COLLABORATOR ONLY) */}
          {activeTab === 'variation' && role === 'Collaborator' && (
            <div className="flex-1 flex flex-col min-h-0 justify-between">
              <div className="flex-1 overflow-y-auto p-3 space-y-3">
                {/* Outdated Base Snapshot Sync Banner */}
                {isBaseSnapshotOutdated && onSyncWithMain && (
                  <div className="p-2.5 bg-[#161616] border border-[#c49552]/35 rounded-xl flex items-center justify-between gap-2 text-xs">
                    <span className="text-[#dec08f] text-[11px]">
                      New snapshot available from Lead.
                    </span>
                    <button
                      type="button"
                      onClick={onSyncWithMain}
                      className="px-2.5 py-1 bg-[#262626] hover:bg-[#303034] border border-[#3a3a3e] text-[#f4f4f5] font-medium text-[10px] rounded-md shrink-0 transition"
                    >
                      Sync with main
                    </button>
                  </div>
                )}

                {/* Fallback if no active variation exists yet (1-click instant start, no name form) */}
                {!activeVariation && onCreateVariation ? (
                  <div className="space-y-3 text-xs bg-[#161616] p-3.5 rounded-xl border border-[#262626] text-center">
                    <p className="text-[#8e8e8e] text-[11px]">
                      Ready to start your variation cut from Lead&apos;s timeline.
                    </p>
                    <button
                      type="button"
                      onClick={(e) => onCreateVariation(e as any)}
                      className="w-full py-2 bg-[#f4f4f5] hover:bg-[#e4e4e7] text-[#121212] font-semibold rounded-lg text-xs transition"
                    >
                      Start Variation
                    </button>
                  </div>
                ) : (
                  /* Active Variation View */
                  activeVariation && (
                    <div className="space-y-3">
                      {/* Variation Selector if multiple variations exist */}
                      {project.variations.length > 1 && onSelectVariationId && (
                        <div className="flex items-center gap-2">
                          <select
                            value={selectedVariationId || activeVariation.id}
                            onChange={(e) => onSelectVariationId(e.target.value)}
                            className="flex-1 bg-[#242424] border border-[#282828] rounded-lg px-2 py-1.5 text-xs text-[#f4f4f4]"
                          >
                            {project.variations.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.name} ({v.status})
                              </option>
                            ))}
                          </select>
                          {onToggleCreatingVariation && (
                            <button
                              type="button"
                              onClick={() => onToggleCreatingVariation(true)}
                              className="p-1.5 bg-[#242424] hover:bg-[#2e2e2e] border border-[#282828] rounded-lg text-[#f4f4f4]"
                              title="New variation"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between">
                        <div className="min-w-0">
                          <span className="font-semibold text-xs text-[#f4f4f4] block truncate">
                            {activeVariation.name}
                          </span>
                          <span className="text-[10px] text-[#8e8e8e] block truncate">
                            Base: {baseSnapshot?.message || 'Initial cut'}
                          </span>
                        </div>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded font-medium capitalize shrink-0 ${
                            activeVariation.status === 'editing'
                              ? 'bg-[#242424] text-[#d4d4d8] border border-[#323236]'
                              : activeVariation.status === 'combined'
                              ? 'bg-[#4b9b74]/10 text-[#86cfb0] border border-[#4b9b74]/25'
                              : 'bg-[#c49552]/10 text-[#dec08f] border border-[#c49552]/25'
                          }`}
                        >
                          {activeVariation.status.replace('-', ' ')}
                        </span>
                      </div>

                      {/* Review Success Banner */}
                      {reviewSuccessMsg && (
                        <div className="p-2.5 bg-[#161616] border border-[#4b9b74]/30 rounded-xl text-[11px] text-[#86cfb0] flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{reviewSuccessMsg}</span>
                        </div>
                      )}

                      {/* Lead Feedback Note if Changes Requested */}
                      {currentReview?.status === 'changes-requested' && currentReview.note && (
                        <div className="p-2.5 bg-[#161616] border border-[#b85c62]/30 rounded-xl space-y-1 text-[11px]">
                          <span className="font-medium text-[#dfa2a6] block">Lead requested changes:</span>
                          <p className="text-[#d4d4d8]">&ldquo;{currentReview.note}&rdquo;</p>
                        </div>
                      )}

                      {/* Diff against base snapshot */}
                      {baseSnapshot && (
                        <div className="space-y-2">
                          <span className="text-[11px] font-medium text-[#8e8e8e] block">
                            Your changes since &ldquo;{baseSnapshot.message}&rdquo;
                          </span>
                          <DiffViewer
                            baseTimeline={baseSnapshot.timeline}
                            variationTimeline={activeVariation.timeline}
                            onSelectClip={onSelectClip}
                            resolvedConflicts={activeVariation.resolvedConflicts}
                          />
                        </div>
                      )}

                      {/* Note / Review submission message textarea */}
                      {activeVariation.status !== 'combined' && setReviewMessage && (
                        <div className="space-y-1.5 text-xs">
                          <label className="block text-[#8e8e8e] text-[11px] font-medium">
                            Note for Lead
                          </label>
                          <textarea
                            rows={3}
                            value={reviewMessage}
                            onChange={(e) => setReviewMessage(e.target.value)}
                            placeholder="Write a note describing your edits or asking for feedback..."
                            className="w-full bg-[#121212] border border-[#282828] rounded-lg px-2.5 py-2 text-xs text-[#f4f4f4] placeholder-[#8e8e8e]/60 focus:outline-none focus:border-[#4b4b4b] resize-none"
                          />
                        </div>
                      )}
                    </div>
                  )
                )}
              </div>

              {/* Pinned Bottom: Send for Review Button */}
              {activeVariation && activeVariation.status !== 'combined' && onSubmitReview && (
                <div className="p-3 border-t border-[#282828] bg-[#181818] shrink-0">
                  <button
                    type="button"
                    onClick={(e) => onSubmitReview(e as any)}
                    className="w-full py-2 bg-[#ffffff] hover:bg-[#e2e2e6] text-[#000000] font-semibold text-xs rounded-lg transition shadow-sm flex items-center justify-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{activeVariation.status === 'in-review' ? 'Resend for review' : 'Send for review'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Draggable Column Resizer Handle on right border */}
          <div
            onMouseDown={handleStartResize}
            className={`absolute top-0 bottom-0 right-0 w-1 cursor-col-resize hover:w-1.5 hover:bg-[#5b8def] transition-all z-30 select-none ${
              isResizing ? 'w-1.5 bg-[#5b8def]' : ''
            }`}
            title="Drag to resize panel"
          />
        </div>
      )}

      {/* 4. Bottom Corner Toast Notification (4 seconds duration) */}
      {toast && (
        <div
          role="alert"
          className="fixed bottom-4 left-16 z-50 bg-[#242424] border border-[#282828] text-[#ffffff] rounded-xl px-3.5 py-2.5 shadow-2xl flex items-center gap-3 text-xs animate-in fade-in slide-in-from-bottom-2 duration-200"
        >
          <div className="w-2 h-2 rounded-full bg-[#ececef] shrink-0" />
          <span className="font-medium text-[12px]">{toast.message}</span>
          <div className="flex items-center gap-1.5 ml-1">
            <button
              type="button"
              onClick={handleToastView}
              className="px-2 py-0.5 bg-[#ffffff] hover:bg-[#e2e2e6] text-[#000000] font-semibold rounded text-[11px] transition shadow-sm"
            >
              View
            </button>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-1 text-[#8e8e8e] hover:text-[#ffffff] transition rounded"
              title="Dismiss"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
