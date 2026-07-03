'use client';

import { useState } from 'react';
import { useTheme } from '@/lib/theme';
import type { ThemeMode } from '@/lib/types';

// ─────────────────────────────────────────────────────────────────────────────
// OverflowMenu (2c + 1a note 8) — APPEARANCE segmented (System/Light/Dark),
// Keyboard shortcuts (inline expand), About README Bot (inline blurb),
// Clear history (inline confirm → onClearHistory).
// ─────────────────────────────────────────────────────────────────────────────

export interface OverflowMenuProps {
  /** Clear all chat history for the current workspace. */
  onClearHistory: () => void;
  /** Dismiss the menu. */
  onClose: () => void;
}

const MODES: ThemeMode[] = ['system', 'light', 'dark'];
const LABELS: Record<ThemeMode, string> = { system: 'System', light: 'Light', dark: 'Dark' };

export default function OverflowMenu({ onClearHistory, onClose }: OverflowMenuProps) {
  const { mode, setMode } = useTheme();
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  void onClose;

  return (
    <div className="rb-menu">
      <div style={{ padding: '8px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="rb-menu-label" style={{ padding: 0 }}>
          APPEARANCE
        </span>
        <div className="rb-segmented">
          {MODES.map((m) => (
            <button
              key={m}
              type="button"
              className={'rb-seg-option' + (mode === m ? ' rb-active' : '')}
              onClick={() => setMode(m)}
            >
              {LABELS[m]}
            </button>
          ))}
        </div>
      </div>

      <div className="rb-menu-divider" />

      <div className="rb-menu-item" onClick={() => setShowShortcuts((v) => !v)}>
        Keyboard shortcuts
        <span className="rb-menu-hint">{showShortcuts ? '▴' : '▾'}</span>
      </div>
      {showShortcuts && (
        <div style={{ padding: '2px 14px 10px', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div className="rb-menu-row-sub">
            <code>Enter</code> send
          </div>
          <div className="rb-menu-row-sub">
            <code>Shift+Enter</code> newline
          </div>
          <div className="rb-menu-row-sub">
            <code>Esc</code> close menus
          </div>
        </div>
      )}

      <div className="rb-menu-item" onClick={() => setShowAbout((v) => !v)}>
        About README Bot
        <span className="rb-menu-hint">{showAbout ? '▴' : '▾'}</span>
      </div>
      {showAbout && (
        <div style={{ padding: '2px 14px 10px' }}>
          <div className="rb-menu-row-sub" style={{ lineHeight: 1.5 }}>
            Reads a workflow workspace and drafts a README that preserves the business process — not
            just the code. Version 2.0.
          </div>
        </div>
      )}

      <div className="rb-menu-divider" />

      {confirmClear ? (
        <div style={{ padding: '8px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="rb-menu-row-sub" style={{ color: 'var(--error)' }}>
            Clear all chat history for this workspace?
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="rb-btn-outline"
              onClick={() => setConfirmClear(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="rb-btn-solid-warn"
              onClick={() => {
                setConfirmClear(false);
                onClearHistory();
              }}
            >
              Confirm
            </button>
          </div>
        </div>
      ) : (
        <div className="rb-menu-footer rb-danger" onClick={() => setConfirmClear(true)}>
          Clear history…
          <span className="rb-menu-hint">requires confirm</span>
        </div>
      )}
    </div>
  );
}
