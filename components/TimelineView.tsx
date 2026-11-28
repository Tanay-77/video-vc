'use client';

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  ZoomIn,
  ZoomOut,
  Volume2,
  VolumeX,
  Undo2,
  Redo2,
  Magnet,
  Scissors,
  Copy,
  Trash2,
  ArrowLeftToLine,
  AlertTriangle,
  Plus,
  Film,
  Clapperboard,
  SlidersHorizontal,
  Music,
  MoreHorizontal,
  ChevronDown,
  ChevronUp,
  X,
  FileCode,
  Check,
} from 'lucide-react';
import { Clip, MediaItem, Timeline, TrackType } from '../lib/types';
import { hasTrackOverlaps, preventOverlaps } from '../lib/vc';
import { diffTimelines, DiffResult, ClipDiffItem } from '../lib/diff';
import { getMediaUrl } from '../lib/media';

// Module-level thumbnail cache so React Strict Mode remounts & timeline edits never drop extracted frames
const timelineThumbCache = new Map<string, string[]>();
const timelineThumbInFlight = new Map<string, Promise<string[]>>();

async function extractVideoThumbFrames(mediaId: string): Promise<string[]> {
  const cached = timelineThumbCache.get(mediaId);
  if (cached && cached.length > 0) return cached;

  const existingPromise = timelineThumbInFlight.get(mediaId);
  if (existingPromise) return existingPromise;

  const promise = (async (): Promise<string[]> => {
    try {
      const url = await getMediaUrl(mediaId);
      if (!url) return [];

      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      if (!url.startsWith('blob:') && !url.startsWith('data:')) {
        video.crossOrigin = 'anonymous';
      }
      video.src = url;
      video.load();

      await new Promise<void>((resolve) => {
        if (video.readyState >= 2) {
          resolve();
          return;
        }
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          video.removeEventListener('loadeddata', finish);
          video.removeEventListener('canplay', finish);
          video.removeEventListener('error', finish);
          resolve();
        };
        const timer = setTimeout(finish, 4000);
        video.addEventListener('loadeddata', finish);
        video.addEventListener('canplay', finish);
        video.addEventListener('error', finish);
      });

      if (video.readyState < 1) return [];

      const dur = video.duration && isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 72;
      const ctx = canvas.getContext('2d');
      if (!ctx) return [];

      const ratios = [0.05, 0.22, 0.4, 0.58, 0.76, 0.92];
      const targets = dur > 0
        ? ratios.map((r) => Math.min(Math.max(0, dur - 0.05), Math.max(0.05, dur * r)))
        : [0.05];
      const frames: string[] = [];

      for (const target of targets) {
        const captured = await new Promise<string | null>((resolve) => {
          let settled = false;
          const tryDraw = () => {
            try {
              if (video.videoWidth > 0 && video.videoHeight > 0) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                return canvas.toDataURL('image/jpeg', 0.65);
              }
            } catch {
              // ignore draw/canvas errors
            }
            return null;
          };

          const finish = (useDraw = true) => {
            if (settled) return;
            settled = true;
            clearTimeout(seekTimer);
            video.removeEventListener('seeked', onSeeked);
            resolve(useDraw ? tryDraw() : null);
          };

          const onSeeked = () => finish(true);
          const seekTimer = setTimeout(() => finish(true), 900);
          video.addEventListener('seeked', onSeeked);

          try {
            if (Math.abs((video.currentTime || 0) - target) < 0.02 && video.readyState >= 2) {
              requestAnimationFrame(() => finish(true));
            } else {
              video.currentTime = target;
            }
          } catch {
            finish(false);
          }
        });

        if (captured) frames.push(captured);
      }

      if (frames.length > 0) {
        timelineThumbCache.set(mediaId, frames);
      }
      return frames;
    } catch {
      return [];
    } finally {
      timelineThumbInFlight.delete(mediaId);
    }
  })();

  timelineThumbInFlight.set(mediaId, promise);
  return promise;
}

interface TimelineViewProps {
  timeline: Timeline;
  mediaList?: MediaItem[];
  editable?: boolean;
  onUpdateTimeline?: (timeline: Timeline) => void;
  title?: string;
  time?: number;
  onTime?: (t: number) => void;
  isPlaying?: boolean;
  onPlayingChange?: (playing: boolean) => void;
  isVideoMuted?: boolean;
  onVideoMutedChange?: (muted: boolean) => void;
  className?: string;
  compareMode?: boolean;
  compareBaseTimeline?: Timeline | null;
  onExitCompare?: () => void;
  highlightClipId?: string | null;
}

const TRACK_ICONS: Record<TrackType, React.ReactNode> = {
  V2: <Clapperboard className="w-3.5 h-3.5 text-[#4ade80] shrink-0" />,
  V1: <Film className="w-3.5 h-3.5 text-[#60a5fa] shrink-0" />,
  A1: <Music className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />,
  CC: <SlidersHorizontal className="w-3.5 h-3.5 text-[#a78bfa] shrink-0" />,
};

const TRACKS: {
  id: TrackType;
  label: string;
  desc: string;
  bg: string;
  border: string;
  clipBg: string;
  badgeBg: string;
  badgeText: string;
  badgeBorder: string;
}[] = [
  {
    id: 'V2',
    label: 'V2',
    desc: 'Overlays & B-Roll',
    bg: 'bg-[#121212]',
    border: 'border-[#282828]',
    clipBg: 'bg-[#183828] hover:bg-[#1e4632] border border-[#25573e] text-[#f0fdf4]',
    badgeBg: 'bg-[#14532d]/50',
    badgeText: 'text-[#86efac]',
    badgeBorder: 'border-[#166534]/60',
  },
  {
    id: 'V1',
    label: 'V1',
    desc: 'Primary Storyline',
    bg: 'bg-[#121212]',
    border: 'border-[#282828]',
    clipBg: 'bg-[#1a1a1a] hover:bg-[#222222] border border-[#303030] text-[#f4f4f4]',
    badgeBg: 'bg-[#242424]',
    badgeText: 'text-[#d4d4d4]',
    badgeBorder: 'border-[#383838]',
  },
  {
    id: 'A1',
    label: 'A1',
    desc: 'Audio & Music',
    bg: 'bg-[#121212]',
    border: 'border-[#282828]',
    clipBg: 'bg-[#113a46] hover:bg-[#154857] border border-[#1d5b6d] text-[#f0f9ff]',
    badgeBg: 'bg-[#155e75]/50',
    badgeText: 'text-[#67e8f9]',
    badgeBorder: 'border-[#0e7490]/60',
  },
  {
    id: 'CC',
    label: 'CC',
    desc: 'Effects & Titles',
    bg: 'bg-[#121212]',
    border: 'border-[#282828]',
    clipBg: 'bg-[#3c336b] hover:bg-[#493e82] border border-[#5b4d9e] text-[#fdf4ff]',
    badgeBg: 'bg-[#4c1d95]/50',
    badgeText: 'text-[#c4b5fd]',
    badgeBorder: 'border-[#5b21b6]/60',
  },
];

const TRACK_HEIGHT = 56; // 14 Tailwind units = 56px

interface DragState {
  mode: 'move' | 'trim-left' | 'trim-right';
  clipId: string;
  startMouseX: number;
  startMouseY: number;
  initialStart: number;
  initialDur: number;
  initialSourceIn: number;
  initialSourceOut: number;
  initialSpeed: number;
  initialTrack: TrackType;
  currentStart: number;
  currentDur: number;
  currentSourceIn: number;
  currentSourceOut: number;
  currentTrack: TrackType;
}

export function TimelineView({
  timeline,
  mediaList = [],
  editable = false,
  onUpdateTimeline,
  title,
  time: propTime,
  onTime,
  isPlaying: propIsPlaying,
  onPlayingChange,
  isVideoMuted = true,
  onVideoMutedChange,
  className,
  compareMode = false,
  compareBaseTimeline = null,
  onExitCompare,
  highlightClipId = null,
}: TimelineViewProps) {
  const [pxPerSec, setPxPerSec] = useState<number>(45);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [isAddingClip, setIsAddingClip] = useState<boolean>(false);
  const [internalTime, setInternalTime] = useState<number>(0);
  const [localIsPlaying, setLocalIsPlaying] = useState<boolean>(false);
  const isPlaying = propIsPlaying !== undefined ? propIsPlaying : localIsPlaying;
  const setIsPlaying = useCallback((val: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof val === 'function' ? val(propIsPlaying !== undefined ? propIsPlaying : localIsPlaying) : val;
    if (onPlayingChange) {
      onPlayingChange(next);
    } else {
      setLocalIsPlaying(next);
    }
  }, [propIsPlaying, localIsPlaying, onPlayingChange]);
  const [snappingEnabled, setSnappingEnabled] = useState<boolean>(true);
  const [isMoreOpen, setIsMoreOpen] = useState<boolean>(false);
  const [isClipPropertiesExpanded, setIsClipPropertiesExpanded] = useState<boolean>(false);

  // Undo / Redo history stacks
  const [undoStack, setUndoStack] = useState<Timeline[]>([]);
  const [redoStack, setRedoStack] = useState<Timeline[]>([]);

  // Dragging state for move & trim
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [isScrubbing, setIsScrubbing] = useState<boolean>(false);

  // New clip form state
  const [newTrack, setNewTrack] = useState<TrackType>('V1');
  const [newName, setNewName] = useState<string>('New Clip');
  const [newMediaId, setNewMediaId] = useState<string>('');
  const [newStart, setNewStart] = useState<number>(0);
  const [newDur, setNewDur] = useState<number>(5);
  const [newSpeed, setNewSpeed] = useState<number>(1.0);

  const rulerRef = useRef<HTMLDivElement>(null);
  const tracksContainerRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  // Extracted video thumbnail strips cached per mediaId
  const [mediaThumbs, setMediaThumbs] = useState<Record<string, string[]>>(() => {
    const initial: Record<string, string[]> = {};
    timelineThumbCache.forEach((frames, id) => {
      initial[id] = frames;
    });
    return initial;
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    let active = true;

    const videoMediaIds = Array.from(
      new Set(
        timeline.clips
          .filter((c) => c.track === 'V1' || c.track === 'V2')
          .map((c) => c.mediaId || mediaList.find((m) => m.name === c.name)?.id || null)
          .filter((id): id is string => Boolean(id))
      )
    );

    videoMediaIds.forEach((mediaId) => {
      const cached = timelineThumbCache.get(mediaId);
      if (cached && cached.length > 0) {
        setMediaThumbs((prev) => (prev[mediaId] === cached ? prev : { ...prev, [mediaId]: cached }));
        return;
      }

      extractVideoThumbFrames(mediaId).then((frames) => {
        if (!active || frames.length === 0) return;
        setMediaThumbs((prev) => ({ ...prev, [mediaId]: frames }));
      });
    });

    return () => {
      active = false;
    };
  }, [timeline.clips, mediaList]);

  // Current playhead time
  const currentTime = propTime !== undefined ? propTime : internalTime;

  // Calculate diff when in compare mode
  const diffResult = useMemo<DiffResult | null>(() => {
    if (!compareMode || !compareBaseTimeline) return null;
    return diffTimelines(compareBaseTimeline, timeline);
  }, [compareMode, compareBaseTimeline, timeline]);

  // Calculate total timeline length in seconds
  const maxTime = Math.max(
    15,
    ...timeline.clips.map((c) => c.start + c.dur + 2),
    ...(compareBaseTimeline ? compareBaseTimeline.clips.map((c) => c.start + c.dur + 2) : [])
  );

  // Auto-scroll to highlighted clip when specified
  useEffect(() => {
    if (!highlightClipId) return;
    const clip = timeline.clips.find((c) => c.id === highlightClipId) ||
      compareBaseTimeline?.clips.find((c) => c.id === highlightClipId);
    if (clip && scrollContainerRef.current) {
      const targetLeft = clip.start * pxPerSec;
      scrollContainerRef.current.scrollTo({
        left: Math.max(0, targetLeft - 80),
        behavior: 'smooth',
      });
      setSelectedClipId(clip.id);
    }
  }, [highlightClipId, pxPerSec, timeline.clips, compareBaseTimeline]);

  // Click outside listener for More menu
  useEffect(() => {
    if (!isMoreOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setIsMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isMoreOpen]);

  const updateTime = useCallback((t: number) => {
    const clamped = Math.max(0, Math.min(maxTime, t));
    const rounded = parseFloat(clamped.toFixed(2));
    if (onTime) {
      onTime(rounded);
    } else {
      setInternalTime(rounded);
    }
  }, [maxTime, onTime]);

  // Helper to commit a timeline change with undo history
  const commitTimelineChange = useCallback((newTimeline: Timeline) => {
    if (!onUpdateTimeline) return;
    const sanitized = preventOverlaps(newTimeline);
    setUndoStack((prev) => [...prev.slice(-30), JSON.parse(JSON.stringify(timeline))]);
    setRedoStack([]);
    onUpdateTimeline(sanitized);
  }, [onUpdateTimeline, timeline]);

  // Auto-untangle any overlapping clips on the timeline
  useEffect(() => {
    if (hasTrackOverlaps(timeline) && editable && onUpdateTimeline) {
      onUpdateTimeline(preventOverlaps(timeline));
    }
  }, [timeline, editable, onUpdateTimeline]);

  const handleUndo = useCallback(() => {
    if (!editable || !onUpdateTimeline || undoStack.length === 0) return;
    const prevTimeline = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, JSON.parse(JSON.stringify(timeline))]);
    onUpdateTimeline(prevTimeline);
  }, [editable, onUpdateTimeline, undoStack, timeline]);

  const handleRedo = useCallback(() => {
    if (!editable || !onUpdateTimeline || redoStack.length === 0) return;
    const nextTimeline = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, JSON.parse(JSON.stringify(timeline))]);
    onUpdateTimeline(nextTimeline);
  }, [editable, onUpdateTimeline, redoStack, timeline]);

  // Playhead playback loop (skip if controlled externally by PlayerView master clock)
  useEffect(() => {
    if (!isPlaying || onPlayingChange) return;

    const interval = setInterval(() => {
      const nextTime = currentTime + 0.1;
      if (nextTime >= maxTime) {
        setIsPlaying(false);
        updateTime(0);
      } else {
        updateTime(nextTime);
      }
    }, 100);

    return () => clearInterval(interval);
  }, [isPlaying, onPlayingChange, currentTime, maxTime, updateTime, setIsPlaying]);

  const selectedClip = timeline.clips.find((c) => c.id === selectedClipId);

  // Active clips under current playhead
  const activeClips = timeline.clips.filter(
    (c) => currentTime >= c.start && currentTime <= c.start + c.dur
  );
  const activeVideoClip =
    activeClips.find((c) => c.track === 'V2') ||
    activeClips.find((c) => c.track === 'V1');
  const activeAudioClip = activeClips.find((c) => c.track === 'A1');
  const activeEffectClip = activeClips.find((c) => c.track === 'CC');

  // Split clip at playhead
  const handleSplitAtPlayhead = useCallback(() => {
    if (!editable || !onUpdateTimeline) return;

    const targetClip = selectedClip && currentTime > selectedClip.start && currentTime < selectedClip.start + selectedClip.dur
      ? selectedClip
      : activeVideoClip || activeClips[0];

    if (!targetClip) return;
    if (currentTime <= targetClip.start || currentTime >= targetClip.start + targetClip.dur) return;

    const splitOffset = currentTime - targetClip.start;
    const firstDur = parseFloat(splitOffset.toFixed(2));
    const secondDur = parseFloat((targetClip.dur - splitOffset).toFixed(2));
    const firstSourceOut = targetClip.sourceIn + splitOffset * targetClip.speed;

    const firstClip: Clip = {
      ...targetClip,
      dur: firstDur,
      sourceOut: firstSourceOut,
    };

    const secondClip: Clip = {
      ...targetClip,
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `clip_${Date.now()}`,
      start: parseFloat(currentTime.toFixed(2)),
      dur: secondDur,
      sourceIn: firstSourceOut,
    };

    const updated = timeline.clips.map((c) => (c.id === targetClip.id ? firstClip : c));
    updated.push(secondClip);

    commitTimelineChange({ clips: updated });
    setSelectedClipId(secondClip.id);
  }, [editable, onUpdateTimeline, selectedClip, currentTime, activeVideoClip, activeClips, timeline.clips, commitTimelineChange]);

  // Delete selected clip
  const handleDeleteSelectedClip = useCallback(() => {
    if (!editable || !onUpdateTimeline || !selectedClipId) return;
    const updatedClips = timeline.clips.filter((c) => c.id !== selectedClipId);
    commitTimelineChange({ clips: updatedClips });
    setSelectedClipId(null);
  }, [editable, onUpdateTimeline, selectedClipId, timeline.clips, commitTimelineChange]);

  // Duplicate selected clip
  const handleDuplicateSelectedClip = useCallback(() => {
    if (!editable || !onUpdateTimeline || !selectedClip) return;
    const duplicateClip: Clip = {
      ...selectedClip,
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `clip_${Date.now()}_dup`,
      name: `${selectedClip.name} (Copy)`,
      start: parseFloat((selectedClip.start + selectedClip.dur + 0.1).toFixed(2)),
    };
    commitTimelineChange({ clips: [...timeline.clips, duplicateClip] });
    setSelectedClipId(duplicateClip.id);
  }, [editable, onUpdateTimeline, selectedClip, timeline.clips, commitTimelineChange]);

  // Ripple Delete selected clip (removes clip and pulls subsequent clips backward to close the gap)
  const handleRippleDeleteSelectedClip = useCallback(() => {
    if (!editable || !onUpdateTimeline || !selectedClip) return;
    const deletedTrack = selectedClip.track;
    const deletedStart = selectedClip.start;
    const deletedDur = selectedClip.dur;

    const remaining = timeline.clips
      .filter((c) => c.id !== selectedClip.id)
      .map((c) => {
        if (c.track === deletedTrack && c.start >= deletedStart + deletedDur) {
          return {
            ...c,
            start: parseFloat(Math.max(0, c.start - deletedDur).toFixed(2)),
          };
        }
        return c;
      });

    commitTimelineChange({ clips: remaining });
    setSelectedClipId(null);
  }, [editable, onUpdateTimeline, selectedClip, timeline.clips, commitTimelineChange]);

  // Close gaps between clips on V1 and snap leading clips to 0s
  const handleCloseGaps = useCallback(() => {
    if (!editable || !onUpdateTimeline) return;
    const v1Clips = [...timeline.clips.filter((c) => c.track === 'V1')].sort((a, b) => a.start - b.start);
    if (v1Clips.length === 0) return;

    const leadingGap = v1Clips[0].start;
    let curStart = 0;
    const updatedV1 = v1Clips.map((c) => {
      const res = { ...c, start: parseFloat(curStart.toFixed(2)) };
      curStart += c.dur;
      return res;
    });

    const nonV1 = timeline.clips.filter((c) => c.track !== 'V1').map((c) => {
      if (leadingGap > 0 && c.start >= leadingGap) {
        return { ...c, start: parseFloat(Math.max(0, c.start - leadingGap).toFixed(2)) };
      }
      return c;
    });

    commitTimelineChange({ clips: [...updatedV1, ...nonV1] });
  }, [editable, onUpdateTimeline, timeline.clips, commitTimelineChange]);

  // Keyboard Shortcuts (Space, Ctrl+Z, Ctrl+Y, S, Delete, Arrow keys)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }

      // Undo: Ctrl+Z / Cmd+Z
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }

      // Redo: Ctrl+Y or Ctrl+Shift+Z / Cmd+Shift+Z
      if (
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z')
      ) {
        e.preventDefault();
        handleRedo();
        return;
      }

      // Duplicate: Ctrl+D
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateSelectedClip();
        return;
      }

      // Space: Play/Pause
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((prev) => !prev);
        return;
      }

      // Split: 'S'
      if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSplitAtPlayhead();
        return;
      }

      // Delete: Delete or Backspace (Shift+Del for ripple delete)
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRippleDeleteSelectedClip();
        } else {
          handleDeleteSelectedClip();
        }
        return;
      }

      // Escape: Deselect selected clip
      if (e.key === 'Escape') {
        setSelectedClipId(null);
        return;
      }

      // Arrow Left / Right: Seek backward/forward
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const step = e.shiftKey ? 1.0 : 0.1;
        updateTime(currentTime - step);
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 1.0 : 0.1;
        updateTime(currentTime + step);
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, handleRedo, handleSplitAtPlayhead, handleDeleteSelectedClip, handleDuplicateSelectedClip, updateTime, currentTime]);

  // Compute snap points (0, playhead, all other clips' start & end)
  const getSnapPoints = useCallback((excludeClipId?: string): number[] => {
    const points = new Set<number>([0, parseFloat(currentTime.toFixed(2))]);
    timeline.clips.forEach((c) => {
      if (c.id !== excludeClipId) {
        points.add(parseFloat(c.start.toFixed(2)));
        points.add(parseFloat((c.start + c.dur).toFixed(2)));
      }
    });
    return Array.from(points);
  }, [currentTime, timeline.clips]);

  // Track whether clicked clip was already selected prior to mousedown & whether mouse moved
  const wasSelectedBeforeDragRef = useRef<boolean>(false);
  const clipDragMovedRef = useRef<boolean>(false);

  // Start clip drag (move or trim)
  const handleStartClipDrag = (
    e: React.MouseEvent,
    clip: Clip,
    mode: 'move' | 'trim-left' | 'trim-right'
  ) => {
    e.stopPropagation();
    wasSelectedBeforeDragRef.current = mode === 'move' && selectedClipId === clip.id;
    clipDragMovedRef.current = false;
    setSelectedClipId(clip.id);
    if (!editable) return;

    setDragState({
      mode,
      clipId: clip.id,
      startMouseX: e.clientX,
      startMouseY: e.clientY,
      initialStart: clip.start,
      initialDur: clip.dur,
      initialSourceIn: clip.sourceIn,
      initialSourceOut: clip.sourceOut,
      initialSpeed: clip.speed,
      initialTrack: clip.track,
      currentStart: clip.start,
      currentDur: clip.dur,
      currentSourceIn: clip.sourceIn,
      currentSourceOut: clip.sourceOut,
      currentTrack: clip.track,
    });
  };

  // Global mouse move & mouse up listeners for dragging & scrubbing
  useEffect(() => {
    if (!dragState && !isScrubbing) return;

    const handleMouseMove = (e: MouseEvent) => {
      // Handle playhead scrubbing
      if (isScrubbing && rulerRef.current) {
        const rect = rulerRef.current.getBoundingClientRect();
        const clickX = e.clientX - rect.left - 96;
        const sought = Math.max(0, Math.min(maxTime, clickX / pxPerSec));
        updateTime(sought);
        return;
      }

      // Handle clip dragging (move or trim)
      if (dragState) {
        if (Math.abs(e.clientX - dragState.startMouseX) > 3 || Math.abs(e.clientY - dragState.startMouseY) > 3) {
          clipDragMovedRef.current = true;
        }
        const deltaX = (e.clientX - dragState.startMouseX) / pxPerSec;
        const snapThreshold = 10 / pxPerSec; // 10px snap window
        const snapPoints = snappingEnabled ? getSnapPoints(dragState.clipId) : [];

        if (dragState.mode === 'move') {
          let candidateStart = Math.max(0, dragState.initialStart + deltaX);
          const candidateEnd = candidateStart + dragState.initialDur;

          // Apply snapping to start or end
          if (snappingEnabled) {
            for (const sp of snapPoints) {
              if (Math.abs(candidateStart - sp) < snapThreshold) {
                candidateStart = sp;
                break;
              } else if (Math.abs(candidateEnd - sp) < snapThreshold) {
                candidateStart = Math.max(0, sp - dragState.initialDur);
                break;
              }
            }
          }

          // Track lane vertical detection
          let candidateTrack = dragState.initialTrack;
          if (tracksContainerRef.current) {
            const containerRect = tracksContainerRef.current.getBoundingClientRect();
            const relY = e.clientY - containerRect.top;
            const trackIndex = Math.floor(relY / TRACK_HEIGHT);
            if (trackIndex >= 0 && trackIndex < TRACKS.length) {
              candidateTrack = TRACKS[trackIndex].id;
            }
          }

          setDragState((prev) => prev ? {
            ...prev,
            currentStart: parseFloat(candidateStart.toFixed(2)),
            currentTrack: candidateTrack,
          } : null);
        } else if (dragState.mode === 'trim-left') {
          // Left handle: adjusts start, dur, sourceIn
          let candidateStart = dragState.initialStart + deltaX;
          candidateStart = Math.max(0, Math.min(candidateStart, dragState.initialStart + dragState.initialDur - 0.2));

          if (snappingEnabled) {
            for (const sp of snapPoints) {
              if (Math.abs(candidateStart - sp) < snapThreshold) {
                candidateStart = sp;
                break;
              }
            }
          }

          const actualDelta = candidateStart - dragState.initialStart;
          const newDur = Math.max(0.2, dragState.initialDur - actualDelta);
          const newSourceIn = Math.max(0, dragState.initialSourceIn + actualDelta * dragState.initialSpeed);

          setDragState((prev) => prev ? {
            ...prev,
            currentStart: parseFloat(candidateStart.toFixed(2)),
            currentDur: parseFloat(newDur.toFixed(2)),
            currentSourceIn: parseFloat(newSourceIn.toFixed(2)),
          } : null);
        } else if (dragState.mode === 'trim-right') {
          // Right handle: adjusts dur, sourceOut
          let candidateEnd = dragState.initialStart + dragState.initialDur + deltaX;
          candidateEnd = Math.max(dragState.initialStart + 0.2, candidateEnd);

          if (snappingEnabled) {
            for (const sp of snapPoints) {
              if (Math.abs(candidateEnd - sp) < snapThreshold) {
                candidateEnd = sp;
                break;
              }
            }
          }

          const newDur = Math.max(0.2, candidateEnd - dragState.initialStart);
          const newSourceOut = dragState.initialSourceIn + newDur * dragState.initialSpeed;

          setDragState((prev) => prev ? {
            ...prev,
            currentDur: parseFloat(newDur.toFixed(2)),
            currentSourceOut: parseFloat(newSourceOut.toFixed(2)),
          } : null);
        }
      }
    };

    const handleMouseUp = () => {
      if (isScrubbing) {
        setIsScrubbing(false);
      }

      if (dragState) {
        const hasChanged =
          dragState.currentStart !== dragState.initialStart ||
          dragState.currentDur !== dragState.initialDur ||
          dragState.currentTrack !== dragState.initialTrack ||
          dragState.currentSourceIn !== dragState.initialSourceIn ||
          dragState.currentSourceOut !== dragState.initialSourceOut;

        if (hasChanged && editable && onUpdateTimeline) {
          const updatedClips = timeline.clips.map((c) => {
            if (c.id === dragState.clipId) {
              return {
                ...c,
                start: dragState.currentStart,
                dur: dragState.currentDur,
                track: dragState.currentTrack,
                sourceIn: dragState.currentSourceIn,
                sourceOut: dragState.currentSourceOut,
              };
            }
            return c;
          });
          const nonOverlapping = preventOverlaps({ clips: updatedClips }, dragState.clipId);
          commitTimelineChange(nonOverlapping);
        }

        setDragState(null);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragState, isScrubbing, pxPerSec, maxTime, snappingEnabled, getSnapPoints, editable, onUpdateTimeline, timeline.clips, commitTimelineChange, updateTime]);

  const handleUpdateSelectedClip = (field: keyof Clip, value: any) => {
    if (!editable || !onUpdateTimeline || !selectedClipId) return;
    const updatedClips = timeline.clips.map((c) => {
      if (c.id === selectedClipId) {
        return { ...c, [field]: value };
      }
      return c;
    });
    commitTimelineChange({ clips: updatedClips });
  };

  const handleOpenAddClip = () => {
    if (!isAddingClip) {
      // Find a media item to preselect
      const availableMedia = mediaList.length > 0 ? mediaList[0] : null;

      // Smart placement: at the end of the selected track so clips never overlap
      const trackClips = timeline.clips.filter((c) => c.track === newTrack);
      const endOfTrack = trackClips.length > 0
        ? Math.max(...trackClips.map((c) => c.start + c.dur))
        : 0;
      setNewStart(parseFloat(endOfTrack.toFixed(2)));

      if (availableMedia) {
        setNewMediaId(availableMedia.id);
        setNewName(availableMedia.name);
        setNewDur(parseFloat(availableMedia.duration.toFixed(2)));
        const isAudio = availableMedia.name.toLowerCase().match(/\.(mp3|wav|ogg|m4a|aac|flac)$/);
        if (isAudio) setNewTrack('A1');
      } else {
        setNewMediaId('');
        setNewName('New Clip');
        setNewDur(5);
      }
    }
    setIsAddingClip(!isAddingClip);
  };

  const handleAddClip = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editable || !onUpdateTimeline) return;

    const selectedMedia = mediaList.find((m) => m.id === newMediaId);
    // Directly use full media duration, no duration prompt
    const fullDur = selectedMedia ? selectedMedia.duration : 5.0;
    const validDur = Math.max(0.1, fullDur);

    const trackClips = timeline.clips.filter((c) => c.track === newTrack);
    const endOfTrack = trackClips.length > 0
      ? Math.max(...trackClips.map((c) => c.start + c.dur))
      : 0;

    // Check if newStart overlaps an existing clip on this track
    let targetStart = Math.max(0, Number(newStart) || 0);
    const hasCollision = trackClips.some((c) => {
      const clipEnd = c.start + c.dur;
      return targetStart < clipEnd && c.start < targetStart + validDur;
    });

    if (hasCollision) {
      targetStart = parseFloat(endOfTrack.toFixed(2));
    }

    const newClip: Clip = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `clip_${Date.now()}`,
      track: newTrack,
      name: newName.trim() || (selectedMedia ? selectedMedia.name : 'Untitled Clip'),
      mediaId: newMediaId || null,
      start: targetStart,
      dur: validDur,
      sourceIn: 0,
      sourceOut: validDur,
      speed: Number(newSpeed) || 1.0,
    };

    const nonOverlapping = preventOverlaps({ clips: [...timeline.clips, newClip] }, newClip.id);
    commitTimelineChange(nonOverlapping);
    setIsAddingClip(false);
    setSelectedClipId(newClip.id);
  };

  // Ruler mousedown to seek and scrub
  const handleRulerMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = rulerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const clickX = e.clientX - rect.left - 96;
    if (clickX >= 0) {
      const soughtTime = Math.max(0, Math.min(maxTime, clickX / pxPerSec));
      updateTime(soughtTime);
      setIsScrubbing(true);
    }
  };

  // Export timeline as JSON
  const handleExportJSON = () => {
    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(timeline, null, 2));
    const dlAnchor = document.createElement('a');
    dlAnchor.setAttribute('href', dataStr);
    dlAnchor.setAttribute('download', `timeline_${Date.now()}.json`);
    dlAnchor.click();
  };

  // Format short M:SS timecode (e.g. 0:01)
  const formatShortMMSS = (t: number) => {
    const mins = Math.floor(t / 60);
    const secs = Math.floor(t % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  // Format precise timecode for ruler corner (e.g. 00:00:01.69)
  const formatFullTimecode = (t: number) => {
    const hrs = Math.floor(t / 3600);
    const mins = Math.floor((t % 3600) / 60);
    const secs = Math.floor(t % 60);
    const ms = Math.floor((t % 1) * 100);
    return `${hrs < 10 ? '0' : ''}${hrs}:${mins < 10 ? '0' : ''}${mins}:${secs < 10 ? '0' : ''}${secs}.${ms < 10 ? '0' : ''}${ms}`;
  };

  // Generate ruler tick marks
  const tickInterval = pxPerSec >= 60 ? 1 : pxPerSec >= 30 ? 2 : 5;
  const tickCount = Math.ceil(maxTime / tickInterval);
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => i * tickInterval);

  return (
    <div className={`bg-[#181818] select-none flex flex-col h-full overflow-hidden ${className || 'border border-[#282828] rounded-2xl'}`}>
      {/* Unified Icon-Only Control Panel (Matching reference image: Timecode + Tool Icons | Transport Icons | Zoom Slider) */}
      <div className="px-3.5 py-2 bg-[#181818] border-b border-[#282828] grid grid-cols-3 items-center gap-2 shrink-0">
        {/* Left Group: Timecode + Tool Logos (no text) */}
        <div className="flex items-center gap-1.5 min-w-0">
          {/* Timecode Display: 0:01 / 1:04 */}
          <div className="flex items-center font-mono tabular-nums text-xs shrink-0 pr-1.5">
            <span className="text-[#f4f4f4] font-medium">{formatShortMMSS(currentTime)}</span>
            <span className="text-[#52525b] mx-1">/</span>
            <span className="text-[#8e8e8e]">{formatShortMMSS(maxTime)}</span>
          </div>

          <span className="h-4 w-px bg-[#242424] shrink-0" />

          {/* Undo & Redo (Icon Only) */}
          {editable && (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                className={`p-1.5 rounded-lg transition ${
                  undoStack.length > 0
                    ? 'text-[#a1a1aa] hover:text-[#ffffff] hover:bg-[#242424]'
                    : 'text-[#52525b] cursor-not-allowed'
                }`}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                className={`p-1.5 rounded-lg transition ${
                  redoStack.length > 0
                    ? 'text-[#a1a1aa] hover:text-[#ffffff] hover:bg-[#242424]'
                    : 'text-[#52525b] cursor-not-allowed'
                }`}
                title="Redo (Ctrl+Y or Ctrl+Shift+Z)"
                aria-label="Redo"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Split Clip at Playhead (Icon Only) */}
          {editable && onUpdateTimeline && (
            <button
              type="button"
              onClick={handleSplitAtPlayhead}
              className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-[#ffffff] hover:bg-[#242424] transition"
              title="Split clip at playhead (Hotkey: S)"
              aria-label="Split clip at playhead"
            >
              <Scissors className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Magnetic Snapping Toggle (Icon Only, raised active state matching screenshot) */}
          <button
            type="button"
            onClick={() => setSnappingEnabled(!snappingEnabled)}
            className={`p-1.5 rounded-lg border transition ${
              snappingEnabled
                ? 'bg-[#242424] border-[#282828] text-[#ffffff] shadow-sm'
                : 'bg-transparent border-transparent text-[#8e8e8e] hover:text-[#ffffff] hover:bg-[#242424]'
            }`}
            title={snappingEnabled ? 'Magnetic snapping: ON' : 'Magnetic snapping: OFF'}
            aria-label="Toggle magnetic snapping"
          >
            <Magnet className="w-3.5 h-3.5" />
          </button>

          {/* Video Track Mute Toggle (Icon Only) */}
          {onVideoMutedChange && (
            <button
              type="button"
              onClick={() => onVideoMutedChange(!isVideoMuted)}
              className={`p-1.5 rounded-lg border transition ${
                !isVideoMuted
                  ? 'bg-[#242424] border-[#282828] text-[#ffffff]'
                  : 'bg-transparent border-transparent text-[#8e8e8e] hover:text-[#ffffff] hover:bg-[#242424]'
              }`}
              title={isVideoMuted ? 'Video Audio: Muted (Click to unmute)' : 'Video Audio: On (Click to mute)'}
              aria-label="Toggle video audio"
            >
              {isVideoMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
            </button>
          )}

          {/* Close Gaps (Icon Only) */}
          {editable && (
            <button
              type="button"
              onClick={handleCloseGaps}
              className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-[#ffffff] hover:bg-[#242424] transition"
              title="Close gaps on V1 video track"
              aria-label="Close gaps"
            >
              <ArrowLeftToLine className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Fix Overlaps Alert Icon (only if overlap exists) */}
          {editable && hasTrackOverlaps(timeline) && (
            <button
              type="button"
              onClick={() => commitTimelineChange(preventOverlaps(timeline))}
              className="p-1.5 rounded-lg bg-[#451a03]/60 border border-[#78350f] text-[#fcd34d] hover:bg-[#451a03] transition"
              title="Fix overlapping clips"
              aria-label="Fix overlapping clips"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Add Clip (Icon Only) */}
          {editable && onUpdateTimeline && (
            <button
              type="button"
              onClick={handleOpenAddClip}
              className={`p-1.5 rounded-lg border transition ${
                isAddingClip
                  ? 'bg-[#242424] border-[#282828] text-[#ffffff]'
                  : 'bg-transparent border-transparent text-[#a1a1aa] hover:text-[#ffffff] hover:bg-[#242424]'
              }`}
              title={isAddingClip ? 'Cancel adding clip' : 'Add clip'}
              aria-label="Add clip"
            >
              {isAddingClip ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            </button>
          )}

          {/* More Actions Menu (Icon Only) */}
          <div className="relative" ref={moreMenuRef}>
            <button
              type="button"
              onClick={() => setIsMoreOpen(!isMoreOpen)}
              className={`p-1.5 rounded-lg transition ${
                isMoreOpen
                  ? 'bg-[#242424] text-[#ffffff]'
                  : 'text-[#a1a1aa] hover:text-[#ffffff] hover:bg-[#242424]'
              }`}
              title="More actions (Duplicate, Delete, Export JSON)"
              aria-label="More actions"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>

            {isMoreOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-44 bg-[#242424] border border-[#282828] rounded-xl shadow-2xl py-1 z-50 text-xs text-[#f4f4f4]">
                <button
                  type="button"
                  onClick={() => {
                    handleDuplicateSelectedClip();
                    setIsMoreOpen(false);
                  }}
                  disabled={!editable || !selectedClip}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#242424] disabled:opacity-40 disabled:hover:bg-transparent flex items-center justify-between transition"
                >
                  <span className="flex items-center gap-2">
                    <Copy className="w-3.5 h-3.5 text-[#8e8e8e]" />
                    <span>Duplicate</span>
                  </span>
                  <span className="text-[10px] text-[#8e8e8e]">Ctrl+D</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleDeleteSelectedClip();
                    setIsMoreOpen(false);
                  }}
                  disabled={!editable || !selectedClip}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#242424] disabled:opacity-40 disabled:hover:bg-transparent text-[#f87171] flex items-center justify-between transition"
                >
                  <span className="flex items-center gap-2">
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Lift Delete</span>
                  </span>
                  <span className="text-[10px] text-[#8e8e8e]">Del</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleRippleDeleteSelectedClip();
                    setIsMoreOpen(false);
                  }}
                  disabled={!editable || !selectedClip}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#242424] disabled:opacity-40 disabled:hover:bg-transparent flex items-center justify-between transition"
                >
                  <span className="flex items-center gap-2">
                    <ArrowLeftToLine className="w-3.5 h-3.5 text-[#8e8e8e]" />
                    <span>Ripple Del</span>
                  </span>
                  <span className="text-[10px] text-[#8e8e8e]">Shift+Del</span>
                </button>
                <div className="my-1 border-t border-[#282828]" />
                <button
                  type="button"
                  onClick={() => {
                    handleExportJSON();
                    setIsMoreOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[#242424] flex items-center gap-2 text-[#a1a1aa] hover:text-[#ffffff] transition"
                >
                  <FileCode className="w-3.5 h-3.5" />
                  <span>Export JSON</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Center Group: Transport Icons Only (|<  Play/Pause  >|) */}
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              updateTime(0);
            }}
            className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-[#ffffff] hover:bg-[#242424] transition"
            title="Jump to start"
            aria-label="Jump to start"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setIsPlaying(!isPlaying)}
            className="p-1.5 rounded-lg text-[#ffffff] hover:bg-[#242424] transition flex items-center justify-center"
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              updateTime(maxTime);
            }}
            className="p-1.5 rounded-lg text-[#a1a1aa] hover:text-[#ffffff] hover:bg-[#242424] transition"
            title="Jump to end"
            aria-label="Jump to end"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        {/* Right Group: Compare Mode Indicator + Zoom Pill Slider */}
        <div className="flex items-center justify-end gap-2 min-w-0">
          {/* Compare Mode Chips & Exit Icon (when active) */}
          {compareMode && (
            <div className="flex items-center gap-1.5">
              <div className="hidden xl:flex items-center gap-1.5 text-[10px] select-none font-medium">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#1a1a1a] text-[#a1a1aa] border border-[#2a2a2a]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#4b9b74]" />
                  <span>Added</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#1a1a1a] text-[#a1a1aa] border border-[#2a2a2a]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#b85c62]" />
                  <span>Removed</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#1a1a1a] text-[#a1a1aa] border border-[#2a2a2a]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#c49552]" />
                  <span>Changed</span>
                </span>
              </div>

              {onExitCompare && (
                <button
                  type="button"
                  onClick={onExitCompare}
                  className="p-1.5 bg-[#242424] hover:bg-[#2e2e2e] text-[#f4f4f4] rounded-full border border-[#282828] transition shadow-sm"
                  title="Exit Compare Mode"
                  aria-label="Exit Compare Mode"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Zoom Slider Pill (Matching reference image) */}
          <div className="flex items-center gap-2 bg-[#242424] border border-[#282828] rounded-full px-2.5 py-1">
            <button
              type="button"
              onClick={() => setPxPerSec((p) => Math.max(20, p - 10))}
              className="text-[#a1a1aa] hover:text-[#ffffff] transition"
              title="Zoom Out"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              value={pxPerSec}
              onChange={(e) => setPxPerSec(Number(e.target.value))}
              className="w-20 accent-white cursor-pointer h-1 bg-[#242424] rounded-full appearance-none"
              title={`Timeline Zoom: ${pxPerSec}px/s`}
              aria-label="Timeline zoom"
            />
            <button
              type="button"
              onClick={() => setPxPerSec((p) => Math.min(100, p + 10))}
              className="text-[#a1a1aa] hover:text-[#ffffff] transition"
              title="Zoom In"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Add clip modal/panel */}
      {isAddingClip && editable && (
        <form onSubmit={handleAddClip} className="p-4 bg-[#121212] border-b border-[#282828] grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
          <div>
            <label className="block text-[#8e8e8e] mb-1">Track</label>
            <select
              value={newTrack}
              onChange={(e) => setNewTrack(e.target.value as TrackType)}
              className="w-full bg-[#242424] border border-[#282828] rounded-lg px-2 py-1.5 text-[#f4f4f4]"
            >
              <option value="V2">V2 (Overlay)</option>
              <option value="V1">V1 (Primary)</option>
              <option value="A1">A1 (Audio)</option>
              <option value="CC">CC (Color/Caption)</option>
            </select>
          </div>

          <div>
            <label className="block text-[#8e8e8e] mb-1">Clip Name</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Intro cut"
              className="w-full bg-[#242424] border border-[#282828] rounded-lg px-2 py-1.5 text-[#f4f4f4] placeholder-[#8e8e8e]/60"
              required
            />
          </div>

          <div>
            <label className="block text-[#8e8e8e] mb-1">Source Media</label>
            <select
              value={newMediaId}
              onChange={(e) => {
                const selectedId = e.target.value;
                setNewMediaId(selectedId);
                const media = mediaList.find((m) => m.id === selectedId);
                if (media) {
                  setNewDur(parseFloat(media.duration.toFixed(2)));
                  if (!newName || newName === 'New Clip' || newName === 'Untitled Clip' || mediaList.some((m) => m.name === newName)) {
                    setNewName(media.name);
                  }
                  const isAudio = media.name.toLowerCase().match(/\.(mp3|wav|ogg|m4a|aac|flac)$/);
                  if (isAudio && newTrack !== 'A1') {
                    setNewTrack('A1');
                  } else if (!isAudio && newTrack === 'A1') {
                    setNewTrack('V1');
                  }
                }
              }}
              className="w-full bg-[#121212] border border-[#282828] rounded-lg px-2 py-1.5 text-[#ffffff]"
            >
              <option value="">(None / Generator)</option>
              {mediaList.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.duration.toFixed(1)}s)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[#8e8e8e] mb-1">Start Time (s)</label>
            <input
              type="number"
              step="0.1"
              min="0"
              value={newStart}
              onChange={(e) => setNewStart(parseFloat(e.target.value) || 0)}
              className="w-full bg-[#121212] border border-[#282828] rounded-lg px-2 py-1.5 text-[#ffffff] focus:outline-none focus:border-[#5b8def]"
            />
          </div>

          <div className="flex flex-col justify-center">
            <span className="block text-[#8e8e8e] mb-1">Duration</span>
            <div className="px-2.5 py-1.5 bg-[#121212] border border-[#282828] rounded-lg text-[#ffffff] text-xs flex items-center justify-between">
              <span className="font-mono tabular-nums">{mediaList.find((m) => m.id === newMediaId) ? `${mediaList.find((m) => m.id === newMediaId)?.duration.toFixed(1)}s` : '5.0s'}</span>
              <span className="text-[10px] text-[#8e8e8e] font-semibold">
                {mediaList.find((m) => m.id === newMediaId) ? 'Full Media' : 'Generator'}
              </span>
            </div>
          </div>

          <div className="flex items-end">
            <button
              type="submit"
              className="w-full py-1.5 bg-[#ffffff] hover:bg-[#e2e2e6] text-[#000000] font-semibold rounded-lg transition shadow-sm"
            >
              + Add Clip
            </button>
          </div>
        </form>
      )}

      {/* Timeline Tracks Display */}
      <div
        ref={scrollContainerRef}
        className="overflow-x-auto overflow-y-auto relative select-none flex-1 min-h-0"
      >
        <div
          ref={rulerRef}
          style={{ width: `${Math.max(800, maxTime * pxPerSec + 150)}px` }}
          className="min-w-full relative"
        >
          {/* Ruler (Click & Drag to Scrub Playhead) */}
          <div
            onMouseDown={handleRulerMouseDown}
            className="h-7 bg-[#121212] border-b border-[#282828] flex items-center relative cursor-ew-resize hover:bg-[#161616] transition"
            title="Click or drag to scrub playhead"
          >
            <div className="sticky left-0 z-40 shrink-0 w-24 h-full bg-[#181818] border-r border-[#282828] text-[11px] font-mono tabular-nums text-[#e4e4e7] font-medium flex items-center justify-center px-1.5 cursor-default shadow-[2px_0_6px_rgba(0,0,0,0.4)]">
              {formatFullTimecode(currentTime)}
            </div>
            {ticks.map((t) => (
              <React.Fragment key={t}>
                <div
                  className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
                  style={{ left: `${96 + t * pxPerSec}px` }}
                >
                  <div className="w-px h-2 bg-[#4a4a4a]" />
                  <span className="text-[10px] font-mono tabular-nums text-[#8e8e8e] pl-1 leading-none pb-1">
                    {t}s
                  </span>
                </div>
                {/* Minor sub-ticks between major seconds */}
                {[0.25, 0.5, 0.75].map((frac) => {
                  const subT = t + tickInterval * frac;
                  if (subT > maxTime) return null;
                  return (
                    <div
                      key={`${t}-${frac}`}
                      className="absolute top-0 w-px bg-[#2c2c2c] pointer-events-none"
                      style={{
                        left: `${96 + subT * pxPerSec}px`,
                        height: frac === 0.5 ? '6px' : '4px',
                      }}
                    />
                  );
                })}
              </React.Fragment>
            ))}
          </div>

          {/* Interactive Playhead Line & Inverted Triangle Cap - Reference NLE style */}
          <div
            style={{ left: `${96 + currentTime * pxPerSec}px` }}
            onMouseDown={(e) => {
              e.stopPropagation();
              setIsScrubbing(true);
            }}
            className="absolute top-0 bottom-0 w-[1.5px] bg-white z-30 cursor-ew-resize hover:w-[2px] transition-all"
            title={`Playhead: ${currentTime.toFixed(2)}s (Drag to scrub)`}
          >
            {/* Playhead Triangle Cap on Ruler */}
            <div
              className="w-0 h-0 -ml-[4.5px] border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[7px] border-t-white hover:scale-125 transition-transform cursor-grab active:cursor-grabbing"
            />
          </div>

          {/* Snapping Guide Line Indicator */}
          {dragState && snappingEnabled && (
            <div
              style={{ left: `${96 + dragState.currentStart * pxPerSec}px` }}
              className="absolute top-0 bottom-0 w-px bg-white/70 z-20 pointer-events-none opacity-80"
            />
          )}

          {/* Track Lanes */}
          <div
            ref={tracksContainerRef}
            onClick={() => setSelectedClipId(null)}
            className="divide-y divide-[#222222]"
          >
            {TRACKS.map((track) => {
              // Collect clips for this track, taking into account live dragging across tracks
              const trackClips = timeline.clips
                .filter((c) => {
                  if (dragState && c.id === dragState.clipId) {
                    return dragState.currentTrack === track.id;
                  }
                  return c.track === track.id;
                })
                .map((c) => {
                  if (dragState && c.id === dragState.clipId) {
                    return {
                      ...c,
                      start: dragState.currentStart,
                      dur: dragState.currentDur,
                      track: dragState.currentTrack,
                    };
                  }
                  return c;
                });

              return (
                <div key={track.id} className={`h-14 flex relative items-center ${track.bg}`}>
                  {/* Track Label Sidebar */}
                  <div className="sticky left-0 z-40 shrink-0 w-24 h-full bg-[#181818] border-r border-[#282828] px-2.5 py-1 flex items-center gap-2 shadow-[2px_0_6px_rgba(0,0,0,0.4)]">
                    <div className="shrink-0">{TRACK_ICONS[track.id]}</div>
                    <div className="flex flex-col justify-center min-w-0">
                      <div className="flex items-center gap-1">
                        <span className={`text-[10px] font-bold px-1.5 py-0.2 rounded border ${track.badgeBg} ${track.badgeText} ${track.badgeBorder}`}>
                          {track.label}
                        </span>
                      </div>
                      <span className="text-[9px] text-[#8e8e8e] truncate">{track.desc}</span>
                    </div>
                  </div>

                  {/* Track Lane Body */}
                  <div className="relative h-full flex-1 min-w-0">
                    {/* Normal / Active Timeline Clips */}
                    {trackClips.map((clip) => {
                      const left = clip.start * pxPerSec;
                      const width = Math.max(30, clip.dur * pxPerSec);
                      const isSelected = clip.id === selectedClipId;
                      const isHighlighted = clip.id === highlightClipId;
                      const isDraggingThis = dragState?.clipId === clip.id;

                      // Check compare mode diff status for this clip
                      const diffItem = compareMode && diffResult ? diffResult.items.find((d: ClipDiffItem) => d.after?.id === clip.id) : null;
                      const isAdded = diffItem?.status === 'added';
                      const isModified = diffItem?.status === 'modified';

                      // Determine clip styling (sleek matte border, never neon orange/green)
                      let clipBorderBg = track.clipBg;
                      if (compareMode) {
                        if (isAdded) {
                          clipBorderBg = `${track.clipBg} border border-[#4b9b74]/75 ring-1 ring-[#4b9b74]/20`;
                        } else if (isModified) {
                          clipBorderBg = `${track.clipBg} border border-[#c49552]/75 ring-1 ring-[#c49552]/20`;
                        }
                      }
                      const modifiedLabel = diffItem?.flags?.includes('trimmed') && diffItem?.flags?.includes('moved')
                        ? 'Edited'
                        : diffItem?.flags?.includes('trimmed')
                        ? 'Trimmed'
                        : diffItem?.flags?.includes('moved')
                        ? 'Moved'
                        : diffItem?.flags?.includes('retimed')
                        ? 'Retimed'
                        : 'Changed';

                      const isVideoTrack = clip.track === 'V1' || clip.track === 'V2';
                      const isAudioTrack = clip.track === 'A1';
                      const isEffectTrack = clip.track === 'CC';
                      const resolvedMediaId = clip.mediaId || mediaList.find((m) => m.name === clip.name)?.id || null;
                      const thumbs = resolvedMediaId ? mediaThumbs[resolvedMediaId] : undefined;
                      const frameSlotCount = isVideoTrack ? Math.max(1, Math.min(24, Math.ceil(width / 64))) : 0;

                      return (
                        <div
                          key={clip.id}
                          onMouseDown={(e) => handleStartClipDrag(e, clip, 'move')}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (wasSelectedBeforeDragRef.current && !clipDragMovedRef.current) {
                              setSelectedClipId(null);
                            } else {
                              setSelectedClipId(clip.id);
                            }
                          }}
                          style={{
                            left: `${left}px`,
                            width: `${width}px`,
                          }}
                          title={`${clip.name} • ${clip.start.toFixed(1)}s – ${(clip.start + clip.dur).toFixed(1)}s (${clip.dur.toFixed(1)}s)`}
                          className={`absolute top-1.5 bottom-1.5 rounded-md border transition-all flex flex-col justify-between text-xs overflow-hidden select-none group ${clipBorderBg} ${
                            isDraggingThis
                              ? 'cursor-grabbing shadow-2xl ring-2 ring-[#eab308] border-2 border-[#facc15] z-30 opacity-95 scale-[1.01]'
                              : isHighlighted
                                ? 'ring-2 ring-[#f59e0b] border-2 border-[#fbbf24] shadow-md z-30 cursor-grab'
                                : isSelected
                                  ? 'ring-2 ring-[#eab308] border-2 border-[#facc15] shadow-lg z-20 cursor-grab'
                                  : 'opacity-95 hover:opacity-100 cursor-grab'
                          }`}
                        >
                          {/* Full-Bleed Real Video Thumbnail Filmstrip for V1 & V2 */}
                          {isVideoTrack && (
                            <div className="absolute inset-0 flex overflow-hidden pointer-events-none bg-[#181818]">
                              {Array.from({ length: frameSlotCount }).map((_, idx) => {
                                const thumbSrc = thumbs && thumbs.length > 0
                                  ? thumbs[Math.floor((idx / frameSlotCount) * thumbs.length) % thumbs.length]
                                  : null;
                                return thumbSrc ? (
                                  <img
                                    key={idx}
                                    src={thumbSrc}
                                    alt=""
                                    draggable={false}
                                    className="h-full flex-1 min-w-0 object-cover border-r border-black/40 last:border-r-0 brightness-90 group-hover:brightness-100 transition"
                                  />
                                ) : (
                                  <div
                                    key={idx}
                                    className="h-full flex-1 min-w-0 bg-[#1e1e1e] border-r border-[#292929] last:border-r-0"
                                  />
                                );
                              })}
                              <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-transparent to-black/25" />
                            </div>
                          )}

                          {/* Full-Width Continuous Waveform for Audio Track (A1) */}
                          {isAudioTrack && (
                            <div className="absolute inset-0 flex items-center pointer-events-none overflow-hidden px-1">
                              <svg
                                viewBox="0 0 200 40"
                                preserveAspectRatio="none"
                                className="w-full h-7 text-[#34d399]/65"
                              >
                                <path
                                  d="M0 20 L4 12 L8 28 L12 8 L16 32 L20 15 L24 25 L28 6 L32 34 L36 14 L40 26 L44 10 L48 30 L52 16 L56 24 L60 7 L64 33 L68 12 L72 28 L76 15 L80 25 L84 9 L88 31 L92 14 L96 26 L100 11 L104 29 L108 16 L112 24 L116 6 L120 34 L124 13 L128 27 L132 10 L136 30 L140 15 L144 25 L148 8 L152 32 L156 14 L160 26 L164 11 L168 29 L172 16 L176 24 L180 9 L184 31 L188 14 L192 26 L196 15 L200 20"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="1.8"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                            </div>
                          )}

                          {/* Left Trim Handle - Final Cut Pro style with < chevron */}
                          {editable && !compareMode && (
                            <div
                              onMouseDown={(e) => {
                                e.stopPropagation();
                                handleStartClipDrag(e, clip, 'trim-left');
                              }}
                              className={`absolute left-0 top-0 bottom-0 z-30 cursor-ew-resize flex items-center justify-center transition-opacity ${
                                isSelected
                                  ? 'w-3.5 bg-[#eab308] text-[#000000] font-bold text-[10px] opacity-100 rounded-l-[4px] shadow-sm'
                                  : 'w-2.5 hover:bg-white/30 opacity-0 group-hover:opacity-100'
                              }`}
                              title="Trim In-point (Drag to adjust start)"
                            >
                              {isSelected ? (
                                <span className="select-none leading-none font-bold">&lsaquo;</span>
                              ) : (
                                <div className="w-0.5 h-4 bg-white/80 rounded"></div>
                              )}
                            </div>
                          )}

                          {/* Top Label Overlay & Diff Badges */}
                          <div className={`relative z-10 flex items-center justify-between gap-1 pointer-events-none pt-1 ${isSelected ? 'px-4' : 'px-1.5'} ${isEffectTrack ? 'my-auto py-0' : ''}`}>
                            <div className={`inline-flex items-center gap-1 min-w-0 truncate ${
                              isVideoTrack
                                ? 'bg-[#000000]/75 backdrop-blur-sm px-1.5 py-0.5 rounded text-[11px] font-medium text-[#f4f4f4] shadow-sm'
                                : isAudioTrack
                                ? 'bg-[#000000]/60 px-1.5 py-0.5 rounded text-[11px] font-medium text-[#e0f2fe]'
                                : 'text-[11px] font-medium text-[#f5f3ff]'
                            }`}>
                              {isAudioTrack && <Music className="w-2.5 h-2.5 text-[#38bdf8] shrink-0" />}
                              {isEffectTrack && <SlidersHorizontal className="w-2.5 h-2.5 text-[#c4b5fd] shrink-0" />}
                              <span className="truncate">{clip.name}</span>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {isAdded && (
                                <span className="text-[9px] font-medium text-[#86cfb0] bg-[#121212]/85 border border-[#4b9b74]/35 px-1.5 py-0.5 rounded">
                                  Added
                                </span>
                              )}
                              {isModified && (
                                <span className="text-[9px] font-medium text-[#dec08f] bg-[#121212]/85 border border-[#c49552]/35 px-1.5 py-0.5 rounded">
                                  {modifiedLabel}
                                </span>
                              )}
                              {clip.speed !== 1 && (
                                <span className="text-[9px] bg-[#000000]/80 px-1 rounded text-[#ffffff] tabular-nums font-semibold">
                                  {clip.speed}x
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Right Trim Handle - Final Cut Pro style with > chevron */}
                          {editable && !compareMode && (
                            <div
                              onMouseDown={(e) => {
                                e.stopPropagation();
                                handleStartClipDrag(e, clip, 'trim-right');
                              }}
                              className={`absolute right-0 top-0 bottom-0 z-30 cursor-ew-resize flex items-center justify-center transition-opacity ${
                                isSelected
                                  ? 'w-3.5 bg-[#eab308] text-[#000000] font-bold text-[10px] opacity-100 rounded-r-[4px] shadow-sm'
                                  : 'w-2.5 hover:bg-white/30 opacity-0 group-hover:opacity-100'
                              }`}
                              title="Trim Out-point (Drag to adjust duration)"
                            >
                              {isSelected ? (
                                <span className="select-none leading-none font-bold">&rsaquo;</span>
                              ) : (
                                <div className="w-0.5 h-4 bg-white/80 rounded"></div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Compare Mode Ghosts: Removed Clips */}
                    {compareMode && diffResult && diffResult.items
                      .filter((d: ClipDiffItem) => d.status === 'removed' && d.before && d.before.track === track.id)
                      .map((d: ClipDiffItem) => {
                        const b = d.before!;
                        const isGhostHighlighted = highlightClipId === b.id || selectedClipId === b.id;
                        return (
                          <div
                            key={`ghost-removed-${b.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedClipId(b.id);
                              updateTime(b.start);
                            }}
                            style={{
                              left: `${b.start * pxPerSec}px`,
                              width: `${Math.max(40, b.dur * pxPerSec)}px`,
                            }}
                            className={`absolute top-1.5 bottom-1.5 rounded-md border border-dashed border-[#b85c62]/60 bg-[#231416]/65 px-2 py-1 flex flex-col justify-between text-xs overflow-hidden select-none z-20 cursor-pointer hover:border-[#dfa2a6]/80 transition ${
                              isGhostHighlighted ? 'ring-1 ring-[#dfa2a6] border-[#dfa2a6]' : ''
                            }`}
                            title={`Removed clip: ${b.name} (${b.dur.toFixed(1)}s)`}
                          >
                            <div className="flex items-center justify-between text-[11px] font-medium text-[#e5a5a8] truncate gap-1 pointer-events-none">
                              <span className="truncate flex items-center gap-1.5">
                                <span className="text-[9px] font-medium bg-[#121212]/90 text-[#dfa2a6] border border-[#b85c62]/35 px-1.5 py-0.5 rounded inline-block shrink-0">
                                  Removed
                                </span>
                                <span className="line-through truncate">{b.name}</span>
                              </span>
                            </div>
                            <div className="text-[9px] font-mono tabular-nums text-[#a1a1aa] flex items-center justify-between pointer-events-none">
                              <span>{b.start.toFixed(1)}s</span>
                              <span>{(b.start + b.dur).toFixed(1)}s</span>
                            </div>
                          </div>
                        );
                      })}

                    {/* Compare Mode Ghosts: Trimmed Tails */}
                    {compareMode && diffResult && diffResult.items
                      .filter((d: ClipDiffItem) => d.status === 'modified' && d.before && d.after && d.after.track === track.id && d.flags.includes('trimmed') && d.before.dur > d.after.dur)
                      .map((d: ClipDiffItem) => {
                        const tailStart = d.after!.start + d.after!.dur;
                        const tailDur = d.before!.dur - d.after!.dur;
                        return (
                          <div
                            key={`ghost-trimmed-${d.after!.id}`}
                            style={{
                              left: `${tailStart * pxPerSec}px`,
                              width: `${Math.max(24, tailDur * pxPerSec)}px`,
                            }}
                            className="absolute top-1.5 bottom-1.5 rounded-r-md border border-dashed border-[#b85c62]/50 border-l-2 border-l-[#b85c62]/80 bg-[#231416]/30 px-1 py-1 flex flex-col justify-end text-xs overflow-hidden select-none z-10 pointer-events-none"
                            title={`Trimmed tail (-${tailDur.toFixed(1)}s)`}
                          >
                            <div className="flex items-center justify-end pointer-events-none">
                              <span className="text-[9px] font-mono tabular-nums font-medium bg-[#121212]/90 text-[#dfa2a6] border border-[#b85c62]/30 px-1 py-[1px] rounded shadow-sm truncate">
                                &minus;{tailDur.toFixed(1)}s
                              </span>
                            </div>
                          </div>
                        );
                      })}

                    {/* Compare Mode Ghosts: Moved Previous Positions (Clean wireframe ghost line tucked along bottom) */}
                    {compareMode && diffResult && diffResult.items
                      .filter((d: ClipDiffItem) => d.status === 'modified' && d.before && d.after && d.before.track === track.id && d.flags.includes('moved') && (d.before.start !== d.after.start || d.before.track !== d.after.track))
                      .map((d: ClipDiffItem) => {
                        const b = d.before!;
                        const isGhostHighlighted = highlightClipId === b.id || selectedClipId === b.id;
                        return (
                          <div
                            key={`ghost-moved-prev-${b.id}`}
                            style={{
                              left: `${b.start * pxPerSec}px`,
                              width: `${Math.max(30, b.dur * pxPerSec)}px`,
                            }}
                            className={`absolute top-1.5 bottom-1.5 rounded-md border border-dashed border-[#c49552]/55 bg-[#c49552]/[0.03] flex flex-col justify-end overflow-visible select-none z-30 pointer-events-none transition ${
                              isGhostHighlighted ? 'border-[#dec08f] bg-[#c49552]/[0.08]' : ''
                            }`}
                          >
                            {/* Crisp bottom ghost baseline + clickable pill (avoids colliding with clip titles at top) */}
                            <div className="w-full flex items-center justify-between px-1 pb-0.5 border-b-2 border-[#c49552]/80">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedClipId(b.id);
                                  updateTime(b.start);
                                }}
                                title={`Original position: ${b.name} (${b.start.toFixed(1)}s – ${(b.start + b.dur).toFixed(1)}s)`}
                                className="pointer-events-auto cursor-pointer inline-flex items-center gap-1 bg-[#121212]/95 hover:bg-[#1e1e1e] text-[#dec08f] border border-[#c49552]/40 hover:border-[#dec08f]/70 rounded px-1.5 py-[1px] text-[9px] font-mono tabular-nums shadow-sm transition truncate"
                              >
                                <span className="w-1 h-1 rounded-full bg-[#c49552] shrink-0" />
                                <span>Was {b.start.toFixed(1)}s</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Selected Clip Inspector (Collapsible, collapsed by default to keep all 4 tracks visible) */}
      {selectedClip && (
        <div className="bg-[#181818] border-t border-[#282828] text-xs shrink-0 select-none">
          {/* Collapsible Header Strip */}
          <div
            onClick={() => setIsClipPropertiesExpanded(!isClipPropertiesExpanded)}
            className="h-8 px-3.5 flex items-center justify-between hover:bg-[#181818] cursor-pointer transition select-none"
          >
            <div className="flex items-center space-x-2">
              <span className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-[#242424] text-[#8e8e8e] border border-[#282828]">
                {selectedClip.track}
              </span>
              <span className="font-semibold text-xs text-[#ffffff]">{selectedClip.name}</span>
              <span className="text-[10px] text-[#8e8e8e]">
                &bull; <span className="font-mono tabular-nums">{selectedClip.start.toFixed(1)}s</span> &ndash; <span className="font-mono tabular-nums">{(selectedClip.start + selectedClip.dur).toFixed(1)}s</span> (<span className="font-mono tabular-nums">{selectedClip.dur.toFixed(1)}s</span>)
              </span>
            </div>

            <div className="flex items-center space-x-3">
              <span className="text-[11px] text-[#8e8e8e] flex items-center gap-1">
                <span>{isClipPropertiesExpanded ? 'Hide Inspector' : 'Clip Properties'}</span>
                {isClipPropertiesExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
              </span>
            </div>
          </div>

          {/* Expanded Inspector Panel */}
          {isClipPropertiesExpanded && (
            <div className="p-3.5 border-t border-[#282828] bg-[#121212] space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-[#282828]">
                <div className="flex items-center space-x-2">
                  <span className="text-[#8e8e8e] text-[10px]">ID: {selectedClip.id.slice(0, 8)}...</span>
                </div>

                <div className="flex items-center space-x-2">
                  {editable && (
                    <>
                      <button
                        type="button"
                        onClick={handleDuplicateSelectedClip}
                        className="px-2.5 py-1 bg-transparent hover:bg-[#181818] text-[#8e8e8e] hover:text-[#ffffff] rounded-lg border border-[#282828] transition text-[11px]"
                      >
                        Duplicate (Ctrl+D)
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteSelectedClip}
                        className="px-2.5 py-1 bg-transparent hover:bg-[#181818] text-[#c9605f] hover:text-[#ffffff] rounded-lg border border-[#282828] transition text-[11px]"
                      >
                        Delete Clip
                      </button>
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-3">
                <div>
                  <span className="block text-[#8e8e8e] mb-1">Track</span>
                  {editable ? (
                    <select
                      value={selectedClip.track}
                      onChange={(e) => handleUpdateSelectedClip('track', e.target.value as TrackType)}
                      className="w-full bg-[#121212] border border-[#282828] rounded-lg px-2 py-1 text-[#ffffff]"
                    >
                      <option value="V2">V2</option>
                      <option value="V1">V1</option>
                      <option value="A1">A1</option>
                      <option value="CC">CC</option>
                    </select>
                  ) : (
                    <span className="text-[#ffffff] font-medium">{selectedClip.track}</span>
                  )}
                </div>

                <div>
                  <span className="block text-[#8e8e8e] mb-1">Timeline Start</span>
                  {editable ? (
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      value={selectedClip.start}
                      onChange={(e) => handleUpdateSelectedClip('start', Math.max(0, parseFloat(e.target.value) || 0))}
                      className="w-full bg-[#121212] border border-[#282828] rounded-lg px-2 py-1 text-[#ffffff]"
                    />
                  ) : (
                    <span className="font-mono tabular-nums text-[#ffffff]">{selectedClip.start.toFixed(2)}s</span>
                  )}
                </div>

                <div>
                  <span className="block text-[#8e8e8e] mb-1">Duration</span>
                  {editable ? (
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      value={selectedClip.dur}
                      onChange={(e) => handleUpdateSelectedClip('dur', Math.max(0.1, parseFloat(e.target.value) || 0.1))}
                      className="w-full bg-[#121212] border border-[#282828] rounded-lg px-2 py-1 text-[#ffffff]"
                    />
                  ) : (
                    <span className="font-mono tabular-nums text-[#ffffff]">{selectedClip.dur.toFixed(2)}s</span>
                  )}
                </div>

                <div>
                  <span className="block text-[#8e8e8e] mb-1">Source In &bull; Out</span>
                  {editable ? (
                    <div className="flex space-x-1">
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={selectedClip.sourceIn}
                        onChange={(e) => handleUpdateSelectedClip('sourceIn', parseFloat(e.target.value) || 0)}
                        className="w-1/2 bg-[#121212] border border-[#282828] rounded-lg px-1.5 py-1 text-[#ffffff]"
                      />
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={selectedClip.sourceOut}
                        onChange={(e) => handleUpdateSelectedClip('sourceOut', parseFloat(e.target.value) || 0)}
                        className="w-1/2 bg-[#121212] border border-[#282828] rounded-lg px-1.5 py-1 text-[#ffffff]"
                      />
                    </div>
                  ) : (
                    <span className="font-mono tabular-nums text-[#ffffff]">
                      {selectedClip.sourceIn.toFixed(1)}s &rarr; {selectedClip.sourceOut.toFixed(1)}s
                    </span>
                  )}
                </div>

                <div>
                  <span className="block text-[#8e8e8e] mb-1">Speed</span>
                  {editable ? (
                    <input
                      type="number"
                      step="0.25"
                      min="0.25"
                      max="4"
                      value={selectedClip.speed}
                      onChange={(e) => handleUpdateSelectedClip('speed', parseFloat(e.target.value) || 1.0)}
                      className="w-full bg-[#121212] border border-[#282828] rounded-lg px-2 py-1 text-[#ffffff]"
                    />
                  ) : (
                    <span className="tabular-nums text-[#ffffff] font-medium">{selectedClip.speed}x</span>
                  )}
                </div>

                <div>
                  <span className="block text-[#8e8e8e] mb-1">Linked Media</span>
                  <span className="text-[#ffffff] truncate block">
                    {mediaList.find((m) => m.id === selectedClip.mediaId)?.name || (selectedClip.mediaId ? selectedClip.mediaId : 'None')}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
