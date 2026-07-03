'use client';

import { useChat } from '@ai-sdk/react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { DefaultChatTransport } from 'ai';
import type { UIMessage } from 'ai';
import MessageBubble from './MessageBubble';
import type { ChatHandle, ReadmeDraft } from '@/lib/types';

// ─────────────────────────────────────────────────────────────────────────────
// Chat — full internal redesign (Wave 2, direction 1a).
//   • Owns useChat; exposes ChatHandle {generate, stop} via forwardRef.
//   • User text → raised bubble; assistant text → plain markdown (MessageBubble).
//   • Consecutive tool parts grouped into ToolGroup (auto-expand while running).
//   • draftReadme parts routed to page via onDraft (never rendered in chat).
//   • onFilesTouched derives relative paths from readFile inputs +
//     [WORKFLOW FILE: …] / [SCREEN: …] markers in tool outputs.
//   • Model errors → rb-error-callout with Retry / Copy error.
//   • Suggestion chips while thread < 2 user turns; Enter sends, Shift+Enter nl.
// PRESERVES the Wave-1 prop signature + ChatHandle contract exactly (onOpenReadme
// is the only additive, optional prop).
// ─────────────────────────────────────────────────────────────────────────────

const GENERATE_SENTINEL = 'Generate Workflow README';
const DRAFT_README_TYPE = 'tool-draftReadme';

export interface ChatProps {
  /** Workspace root path (used for the transport body + storage key). */
  workspacePath: string;
  /** Session id — combined with workspacePath as the remount key by page.tsx. */
  sessionId: string;
  /** True when a valid workspace is set — gates sending. */
  isWorkspaceValid: boolean;
  /** Initial messages to hydrate this session (from localStorage, provided by page). */
  initialMessages?: UIMessage[];
  /** Called when a new README draft is extracted from a draftReadme tool part. */
  onDraft?: (draft: ReadmeDraft) => void;
  /** Called with the set of relative file paths the model has touched this session. */
  onFilesTouched?: (paths: string[]) => void;
  /** Called when the run (streaming) state changes. */
  onRunStateChange?: (running: boolean) => void;
  /** Persist messages for this session (page owns rb-sessions:<path> storage). */
  onPersistMessages?: (messages: UIMessage[]) => void;
  /** Additive (optional): open the README pane — wired to the "Open README" chip. */
  onOpenReadme?: () => void;
}

type LoosePart = Record<string, unknown>;

function partsOf(m: UIMessage): LoosePart[] {
  return (m.parts ?? []) as LoosePart[];
}

// ── Touched-file extraction ────────────────────────────────────────────────
// readFile input.filePath + markers parsed from inspectWorkflowDefinition /
// findWorkflowScreens outputs: [WORKFLOW FILE: <path>] and [SCREEN: <path>].
const MARKER_RE = /\[(?:WORKFLOW FILE|SCREEN):\s*([^\]]+)\]/g;

function extractTouchedFiles(messages: UIMessage[]): string[] {
  const paths = new Set<string>();
  for (const m of messages) {
    for (const part of partsOf(m)) {
      const type = part.type as string | undefined;
      if (!type) continue;
      const isTool = type === 'dynamic-tool' || type.startsWith('tool-');
      if (!isTool) continue;

      // readFile-style filePath input
      const input = part.input as Record<string, unknown> | undefined;
      const fp = input?.filePath;
      if (typeof fp === 'string' && fp.trim()) paths.add(fp.trim());

      // markers inside the output string
      const out = part.output;
      if (typeof out === 'string') {
        let match: RegExpExecArray | null;
        MARKER_RE.lastIndex = 0;
        while ((match = MARKER_RE.exec(out)) !== null) {
          const p = match[1].trim();
          if (p) paths.add(p);
        }
      }
    }
  }
  return Array.from(paths);
}

// ── Draft extraction ───────────────────────────────────────────────────────
// Every draftReadme call with available input is a distinct draft, numbered in
// message-order (1-based). Returns the latest draft + its version.
interface ExtractedDraft {
  content: string;
  summary?: string;
  sourceFiles?: string[];
  version: number;
}

function extractLatestDraft(messages: UIMessage[]): ExtractedDraft | null {
  let count = 0;
  let latest: ExtractedDraft | null = null;
  for (const m of messages) {
    for (const part of partsOf(m)) {
      if ((part.type as string) !== DRAFT_README_TYPE) continue;
      const state = part.state as string | undefined;
      // Only trust input once it is available (don't parse partial states).
      if (state !== 'input-available' && state !== 'output-available') continue;
      const input = part.input as Record<string, unknown> | undefined;
      const content = input?.content;
      if (typeof content !== 'string' || !content.trim()) continue;
      count += 1;
      latest = {
        content,
        summary: typeof input?.summary === 'string' ? (input!.summary as string) : undefined,
        sourceFiles: Array.isArray(input?.sourceFiles)
          ? (input!.sourceFiles as unknown[]).filter((x): x is string => typeof x === 'string')
          : undefined,
        version: count,
      };
    }
  }
  return latest;
}

function countUserTurns(messages: UIMessage[]): number {
  return messages.filter((m) => m.role === 'user').length;
}

const SUGGESTIONS = [
  'What business rules exist?',
  'Where do humans review?',
  'Explain workflow.json',
];

const Chat = forwardRef<ChatHandle, ChatProps>(function Chat(
  {
    workspacePath,
    sessionId,
    isWorkspaceValid,
    initialMessages,
    onDraft,
    onFilesTouched,
    onRunStateChange,
    onPersistMessages,
    onOpenReadme,
  },
  ref
) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [input, setInput] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);

  // Transport body must read workspaceRoot from a ref, not a stale closure.
  const workspaceRootRef = useRef(workspacePath);
  workspaceRootRef.current = workspacePath;

  // ── Stable refs for ALL callback props ──────────────────────────────────
  // Prevents parent re-renders (from setState calls in these callbacks) from
  // re-triggering our effects, which would call the callbacks again → loop.
  const onDraftRef = useRef(onDraft);
  onDraftRef.current = onDraft;
  const onFilesTouchedRef = useRef(onFilesTouched);
  onFilesTouchedRef.current = onFilesTouched;
  const onRunStateChangeRef = useRef(onRunStateChange);
  onRunStateChangeRef.current = onRunStateChange;
  const onPersistMessagesRef = useRef(onPersistMessages);
  onPersistMessagesRef.current = onPersistMessages;

  // Memoize the transport so useChat doesn't reinitialize every render.
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: '/api/chat',
        body: () => ({ workspaceRoot: workspaceRootRef.current, mode: 'chat' }),
      }),
    [] // workspaceRoot is read from ref inside body(), no deps needed
  );

  // Stable fallback so `useChat` doesn't see a new [] reference every render.
  const stableInitialMessages = useMemo(
    () => initialMessages ?? [],
    [initialMessages]
  );

  const { messages, sendMessage, status, stop } = useChat({
    transport,
    messages: stableInitialMessages,
    onError(err) {
      setErrorText(err instanceof Error ? err.message : String(err));
    },
  });

  const isLoading = status === 'streaming' || status === 'submitted';
  const [draftVersion, setDraftVersion] = useState(0);
  const hasDraftRef = useRef(false);
  const lastUserTextRef = useRef<string>('');

  const doSend = useCallback(
    (text: string) => {
      if (!text.trim() || isLoading || !isWorkspaceValid) return;
      setErrorText(null);
      lastUserTextRef.current = text;
      sendMessage({ role: 'user', parts: [{ type: 'text', text }] });
    },
    [isLoading, isWorkspaceValid, sendMessage]
  );

  useImperativeHandle(
    ref,
    (): ChatHandle => ({
      generate() {
        if (isLoading || !isWorkspaceValid) return;
        setErrorText(null);
        lastUserTextRef.current = GENERATE_SENTINEL;
        sendMessage({ role: 'user', parts: [{ type: 'text', text: GENERATE_SENTINEL }] });
      },
      stop() {
        stop();
      },
    }),
    [isLoading, isWorkspaceValid, sendMessage, stop]
  );

  // ── Broadcast run state (only when isLoading actually changes) ──────────
  const prevIsLoadingRef = useRef(isLoading);
  useEffect(() => {
    if (prevIsLoadingRef.current !== isLoading) {
      prevIsLoadingRef.current = isLoading;
      onRunStateChangeRef.current?.(isLoading);
    }
  }, [isLoading]);

  // ── Side-effect: derive + broadcast touched files, draft, and persist ───
  const lastDraftContentRef = useRef<string>('');
  const lastTouchedFilesKeyRef = useRef<string>('');
  const lastPersistedMessagesKeyRef = useRef<string>('');
  const pendingUpdateRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (pendingUpdateRef.current !== null) {
      clearTimeout(pendingUpdateRef.current);
    }

    pendingUpdateRef.current = setTimeout(() => {
      pendingUpdateRef.current = null;

      const touched = extractTouchedFiles(messages);
      const touchedKey = touched.join('\0');
      if (touchedKey !== lastTouchedFilesKeyRef.current) {
        lastTouchedFilesKeyRef.current = touchedKey;
        onFilesTouchedRef.current?.(touched);
      }

      const latest = extractLatestDraft(messages);
      if (latest) {
        hasDraftRef.current = true;
        setDraftVersion(latest.version);
        if (latest.content !== lastDraftContentRef.current) {
          lastDraftContentRef.current = latest.content;
          onDraftRef.current?.({
            content: latest.content,
            version: latest.version,
            summary: latest.summary,
            at: Date.now(),
            sourceFiles: latest.sourceFiles ?? touched,
          });
        }
      }

      if (messages.length > 0) {
        const recentMessages = messages.slice(-100) as UIMessage[];
        const persistKey = JSON.stringify(recentMessages);
        if (persistKey !== lastPersistedMessagesKeyRef.current) {
          lastPersistedMessagesKeyRef.current = persistKey;
          onPersistMessagesRef.current?.(recentMessages);
        }
      }
    }, 0);

    return () => {
      if (pendingUpdateRef.current !== null) {
        clearTimeout(pendingUpdateRef.current);
        pendingUpdateRef.current = null;
      }
    };
  }, [messages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSubmit = useCallback(
    (e?: React.FormEvent) => {
      e?.preventDefault();
      const text = input;
      if (!text.trim() || isLoading || !isWorkspaceValid) return;
      doSend(text);
      setInput('');
      if (textareaRef.current) textareaRef.current.style.height = 'auto';
    },
    [input, isLoading, isWorkspaceValid, doSend]
  );

  const handleTextareaChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = Math.min(e.target.scrollHeight, 160) + 'px';
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const handleRetry = useCallback(() => {
    if (isLoading || !lastUserTextRef.current) return;
    setErrorText(null);
    sendMessage({ role: 'user', parts: [{ type: 'text', text: lastUserTextRef.current }] });
  }, [isLoading, sendMessage]);

  const handleCopyError = useCallback(() => {
    if (errorText) {
      navigator.clipboard?.writeText(errorText).catch(() => {});
    }
  }, [errorText]);

  const userTurns = countUserTurns(messages);
  const showSuggestions = isWorkspaceValid && userTurns < 2;
  const hasDraft = draftVersion > 0;
  const sourceCount = lastDraftContentRef.current
    ? extractTouchedFiles(messages).length
    : undefined;

  let latestAssistantId: string | null = null;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === 'assistant') {
      latestAssistantId = messages[i].id;
      break;
    }
  }

  const isEmpty = messages.length === 0;

  return (
    <div className="rb-chat">
      <div className="rb-messages">
        {isEmpty && isWorkspaceValid && (
          <div className="rb-empty">
            <div className="rb-empty-tile">⌘</div>
            <div className="rb-empty-desc">
              Ask about this workflow, or hit Generate README to produce a full
              analysis.
            </div>
            <div className="rb-suggestions">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="rb-suggestion-chip"
                  onClick={() => doSend(s)}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((message) => (
          <MessageBubble
            key={message.id}
            message={message}
            isLatestAssistant={message.id === latestAssistantId}
            hasDraft={hasDraft}
            sourcesCount={sourceCount}
            onOpenReadme={onOpenReadme}
          />
        ))}

        {isLoading && messages.length === 0 && <div className="rb-spinner" />}
        <div ref={messagesEndRef} />
      </div>

      <div className="rb-composer">
        {errorText && (
          <div className="rb-error-callout" style={{ marginBottom: 12, flexDirection: 'column' }}>
            <div style={{ display: 'flex', gap: 10 }}>
              <span className="rb-callout-glyph">⚠</span>
              <div>
                <strong>Generation failed</strong> — {errorText}. Your draft (v
                {draftVersion || 1}) is unchanged.
              </div>
            </div>
            <div className="rb-callout-actions">
              <button type="button" className="rb-btn-solid-error" onClick={handleRetry}>
                Retry
              </button>
              <button type="button" className="rb-btn-outline-error" onClick={handleCopyError}>
                Copy error
              </button>
            </div>
          </div>
        )}

        <form className="rb-composer-box" onSubmit={handleSubmit}>
          <textarea
            ref={textareaRef}
            rows={1}
            placeholder={
              isWorkspaceValid
                ? 'Ask about this workflow, or ask me to change the README…'
                : 'Select a workspace to start'
            }
            value={input}
            onChange={handleTextareaChange}
            onKeyDown={handleKeyDown}
            disabled={isLoading || !isWorkspaceValid}
          />
          <button
            type="submit"
            className="rb-send-btn"
            disabled={isLoading || !input.trim() || !isWorkspaceValid}
            aria-label="Send"
          >
            ↑
          </button>
        </form>

        {showSuggestions && !isEmpty && (
          <div className="rb-suggestions">
            {SUGGESTIONS.map((s) => (
              <button
                key={s}
                type="button"
                className="rb-suggestion-chip"
                onClick={() => doSend(s)}
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
});

export default Chat;
