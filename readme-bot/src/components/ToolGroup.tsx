'use client';

import { useEffect, useRef, useState } from 'react';

// ─────────────────────────────────────────────────────────────────────────────
// ToolGroup — bordered card grouping consecutive tool parts (design 1a).
//   Header: "✓ Ran N tools · 12.4s · Collapse ▴"
//   Rows (zebra): toolName (mono, violet) + primary arg (mono, faint) +
//                 result summary (right, ui) + status glyph.
//   Failed rows keep an error style and stay visible.
//   Opens when the group first appears during a run and then stays stable;
//   user toggles override it. Elapsed time measured client-side from the first
//   part appearing to the last one completing.
// This file also absorbs the old ToolCallDisplay row rendering.
// ─────────────────────────────────────────────────────────────────────────────

type LoosePart = Record<string, unknown>;

// The part-type string the client sees for the draftReadme tool.
const DRAFT_README_TYPE = 'tool-draftReadme';

/** A tool part's state per AI SDK v7. */
type ToolState =
  | 'input-streaming'
  | 'input-available'
  | 'approval-requested'
  | 'approval-responded'
  | 'output-available'
  | 'output-error';

function toolNameOf(part: LoosePart): string {
  const type = part.type as string;
  if (type === 'dynamic-tool') return (part.toolName as string) ?? 'tool';
  return type.replace(/^tool-/, '');
}

function stateOf(part: LoosePart): ToolState | undefined {
  return part.state as ToolState | undefined;
}

function inputOf(part: LoosePart): Record<string, unknown> | undefined {
  return (part.input as Record<string, unknown> | undefined) ?? undefined;
}

function outputStringOf(part: LoosePart): string | undefined {
  const out = part.output;
  if (out === undefined || out === null) return undefined;
  return typeof out === 'string' ? out : JSON.stringify(out);
}

/** Primary arg to show in the row — first defined of these keys. */
function primaryArg(input: Record<string, unknown> | undefined): string {
  if (!input) return '';
  for (const key of ['filePath', 'pattern', 'subdirectory', 'hint', 'focusArea', 'fileName']) {
    const v = input[key];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

/**
 * Result summary. If the output's first line begins with the ⟨summary⟩ marker,
 * use that text; otherwise fall back to a char count.
 */
function resultSummary(part: LoosePart): string {
  const out = outputStringOf(part);
  if (!out) return '';
  const firstLine = out.split('\n', 1)[0];
  if (firstLine.startsWith('⟨summary⟩')) {
    return firstLine.slice('⟨summary⟩'.length).trim();
  }
  // sensible fallback
  return `${out.length.toLocaleString()} chars`;
}

function isFailed(part: LoosePart): boolean {
  const state = stateOf(part);
  if (state === 'output-error') return true;
  const out = outputStringOf(part);
  if (out && (out.startsWith('Error') || out.startsWith('Security error'))) return true;
  return false;
}

function isRunning(part: LoosePart): boolean {
  const state = stateOf(part);
  return state === 'input-streaming' || state === 'input-available' || state === 'approval-requested';
}

function isComplete(part: LoosePart): boolean {
  const state = stateOf(part);
  return state === 'output-available' || state === 'output-error';
}

function errorTextOf(part: LoosePart): string {
  const state = stateOf(part);
  if (state === 'output-error') {
    const et = part.errorText as string | undefined;
    return et && et.trim() ? et.trim() : 'tool error';
  }
  const out = outputStringOf(part);
  if (out) {
    const firstLine = out.split('\n', 1)[0];
    return firstLine.replace(/^Security error:\s*/i, '').replace(/^Error[^:]*:\s*/i, '').trim() || 'failed';
  }
  return 'failed';
}

interface ToolGroupProps {
  toolParts: LoosePart[];
  /** When set, forces the group open/closed (e.g. "View sources" chip). */
  forceExpanded?: boolean | null;
  /** Notified when the user manually toggles the header. */
  onUserToggle?: (expanded: boolean) => void;
}

export default function ToolGroup({ toolParts, forceExpanded, onUserToggle }: ToolGroupProps) {
  const anyRunning = toolParts.some((p) => isRunning(p));
  const allComplete = toolParts.length > 0 && toolParts.every((p) => isComplete(p));

  // Start open for live tool calls, then keep the state stable unless the user
  // toggles it or the parent explicitly forces the last group via "View sources".
  const [expandedState, setExpandedState] = useState(() => anyRunning);
  const openedForRunRef = useRef(anyRunning);

  // Elapsed time: start clock when first part appears, freeze when all complete.
  const startRef = useRef<number>(Date.now());
  const [elapsedMs, setElapsedMs] = useState(0);
  const frozenRef = useRef<number | null>(null);

  useEffect(() => {
    if (frozenRef.current !== null) return; // already frozen
    if (allComplete) {
      frozenRef.current = Date.now() - startRef.current;
      setElapsedMs(frozenRef.current);
      return;
    }
    const id = setInterval(() => setElapsedMs(Date.now() - startRef.current), 200);
    return () => clearInterval(id);
  }, [allComplete]);

  useEffect(() => {
    if (!anyRunning || openedForRunRef.current) return;
    openedForRunRef.current = true;
    setExpandedState(true);
  }, [anyRunning]);

  const expanded =
    forceExpanded === true || forceExpanded === false ? forceExpanded : expandedState;

  const groupStatus = anyRunning ? 'running' : toolParts.some((p) => isFailed(p)) ? 'err' : 'ok';
  const glyph = groupStatus === 'running' ? '⟳' : groupStatus === 'err' ? '✕' : '✓';
  const seconds = (frozenRef.current ?? elapsedMs) / 1000;
  const timeLabel = anyRunning ? `${seconds.toFixed(1)}s` : `${seconds.toFixed(1)}s`;
  const title = anyRunning
    ? `Running ${toolParts.length} tool${toolParts.length === 1 ? '' : 's'}`
    : `Ran ${toolParts.length} tool${toolParts.length === 1 ? '' : 's'}`;

  const toggle = () => {
    const next = !expanded;
    setExpandedState(next);
    onUserToggle?.(next);
  };

  return (
    <div className="rb-toolgroup">
      <div
        className={`rb-toolgroup-header${expanded ? '' : ' rb-collapsed'}`}
        onClick={toggle}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            toggle();
          }
        }}
      >
        <span className={`rb-toolgroup-status rb-${groupStatus}`}>{glyph}</span>
        <span className="rb-toolgroup-title">{title}</span>
        <span className="rb-toolgroup-time">{timeLabel}</span>
        <span className="rb-toolgroup-toggle">{expanded ? 'Collapse ▴' : 'Expand ▾'}</span>
      </div>

      {expanded && (
        <div className="rb-toolgroup-rows">
          {toolParts.map((part, idx) => {
            const name = toolNameOf(part);
            const arg = primaryArg(inputOf(part));
            const running = isRunning(part);
            const failed = isFailed(part);
            const key = (part.toolCallId as string) || `${name}-${idx}`;

            if (failed) {
              return (
                <div key={key} className="rb-tool-row-failed">
                  <span className="rb-tool-status rb-err">✕</span>
                  <span className="rb-tool-name">{name}</span>
                  {arg && <span className="rb-tool-arg">{arg}</span>}
                  <span className="rb-tool-summary">{errorTextOf(part)}</span>
                </div>
              );
            }

            return (
              <div key={key} className="rb-tool-row">
                <span className="rb-tool-name">{name}</span>
                {arg && <span className="rb-tool-arg">{arg}</span>}
                <span className="rb-tool-summary">
                  {running ? '' : resultSummary(part)}
                </span>
                <span className={`rb-tool-status rb-${running ? 'running' : 'ok'}`}>
                  {running ? '⟳' : '✓'}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export { DRAFT_README_TYPE };
