'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Copy, Check, Upload, Plus, Send, RefreshCw, PanelLeft, PanelRight } from 'lucide-react';

interface EditorTopBarProps {
  projectId: string;
  projectName: string;
  role: 'Lead' | 'Collaborator';
  currentSnapshotName: string;
  currentSnapshotId?: string;
  hasDraftChanges?: boolean;
  draftDiffSummary?: { added: number; modified: number; removed: number } | null;
  onSaveSnapshot?: () => void;
  onOpenCollaboratorTab?: () => void;
  onNewVariation?: () => void;
  onSendForReview?: () => void;
  onSyncFromMain?: () => void;
  isBaseSnapshotOutdated?: boolean;
  activeVariationName?: string;
  activeVariationStatus?: string;
  isLeftSidebarOpen?: boolean;
  onToggleLeftSidebar?: () => void;
  isRightPanelOpen?: boolean;
  onToggleRightPanel?: () => void;
}

export function EditorTopBar({
  projectId,
  projectName,
  role,
  currentSnapshotName,
  currentSnapshotId,
  hasDraftChanges = false,
  draftDiffSummary,
  onSaveSnapshot,
  onOpenCollaboratorTab,
  onNewVariation,
  onSendForReview,
  onSyncFromMain,
  isBaseSnapshotOutdated = false,
  activeVariationName,
  activeVariationStatus,
  isLeftSidebarOpen = true,
  onToggleLeftSidebar,
  isRightPanelOpen = true,
  onToggleRightPanel,
}: EditorTopBarProps) {
  const [copiedId, setCopiedId] = useState(false);

  const handleCopyId = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (currentSnapshotId && typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(currentSnapshotId);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    }
  };

  return (
    <header className="h-12 bg-[#181818] border-b border-[#282828] px-3.5 flex items-center justify-between shrink-0 select-none z-30">
      {/* Left: Project name, Role badge, Current snapshot name */}
      <div className="flex items-center space-x-3 min-w-0">
        {/* Toggle Left Sidebar Button */}
        {onToggleLeftSidebar && (
          <button
            type="button"
            onClick={onToggleLeftSidebar}
            className={`p-1.5 rounded-md border transition flex items-center justify-center shrink-0 ${
              isLeftSidebarOpen
                ? 'bg-[#242424] text-[#f4f4f4] border-[#2e2e2e]'
                : 'bg-transparent text-[#8e8e8e] hover:text-[#f4f4f4] hover:bg-[#242424] border-[#282828]'
            }`}
            title={isLeftSidebarOpen ? 'Collapse Panel' : 'Expand Panel'}
          >
            <PanelLeft className="w-3.5 h-3.5" />
          </button>
        )}

        {/* App Logo / Link */}
        <Link
          href="/"
          className="flex items-center space-x-2 text-[#f4f4f4] font-bold text-xs hover:text-[#ffffff] transition shrink-0"
          title="Return to Home"
        >
          <div className="w-6 h-6 rounded-md bg-[#242424] border border-[#2e2e2e] flex items-center justify-center text-[#f4f4f4]">
            <svg className="w-3 h-3 fill-current" viewBox="0 0 24 24">
              <path d="M4 4h10v4H4V4zm0 6h16v4H4v-4zm0 6h12v4H4v-4z" />
            </svg>
          </div>
          <span className="tracking-tight hidden sm:inline font-semibold">video-vc</span>
        </Link>

        <span className="text-[#333333] text-xs">/</span>

        {/* Project Name */}
        <span className="text-xs font-semibold text-[#f4f4f4] truncate max-w-[140px] sm:max-w-[200px]" title={projectName}>
          {projectName}
        </span>

        {/* Role Badge */}
        <span className="text-[10px] uppercase font-semibold px-2 py-0.5 rounded-full bg-[#242424] text-[#a1a1a1] border border-[#2e2e2e] shrink-0">
          {role}
        </span>

        <span className="text-[#333333] text-xs">|</span>

        {/* Current Snapshot Name */}
        <div className="flex items-center space-x-1.5 text-xs text-[#8e8e8e] truncate min-w-0">
          <span className="shrink-0">{role === 'Lead' ? 'Snapshot:' : 'Base:'}</span>
          <strong className="text-[#f4f4f4] font-medium truncate max-w-[160px] sm:max-w-[240px]" title={currentSnapshotName}>
            &quot;{currentSnapshotName}&quot;
          </strong>

          {currentSnapshotId && (
            <button
              type="button"
              onClick={handleCopyId}
              className="text-[#8e8e8e] hover:text-[#f4f4f4] p-0.5 rounded transition shrink-0"
              title={`Snapshot ID: ${currentSnapshotId} (Click to copy)`}
            >
              {copiedId ? <Check className="w-3 h-3 text-[#4aa56b]" /> : <Copy className="w-3 h-3" />}
            </button>
          )}

          {activeVariationName && (
            <>
              <span className="text-[#333333]">/</span>
              <span className="text-xs text-[#8e8e8e] shrink-0">Variation:</span>
              <span className="text-[#f4f4f4] font-medium truncate max-w-[150px]" title={activeVariationName}>
                {activeVariationName}
              </span>
              {activeVariationStatus && (
                <span className="text-[9px] uppercase px-1.5 py-0.2 rounded-full bg-[#242424] text-[#a1a1a1] border border-[#2e2e2e] font-semibold">
                  {activeVariationStatus}
                </span>
              )}
            </>
          )}
        </div>
      </div>

      {/* Right Controls */}
      <div className="flex items-center space-x-2 shrink-0">
        {role === 'Lead' ? (
          <>
            {/* Draft status indicator if changes exist */}
            {hasDraftChanges && draftDiffSummary && (
              <span className="hidden md:inline-flex text-[10px] tabular-nums px-2 py-0.5 rounded-full bg-[#c9973a]/12 text-[#c9973a] border border-[#c9973a]/30 font-medium">
                Draft: +{draftDiffSummary.added} ~{draftDiffSummary.modified} -{draftDiffSummary.removed}
              </span>
            )}

            {/* Save snapshot (primary button) */}
            {onSaveSnapshot && (
              <button
                type="button"
                onClick={onSaveSnapshot}
                className="px-3 py-1.5 bg-[#ffffff] hover:bg-[#e2e2e2] text-[#000000] text-xs font-semibold rounded-md transition flex items-center gap-1.5 shadow-sm"
                title={hasDraftChanges ? "Publish current working draft as a new snapshot" : "Create a new snapshot milestone"}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Save snapshot</span>
              </button>
            )}

            {/* Open collaborator tab */}
            <a
              href={`/join/${projectId}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-1.5 bg-[#242424] hover:bg-[#2c2c2c] text-[#e4e4e4] hover:text-[#ffffff] text-xs font-medium rounded-md border border-[#2e2e2e] transition flex items-center gap-1.5"
              title="Open Collaborator view in a new tab"
            >
              <span>Open collaborator tab</span>
              <ExternalLink className="w-3 h-3 text-[#8e8e8e]" />
            </a>
          </>
        ) : (
          <>
            {/* Collaborator: Sync from Main if outdated */}
            {isBaseSnapshotOutdated && onSyncFromMain && (
              <button
                type="button"
                onClick={onSyncFromMain}
                className="px-2.5 py-1.5 bg-[#ffffff] hover:bg-[#e2e2e2] text-[#000000] text-xs font-semibold rounded-md transition flex items-center gap-1.5 shadow-sm"
                title="Lead pushed new changes to Main. Click to rebase trims into this variation"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Sync from Main</span>
              </button>
            )}

            {/* New variation */}
            {onNewVariation && (
              <button
                type="button"
                onClick={onNewVariation}
                className="px-3 py-1.5 bg-[#242424] hover:bg-[#2c2c2c] text-[#e4e4e4] hover:text-[#ffffff] text-xs font-medium rounded-md border border-[#2e2e2e] transition flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New variation</span>
              </button>
            )}

            {/* Send for review */}
            {onSendForReview && (
              <button
                type="button"
                onClick={onSendForReview}
                className="px-3.5 py-1.5 bg-[#ffffff] hover:bg-[#e2e2e2] text-[#000000] text-xs font-semibold rounded-md transition flex items-center gap-1.5 shadow-sm"
              >
                <Send className="w-3 h-3 fill-current" />
                <span>Send for review</span>
              </button>
            )}
          </>
        )}
      </div>
    </header>
  );
}
