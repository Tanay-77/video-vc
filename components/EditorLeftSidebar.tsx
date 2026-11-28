'use client';

import React, { useState, useRef, useMemo } from 'react';
import {
  Film,
  Music,
  Upload,
  Plus,
  Loader2,
  History,
  Copy,
  Check,
  ChevronDown,
  Layers,
  ArrowRight,
  ChevronUp,
} from 'lucide-react';
import { MediaItem, Snapshot } from '@/lib/types';
import { saveMedia, readMediaDuration } from '@/lib/media';
import { DiffViewer } from './DiffViewer';

interface EditorLeftSidebarProps {
  mediaItems: MediaItem[];
  snapshots: Snapshot[];
  onMediaAdded: (items: MediaItem[]) => void;
  onAddMediaToTimeline?: (item: MediaItem) => void;
  onBranchFromSnapshot?: (snapshotId: string) => void;
  activeTab?: 'media' | 'history';
  onTabChange?: (tab: 'media' | 'history') => void;
  selectedSnapshotId?: string | null;
  onSelectSnapshot?: (selectedSnap: Snapshot | null, compareWithSnap: Snapshot | null) => void;
  onSelectClip?: (clipId: string, time: number) => void;
}

export function EditorLeftSidebar({
  mediaItems,
  snapshots,
  onMediaAdded,
  onAddMediaToTimeline,
  onBranchFromSnapshot,
  activeTab: controlledTab,
  onTabChange,
  selectedSnapshotId: propSelectedSnapshotId,
  onSelectSnapshot,
  onSelectClip,
}: EditorLeftSidebarProps) {
  const [internalTab, setInternalTab] = useState<'media' | 'history'>('media');
  const activeTab = controlledTab !== undefined ? controlledTab : internalTab;

  const setActiveTab = (tab: 'media' | 'history') => {
    if (onTabChange) onTabChange(tab);
    setInternalTab(tab);
  };

  // Media tab state
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isUploading, setIsProcessing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // History tab state
  const [internalSelectedSnapshotId, setInternalSelectedSnapshotId] = useState<string | null>(null);
  const selectedSnapshotId = propSelectedSnapshotId !== undefined ? propSelectedSnapshotId : internalSelectedSnapshotId;
  const setSelectedSnapshotId = (id: string | null) => {
    setInternalSelectedSnapshotId(id);
  };
  const [customCompareId, setCustomCompareId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Filter allowed files
  const isAllowedFile = (file: File) => {
    const name = file.name.toLowerCase();
    return (
      name.endsWith('.mp4') ||
      name.endsWith('.mp3') ||
      name.endsWith('.wav') ||
      file.type === 'video/mp4' ||
      file.type === 'audio/mpeg' ||
      file.type === 'audio/wav' ||
      file.type === 'audio/x-wav'
    );
  };

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter(isAllowedFile);
    if (files.length === 0) {
      setStatusMsg('Only .mp4, .mp3, or .wav files allowed.');
      setTimeout(() => setStatusMsg(null), 3000);
      return;
    }

    setIsProcessing(true);
    setStatusMsg(`Importing ${files.length} file(s)...`);

    try {
      const savedItems: MediaItem[] = [];
      for (const file of files) {
        const duration = await readMediaDuration(file, file.name);
        const mediaItem = await saveMedia(file, duration);
        savedItems.push(mediaItem);
      }
      onMediaAdded(savedItems);
      setStatusMsg(`Added ${savedItems.length} file(s).`);
      setTimeout(() => setStatusMsg(null), 3000);
    } catch (err: any) {
      console.error('Error importing media:', err);
      setStatusMsg(`Error: ${err?.message || 'Failed to save'}`);
      setTimeout(() => setStatusMsg(null), 4000);
    } finally {
      setIsProcessing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const latestSnapshotId = snapshots.length > 0 ? snapshots[snapshots.length - 1].id : null;

  // Selected snapshot and comparison
  const selectedSnapshot = useMemo(() => {
    if (!selectedSnapshotId) return null;
    return snapshots.find((s) => s.id === selectedSnapshotId) || null;
  }, [snapshots, selectedSnapshotId]);

  const selectedIndex = useMemo(() => {
    if (!selectedSnapshot) return -1;
    return snapshots.findIndex((s) => s.id === selectedSnapshot.id);
  }, [snapshots, selectedSnapshot]);

  const defaultPreviousSnapshot = useMemo(() => {
    if (selectedIndex <= 0) return null;
    return snapshots[selectedIndex - 1];
  }, [snapshots, selectedIndex]);

  const compareSnapshot = useMemo(() => {
    if (!selectedSnapshot) return null;
    if (customCompareId) {
      const found = snapshots.find((s) => s.id === customCompareId && s.id !== selectedSnapshot.id);
      if (found) return found;
    }
    return defaultPreviousSnapshot;
  }, [snapshots, selectedSnapshot, customCompareId, defaultPreviousSnapshot]);

  const handleCopyId = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(id);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  return (
    <aside
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`w-[280px] shrink-0 h-full border-r border-[#222226] bg-[#121214] flex flex-col relative select-none ${
        isDraggingOver ? 'ring-2 ring-inset ring-[#5b8def]' : ''
      }`}
    >
      {/* Hidden file input */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={(e) => e.target.files && handleFiles(e.target.files)}
        multiple
        accept=".mp4,.mp3,.wav,video/mp4,audio/mpeg,audio/wav,audio/x-wav"
        className="hidden"
      />

      {/* Drag overlay indicator */}
      {isDraggingOver && (
        <div className="absolute inset-0 bg-[#121214]/90 border-2 border-dashed border-[#5b8def] z-30 flex flex-col items-center justify-center p-4 text-center pointer-events-none">
          <Upload className="w-8 h-8 text-[#5b8def] mb-2 animate-bounce" />
          <span className="text-xs font-semibold text-[#ffffff]">Drop media files to add</span>
          <span className="text-[10px] text-[#8e8e93]">.mp4, .mp3, .wav</span>
        </div>
      )}

      {/* Tabs Header (Media / History) */}
      <div className="h-10 border-b border-[#222226] flex items-center px-2 gap-1 bg-[#121214] shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('media')}
          className={`flex-1 py-1.5 px-2 rounded-md text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
            activeTab === 'media'
              ? 'bg-[#1c1c20] text-[#ffffff] border border-[#222226]'
              : 'text-[#8e8e93] hover:text-[#ffffff] hover:bg-[#16181d]'
          }`}
        >
          <Film className="w-3.5 h-3.5" />
          <span>Media</span>
          <span className="text-[10px] tabular-nums text-[#8e8e93] ml-0.5">({mediaItems.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('history')}
          className={`flex-1 py-1.5 px-2 rounded-md text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
            activeTab === 'history'
              ? 'bg-[#1c1c20] text-[#ffffff] border border-[#222226]'
              : 'text-[#8e8e93] hover:text-[#ffffff] hover:bg-[#16181d]'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>History</span>
          <span className="text-[10px] tabular-nums text-[#8e8e93] ml-0.5">({snapshots.length})</span>
        </button>
      </div>

      {/* Tab 1: MEDIA */}
      {activeTab === 'media' && (
        <div className="flex-1 flex flex-col overflow-hidden min-h-0">
          {/* Top upload action bar */}
          <div className="p-2.5 border-b border-[#222226] flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="w-full py-1.5 px-3 bg-[#1c1c20] hover:bg-[#252830] text-[#ffffff] text-xs font-medium rounded-md border border-[#222226] transition flex items-center justify-center gap-1.5 shadow-sm"
              title="Upload video (.mp4) or audio (.mp3, .wav)"
            >
              {isUploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5b8def]" />
                  <span>Importing...</span>
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5 text-[#5b8def]" />
                  <span>Upload Media</span>
                </>
              )}
            </button>
          </div>

          {/* Status message */}
          {statusMsg && (
            <div className="px-3 py-1.5 bg-[#000000] border-b border-[#222226] text-[11px] text-[#8e8e93] truncate shrink-0">
              {statusMsg}
            </div>
          )}

          {/* Compact Media Rows */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#222226]/60 p-1">
            {mediaItems.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-6 text-center text-[#8e8e93] space-y-2">
                <Upload className="w-6 h-6 text-[#8e8e93]/50" />
                <p className="text-xs">No media files yet.</p>
                <p className="text-[10px] text-[#8e8e93]/70">
                  Click Upload or drop .mp4, .mp3, or .wav files anywhere in this sidebar.
                </p>
              </div>
            ) : (
              mediaItems.map((item) => {
                const isAudio =
                  item.name.toLowerCase().endsWith('.mp3') ||
                  item.name.toLowerCase().endsWith('.wav');

                return (
                  <div
                    key={item.id}
                    className="group px-2.5 py-2 flex items-center justify-between gap-2 hover:bg-[#1a1c22] rounded-md transition"
                  >
                    <div className="flex items-center space-x-2 min-w-0 flex-1">
                      <div className="shrink-0 text-[#8e8e93]">
                        {isAudio ? <Music className="w-3.5 h-3.5" /> : <Film className="w-3.5 h-3.5" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="block text-xs font-medium text-[#ffffff] truncate" title={item.name}>
                          {item.name}
                        </span>
                        <span className="block text-[10px] text-[#8e8e93]">
                          <span className="font-mono tabular-nums">{item.duration.toFixed(1)}s</span> &bull; {isAudio ? 'A1' : 'V1'}
                        </span>
                      </div>
                    </div>

                    {/* Add button on hover */}
                    {onAddMediaToTimeline && (
                      <button
                        type="button"
                        onClick={() => onAddMediaToTimeline(item)}
                        className="opacity-0 group-hover:opacity-100 px-2 py-1 bg-[#1c1c20] hover:bg-[#ffffff] text-[#8e8e93] hover:text-[#000000] border border-[#222226] rounded text-[10px] font-medium transition shrink-0 flex items-center gap-0.5"
                        title={`Add "${item.name}" to timeline`}
                      >
                        <Plus className="w-3 h-3" />
                        <span>Add</span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Tab 2: HISTORY */}
      {activeTab === 'history' && (
        <div className="flex-1 flex flex-col overflow-hidden min-h-0">
          <div className="flex-1 overflow-y-auto divide-y divide-[#222226]/60 p-1">
            {snapshots.length === 0 ? (
              <div className="p-4 text-center text-xs text-[#8e8e93]">No snapshots created yet.</div>
            ) : (
              [...snapshots].reverse().map((snap) => {
                const isLatest = snap.id === latestSnapshotId;
                const isSelected = snap.id === selectedSnapshotId;
                const dateStr = new Date(snap.createdAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                });

                return (
                  <div key={snap.id} className="transition">
                    <div
                      onClick={() => {
                        const nextId = isSelected ? null : snap.id;
                        setSelectedSnapshotId(nextId);
                        if (!nextId) {
                          if (onSelectSnapshot) onSelectSnapshot(null, null);
                        } else {
                          const idx = snapshots.findIndex((s) => s.id === nextId);
                          const prev = idx > 0 ? snapshots[idx - 1] : null;
                          const comp = customCompareId ? snapshots.find((s) => s.id === customCompareId) || prev : prev;
                          if (onSelectSnapshot) onSelectSnapshot(snap, comp);
                        }
                      }}
                      className={`group px-2.5 py-2.5 cursor-pointer rounded-md transition select-none ${
                        isSelected
                          ? 'bg-[#1c2230] border border-[#5b8def]/40'
                          : 'hover:bg-[#1a1c22]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <span className="text-xs font-semibold text-[#ffffff] truncate flex-1" title={snap.message}>
                          {snap.message}
                        </span>
                        {isLatest && (
                          <span className="text-[9px] uppercase px-1.5 py-0.2 rounded-full bg-[#1c1c20] text-[#8e8e93] border border-[#222226] shrink-0 font-semibold">
                            Latest
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between text-[10px] text-[#8e8e93] tabular-nums">
                        <span className="truncate max-w-[120px]">{snap.author}</span>
                        <span>{dateStr} &bull; {snap.timeline.clips.length} clip{snap.timeline.clips.length !== 1 ? 's' : ''}</span>
                      </div>

                      <div className="flex items-center justify-between mt-1 text-[10px] text-[#8e8e93]">
                        <button
                          type="button"
                          onClick={(e) => handleCopyId(e, snap.id)}
                          className="hover:text-[#ffffff] flex items-center gap-1 transition"
                          title={`Copy snapshot ID: ${snap.id}`}
                        >
                          {copiedId === snap.id ? (
                            <Check className="w-2.5 h-2.5 text-[#4aa56b]" />
                          ) : (
                            <Copy className="w-2.5 h-2.5" />
                          )}
                          <span>{snap.id.slice(0, 8)}</span>
                        </button>

                        {onBranchFromSnapshot && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onBranchFromSnapshot(snap.id);
                            }}
                            className="opacity-0 group-hover:opacity-100 hover:text-[#5b8def] transition flex items-center gap-0.5"
                            title="Start new variation from this checkpoint"
                          >
                            <span>Branch</span>
                            <ArrowRight className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Diff Inspection when selected */}
                    {isSelected && (
                      <div className="p-2.5 bg-[#0a0b0e] border-y border-[#222226] text-xs space-y-2">
                        {selectedIndex === 0 ? (
                          <p className="text-[11px] text-[#8e8e93] italic">
                            Initial snapshot, no earlier version.
                          </p>
                        ) : (
                          <>
                            {/* Compare with selector */}
                            <div className="flex items-center justify-between gap-1 text-[10px] text-[#8e8e93]">
                              <span>Compare with:</span>
                              <select
                                value={customCompareId || (defaultPreviousSnapshot ? defaultPreviousSnapshot.id : '')}
                                onChange={(e) => {
                                  const compId = e.target.value;
                                  setCustomCompareId(compId);
                                  const withSnap = snapshots.find((s) => s.id === compId) || null;
                                  if (onSelectSnapshot) onSelectSnapshot(snap, withSnap);
                                }}
                                className="bg-[#121214] border border-[#222226] rounded px-1.5 py-0.5 text-[#ffffff] text-[10px] focus:outline-none max-w-[150px] truncate"
                              >
                                {snapshots
                                  .filter((s) => s.id !== snap.id)
                                  .reverse()
                                  .map((s) => (
                                    <option key={s.id} value={s.id}>
                                      {s.message}
                                    </option>
                                  ))}
                              </select>
                            </div>

                            {/* Render Compact Diff */}
                            {compareSnapshot && (
                              <div className="pt-1">
                                <DiffViewer
                                  baseTimeline={compareSnapshot.timeline}
                                  variationTimeline={snap.timeline}
                                  onSelectClip={onSelectClip}
                                />
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
