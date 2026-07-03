'use client';

import { useState } from 'react';
import type { UIMessage } from 'ai';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import ToolGroup from './ToolGroup';

type LoosePart = Record<string, unknown>;

interface MessageBubbleProps {
  message: UIMessage;
  /** True for the most recent assistant message — gates follow-up chips. */
  isLatestAssistant?: boolean;
  /** True when a README draft exists in this session (shows "Open README"). */
  hasDraft?: boolean;
  /** Number of source files backing the current draft (for "View sources (N)"). */
  sourcesCount?: number;
  /** Open the README pane (page-owned pane visibility). */
  onOpenReadme?: () => void;
}

function isToolPart(part: LoosePart): boolean {
  const type = part.type as string | undefined;
  if (!type) return false;
  return type === 'dynamic-tool' || type.startsWith('tool-');
}

// draftReadme parts are routed to the README pane, not shown as tool rows.
function isDraftPart(part: LoosePart): boolean {
  return (part.type as string) === 'tool-draftReadme';
}

// One rendered block in an assistant turn: either a tool group or a text run.
type Block =
  | { kind: 'group'; parts: LoosePart[]; id: string }
  | { kind: 'text'; text: string; id: string };

export default function MessageBubble({
  message,
  isLatestAssistant,
  hasDraft,
  sourcesCount,
  onOpenReadme,
}: MessageBubbleProps) {
  const isUser = message.role === 'user';
  const parts = (message.parts ?? []) as LoosePart[];

  // "View sources (N)" toggles the last tool group in this message.
  const [sourcesExpanded, setSourcesExpanded] = useState<boolean | null>(null);

  if (parts.length === 0) return null;

  // ── User message → single raised bubble ─────────────────────────────────────
  if (isUser) {
    const text = parts
      .filter((p) => p.type === 'text')
      .map((p) => p.text as string)
      .join('\n')
      .trim();
    if (!text) return null;
    return <div className="rb-msg-user">{text}</div>;
  }

  // ── Assistant message → tool groups + plain text ───────────────────────────
  const blocks: Block[] = [];
  let currentGroup: LoosePart[] = [];
  let lastText = '';

  const flushGroup = () => {
    if (currentGroup.length === 0) return;
    const first = currentGroup[0];
    const id =
      (first.toolCallId as string | undefined) ??
      `${String(first.type ?? 'tool-group')}-${blocks.length}`;
    blocks.push({ kind: 'group', parts: currentGroup, id });
    currentGroup = [];
  };

  parts.forEach((part, i) => {
    if (isDraftPart(part)) return; // routed to pane, never rendered in chat
    if (isToolPart(part)) {
      currentGroup.push(part);
      return;
    }
    if (part.type === 'text') {
      flushGroup();
      const t = (part.text as string) ?? '';
      if (t.trim()) {
        lastText = t;
        blocks.push({ kind: 'text', text: t, id: `t-${i}` });
      }
    }
  });
  flushGroup();

  const groupBlocks = blocks.filter((b) => b.kind === 'group');
  const hasToolGroup = groupBlocks.length > 0;
  const lastGroupId = hasToolGroup ? groupBlocks[groupBlocks.length - 1].id : '';

  // Follow-up chips only under the latest assistant message when a draft exists.
  const showFollowups = Boolean(isLatestAssistant && hasDraft && lastText.trim());

  return (
    <div className="rb-msg-assistant">
      {blocks.map((b) =>
        b.kind === 'group' ? (
          <ToolGroup
            key={b.id}
            toolParts={b.parts}
            forceExpanded={b.id === lastGroupId ? sourcesExpanded : null}
            onUserToggle={
              b.id === lastGroupId ? (exp) => setSourcesExpanded(exp) : undefined
            }
          />
        ) : (
          <div key={b.id} className="rb-assistant-text">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{b.text}</ReactMarkdown>
          </div>
        )
      )}

      {showFollowups && (
        <div className="rb-followups">
          {onOpenReadme && (
            <button
              type="button"
              className="rb-followup-chip rb-primary"
              onClick={onOpenReadme}
            >
              Open README →
            </button>
          )}
          {hasToolGroup && (
            <button
              type="button"
              className="rb-followup-chip"
              onClick={() => setSourcesExpanded((v) => (v === true ? false : true))}
            >
              View sources{typeof sourcesCount === 'number' ? ` (${sourcesCount})` : ''}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
