'use client';

import type { WorkspaceInfo } from '@/lib/types';

// ─────────────────────────────────────────────────────────────────────────────
// TopBar — 52px header: logo, title, workspace chip (opens WorkspaceMenu),
// spacer, Generate/Stop button, overflow ⋯ (opens OverflowMenu).
// Menu opening is delegated to page.tsx via the on* callbacks (page.tsx anchors
// and renders WorkspaceMenu/OverflowMenu itself).
// ─────────────────────────────────────────────────────────────────────────────

export interface TopBarProps {
  /** Current workspace (undefined on first run). */
  workspace?: WorkspaceInfo;
  /** True when a valid workspace is selected — enables Generate. */
  canGenerate: boolean;
  /** True while a generation run is streaming — flips button to Generating…/Stop. */
  running: boolean;
  /** Open the native folder picker to select/replace a workspace. */
  onSelectWorkspace: () => void;
  /** Open the workspace switcher menu (2a). */
  onOpenWorkspaceMenu: () => void;
  /** Fire the Generate README sentinel (via ChatHandle.generate). */
  onGenerate: () => void;
  /** Stop the current run (via ChatHandle.stop). */
  onStop: () => void;
  /** Open the overflow ⋯ menu (appearance, shortcuts, about, clear history). */
  onOpenOverflow: () => void;
}

/** Status dot class from a workspace status (valid → ok, invalid → warn, else err). */
function statusDotClass(status: WorkspaceInfo['status']): string {
  if (status === 'valid') return 'rb-ok';
  if (status === 'invalid') return 'rb-warn';
  return 'rb-err';
}

/** Display path as "parent/Name" using the last two path segments. */
function displayPath(path: string, name: string): string {
  const parts = path.replace(/\/+$/, '').split('/').filter(Boolean);
  if (parts.length >= 2) return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
  return name;
}

export default function TopBar({
  workspace,
  canGenerate,
  running,
  onSelectWorkspace,
  onOpenWorkspaceMenu,
  onGenerate,
  onStop,
  onOpenOverflow,
}: TopBarProps) {
  return (
    <header className="rb-topbar">
      <div className="rb-logo">R</div>
      <div className="rb-title">README Bot</div>

      {workspace ? (
        <button type="button" className="rb-ws-chip" onClick={onOpenWorkspaceMenu}>
          <span className={'rb-status-dot ' + statusDotClass(workspace.status)} />
          <span className="rb-ws-path">{displayPath(workspace.path, workspace.name)}</span>
          {typeof workspace.fileCount === 'number' && (
            <span className="rb-ws-count">· {workspace.fileCount} files</span>
          )}
          <span
            className="rb-ws-change"
            role="button"
            tabIndex={0}
            onClick={(e) => {
              e.stopPropagation();
              onSelectWorkspace();
            }}
          >
            Change
          </span>
        </button>
      ) : (
        <button type="button" className="rb-ws-chip" onClick={onSelectWorkspace}>
          <span className="rb-status-dot rb-err" />
          <span className="rb-ws-path">Select workspace…</span>
        </button>
      )}

      <div className="rb-topbar-spacer" />

      {running ? (
        <button type="button" className="rb-generate rb-running" onClick={onStop}>
          Generating… <span className="rb-stop-glyph">▢</span> Stop
        </button>
      ) : (
        <button
          type="button"
          className="rb-generate"
          disabled={!canGenerate}
          title={canGenerate ? undefined : 'Select a valid workspace to generate a README'}
          onClick={onGenerate}
        >
          Generate README
        </button>
      )}

      <button type="button" className="rb-icon-btn" onClick={onOpenOverflow} aria-label="More">
        ⋯
      </button>
    </header>
  );
}
