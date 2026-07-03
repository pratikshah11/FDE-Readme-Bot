'use client';

import { useEffect, useRef, useState } from 'react';

// ─────────────────────────────────────────────────────────────────────────────
// FileViewerModal — read-only file content (from GET /api/file?root=&path=),
// mono with line numbers, scrolled to & highlighting an optional line.
// Esc + overlay click close. Header = filename + line badge + close.
// ─────────────────────────────────────────────────────────────────────────────

export interface FileViewerModalProps {
  /** Workspace root — file content fetched from GET /api/file?root=&path=. */
  workspaceRoot: string;
  /** Relative path of the file to display. */
  filePath: string;
  /** Optional 1-based line to scroll to / highlight (from a source chip). */
  line?: number;
  /** Close the modal. */
  onClose: () => void;
}

export default function FileViewerModal({
  workspaceRoot,
  filePath,
  line,
  onClose,
}: FileViewerModalProps) {
  const [content, setContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const hiRef = useRef<HTMLDivElement>(null);

  // ── esc-to-close ──────────────────────────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // ── fetch file content ────────────────────────────────────────────────────
  useEffect(() => {
    if (!workspaceRoot || !filePath) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setContent(null);
    setTruncated(false);
    fetch(
      `/api/file?root=${encodeURIComponent(workspaceRoot)}&path=${encodeURIComponent(filePath)}`
    )
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(typeof data.error === 'string' ? data.error : 'Could not open file');
        } else {
          setContent(typeof data.content === 'string' ? data.content : '');
          setTruncated(Boolean(data.truncated));
        }
      })
      .catch(() => {
        if (!cancelled) setError('Could not open file');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceRoot, filePath]);

  // ── scroll to highlighted line once content renders ───────────────────────
  useEffect(() => {
    if (content == null || !line) return;
    // Defer to next frame so the highlighted row is in the DOM.
    const id = requestAnimationFrame(() => {
      hiRef.current?.scrollIntoView({ block: 'center' });
    });
    return () => cancelAnimationFrame(id);
  }, [content, line]);

  const lines = content != null ? content.split('\n') : [];
  const gutterWidth = String(lines.length).length;

  return (
    <div className="rb-modal-overlay" onClick={onClose}>
      <div className="rb-modal" onClick={(e) => e.stopPropagation()}>
        <div className="rb-modal-header">
          <span className="rb-modal-title">{filePath}</span>
          {line ? (
            <span
              className="rb-draft-pill"
              style={{ marginLeft: 2 }}
              aria-label={`line ${line}`}
            >
              L{line}
            </span>
          ) : null}
          {truncated ? (
            <span style={{ fontSize: 10.5, color: 'var(--text-faint)' }}>truncated</span>
          ) : null}
          <button type="button" className="rb-modal-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="rb-modal-body" ref={bodyRef}>
          {loading && <span style={{ color: 'var(--text-faint)' }}>Loading…</span>}
          {error && !loading && <span style={{ color: 'var(--text-faint)' }}>{error}</span>}
          {!loading && !error && content != null && (
            <div>
              {lines.map((text, i) => {
                const lineNo = i + 1;
                const isHi = line != null && lineNo === line;
                return (
                  <div
                    key={i}
                    ref={isHi ? hiRef : undefined}
                    className={isHi ? 'rb-line-hi' : undefined}
                    style={{ display: 'flex' }}
                  >
                    <span
                      style={{
                        display: 'inline-block',
                        width: `${gutterWidth + 1}ch`,
                        marginRight: 12,
                        textAlign: 'right',
                        color: 'var(--text-faint)',
                        userSelect: 'none',
                        flex: 'none',
                      }}
                    >
                      {lineNo}
                    </span>
                    <span style={{ whiteSpace: 'pre' }}>{text || ' '}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
