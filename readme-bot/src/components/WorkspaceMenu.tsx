'use client';

import type { RecentWorkspace, WorkspaceStatus } from '@/lib/types';

// ─────────────────────────────────────────────────────────────────────────────
// WorkspaceMenu (2a) — RECENT WORKSPACES list + "Add workspace folder…".
// Each row: status dot (per lastStatus), mono name, sub-line
// "path · README state · N chats", and a ✓ on the current workspace.
// ─────────────────────────────────────────────────────────────────────────────

export interface WorkspaceMenuProps {
  /** Recent workspaces (last 8), most-recent first. */
  recents: RecentWorkspace[];
  /** Path of the currently-open workspace (for the ✓ marker). */
  currentPath?: string;
  /** Switch to an existing recent workspace. */
  onSelect: (path: string) => void;
  /** Open the native picker to add a new workspace folder. */
  onAddWorkspace: () => void;
  /** Dismiss the menu. */
  onClose: () => void;
}

function statusDotClass(status: WorkspaceStatus): string {
  if (status === 'valid') return 'rb-ok';
  if (status === 'invalid') return 'rb-warn';
  return 'rb-err';
}

/** Shorten a path to "parent/Name" for the sub-line. */
function shortPath(path: string): string {
  const parts = path.replace(/\/+$/, '').split('/').filter(Boolean);
  if (parts.length >= 2) return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
  return path;
}

function subLine(w: RecentWorkspace): string {
  const bits: string[] = [shortPath(w.path)];
  if (w.readmeState) bits.push(w.readmeState);
  if (typeof w.chatCount === 'number') {
    bits.push(`${w.chatCount} chat${w.chatCount === 1 ? '' : 's'}`);
  }
  return bits.join(' · ');
}

export default function WorkspaceMenu({
  recents,
  currentPath,
  onSelect,
  onAddWorkspace,
  onClose,
}: WorkspaceMenuProps) {
  void onClose;
  return (
    <div className="rb-menu rb-menu-wide">
      <div className="rb-menu-label">RECENT WORKSPACES</div>
      {recents.length === 0 && (
        <div className="rb-menu-row" style={{ cursor: 'default' }}>
          <div className="rb-menu-row-sub">No recent workspaces yet.</div>
        </div>
      )}
      {recents.map((w) => {
        const current = w.path === currentPath;
        return (
          <div
            key={w.path}
            className={'rb-menu-row' + (current ? ' rb-current' : '')}
            onClick={() => onSelect(w.path)}
          >
            <span className={'rb-status-dot ' + statusDotClass(w.lastStatus)} />
            <div style={{ minWidth: 0 }}>
              <div className="rb-menu-row-title">{w.name}</div>
              <div className="rb-menu-row-sub">{subLine(w)}</div>
            </div>
            {current && <span className="rb-menu-check">✓</span>}
          </div>
        );
      })}
      <div className="rb-menu-footer" onClick={onAddWorkspace}>
        + Add workspace folder…
      </div>
    </div>
  );
}
