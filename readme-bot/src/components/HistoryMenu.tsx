'use client';

import { useState } from 'react';
import type { SessionMeta } from '@/lib/types';

// ─────────────────────────────────────────────────────────────────────────────
// HistoryMenu (2b) — sessions drawer scoped to the workspace.
// SESSIONS — <NAME> + "+ New chat"; rows show title + a sub-line
// "Today 2:41 PM · produced README vN · N messages"; footer "Clear all
// sessions…" with an inline confirm.
// ─────────────────────────────────────────────────────────────────────────────

export interface HistoryMenuProps {
  /** Display name of the current workspace (for the SESSIONS — NAME header). */
  workspaceName: string;
  /** Sessions for this workspace, most-recent first. */
  sessions: SessionMeta[];
  /** Id of the currently-open session. */
  currentSessionId?: string;
  /** Switch to a session. */
  onSelectSession: (id: string) => void;
  /** Start a new chat session. */
  onNewChat: () => void;
  /** Clear all sessions for this workspace. */
  onClearAll: () => void;
  /** Dismiss the drawer. */
  onClose: () => void;
}

/** "Today 2:41 PM" / "Yesterday 2:41 PM" / "Jan 3, 2:41 PM" style. */
function relativeStamp(at: number): string {
  const d = new Date(at);
  const now = new Date();
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return `Today ${time}`;
  if (sameDay(d, yesterday)) return `Yesterday ${time}`;
  const date = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${date}, ${time}`;
}

function subLine(s: SessionMeta): string {
  const bits: string[] = [relativeStamp(s.createdAt)];
  if (s.readmeVersion) bits.push(`produced README v${s.readmeVersion}`);
  bits.push(`${s.messageCount} message${s.messageCount === 1 ? '' : 's'}`);
  return bits.join(' · ');
}

export default function HistoryMenu({
  workspaceName,
  sessions,
  currentSessionId,
  onSelectSession,
  onNewChat,
  onClearAll,
  onClose,
}: HistoryMenuProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  void onClose;

  return (
    <div className="rb-menu rb-menu-wide">
      <div className="rb-menu-row" style={{ cursor: 'default' }}>
        <span className="rb-menu-label" style={{ padding: 0 }}>
          SESSIONS — {workspaceName.toUpperCase()}
        </span>
        <span
          className="rb-menu-check"
          style={{ color: 'var(--accent-link)', cursor: 'pointer', fontWeight: 600 }}
          onClick={onNewChat}
        >
          + New chat
        </span>
      </div>

      {sessions.length === 0 && (
        <div className="rb-menu-row" style={{ cursor: 'default' }}>
          <div className="rb-menu-row-sub">No sessions yet.</div>
        </div>
      )}

      {sessions.map((s) => (
        <div
          key={s.id}
          className={'rb-menu-row' + (s.id === currentSessionId ? ' rb-current' : '')}
          onClick={() => onSelectSession(s.id)}
        >
          <div style={{ minWidth: 0 }}>
            <div className="rb-menu-row-title" style={{ fontFamily: 'var(--font-ui)' }}>
              {s.title}
            </div>
            <div className="rb-menu-row-sub">{subLine(s)}</div>
          </div>
          {s.id === currentSessionId && <span className="rb-menu-check">✓</span>}
        </div>
      ))}

      {confirmClear ? (
        <div style={{ padding: '8px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="rb-menu-row-sub" style={{ color: 'var(--error)' }}>
            Clear all sessions for this workspace?
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="rb-btn-outline" onClick={() => setConfirmClear(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="rb-btn-solid-warn"
              onClick={() => {
                setConfirmClear(false);
                onClearAll();
              }}
            >
              Confirm
            </button>
          </div>
        </div>
      ) : (
        <div className="rb-menu-footer rb-danger" onClick={() => setConfirmClear(true)}>
          Clear all sessions…
          <span className="rb-menu-hint">requires confirm</span>
        </div>
      )}
    </div>
  );
}
