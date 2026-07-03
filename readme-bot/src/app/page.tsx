'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { UIMessage } from 'ai';
import TopBar from '@/components/TopBar';
import WorkspaceMenu from '@/components/WorkspaceMenu';
import OverflowMenu from '@/components/OverflowMenu';
import FileTree from '@/components/FileTree';
import FileViewerModal from '@/components/FileViewerModal';
import HistoryMenu from '@/components/HistoryMenu';
import ReadmePane from '@/components/ReadmePane';
import Chat from '@/components/Chat';
import type {
  ChatHandle,
  ReadmeDraft,
  RecentWorkspace,
  SessionMeta,
  StoredSession,
  WorkspaceInfo,
  WorkspaceStatus,
} from '@/lib/types';

// ─────────────────────────────────────────────────────────────────────────────
// localStorage schema (Wave 1)
//   rb-theme                 → 'system' | 'light' | 'dark'                (theme.tsx)
//   rb-workspaces            → RecentWorkspace[]  (last 8, most-recent first)
//   rb-sessions:<path>       → StoredSession[]    (per workspace)
// ─────────────────────────────────────────────────────────────────────────────
const RECENTS_KEY = 'rb-workspaces';
const SESSIONS_KEY = (path: string) => `rb-sessions:${path}`;
const MAX_RECENTS = 8;
const MAX_MESSAGES = 100;

function readJSON<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeJSON(key: string, value: unknown) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    console.warn(`Could not persist ${key}:`, err);
  }
}
function baseName(p: string): string {
  const parts = p.replace(/\/+$/, '').split('/');
  return parts[parts.length - 1] || p;
}

const MAX_PERSISTED_TEXT_CHARS = 20_000;
const MAX_PERSISTED_TOOL_OUTPUT_CHARS = 600;

function truncateString(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max)}\n...[truncated for history]`;
}

function compactToolOutput(output: unknown): unknown {
  if (typeof output !== 'string') return output;
  const firstLine = output.split('\n', 1)[0];
  const summary = firstLine.startsWith('⟨summary⟩') ? firstLine : '';
  return truncateString(summary || output, MAX_PERSISTED_TOOL_OUTPUT_CHARS);
}

function compactMessagesForStorage(messages: UIMessage[]): UIMessage[] {
  return messages.map((message) => ({
    ...message,
    parts: (message.parts ?? []).map((part: any) => {
      if (part.type === 'text') {
        return {
          type: 'text',
          text: typeof part.text === 'string'
            ? truncateString(part.text, MAX_PERSISTED_TEXT_CHARS)
            : part.text,
        };
      }

      const isToolPart =
        typeof part.type === 'string' &&
        (part.type === 'dynamic-tool' || part.type.startsWith('tool-'));

      if (isToolPart) {
        const input =
          part.type === 'tool-draftReadme'
            ? {
                summary: part.input?.summary,
                sourceFiles: part.input?.sourceFiles,
              }
            : part.input;

        return {
          type: part.type,
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          state: part.state,
          input,
          output: compactToolOutput(part.output),
          errorText: part.errorText,
        };
      }

      return part;
    }),
  })) as UIMessage[];
}

type MenuKind = 'workspace' | 'overflow' | 'history' | null;

export default function HomePage() {
  // ── workspace state ───────────────────────────────────────────────────────
  const [workspacePath, setWorkspacePath] = useState('');
  const [status, setStatus] = useState<WorkspaceStatus>('unknown');
  const [invalidReason, setInvalidReason] = useState<string | null>(null);
  /** Set true when the user clicks "Continue anyway" on an invalid workspace. */
  const [forcedValid, setForcedValid] = useState(false);
  const [recents, setRecents] = useState<RecentWorkspace[]>([]);

  // ── session state ─────────────────────────────────────────────────────────
  const [sessionId, setSessionId] = useState<string>(() => `s-${Date.now()}`);
  const [sessions, setSessions] = useState<StoredSession[]>([]);
  const [initialMessages, setInitialMessages] = useState<UIMessage[]>([]);

  // ── derived-from-chat state ───────────────────────────────────────────────
  const [draft, setDraft] = useState<ReadmeDraft | null>(null);
  const [touchedFiles, setTouchedFiles] = useState<string[]>([]);
  const [running, setRunning] = useState(false);

  // ── ui state ──────────────────────────────────────────────────────────────
  const [menu, setMenu] = useState<MenuKind>(null);
  const [treeCollapsed, setTreeCollapsed] = useState(false);
  const [readmeVisible, setReadmeVisible] = useState(true);
  const [viewerFile, setViewerFile] = useState<{ path: string; line?: number } | null>(null);

  const chatRef = useRef<ChatHandle>(null);
  const draftRef = useRef<ReadmeDraft | null>(null);

  const isValid = status === 'valid' || forcedValid;

  // ── hydrate recents on mount ──────────────────────────────────────────────
  useEffect(() => {
    setRecents(readJSON<RecentWorkspace[]>(RECENTS_KEY, []));
  }, []);

  // ── validate workspace on change ──────────────────────────────────────────
  useEffect(() => {
    if (!workspacePath.trim()) {
      setStatus('unknown');
      setInvalidReason(null);
      return;
    }
    setStatus('unknown');
    setForcedValid(false);
    setInvalidReason(null);
    let cancelled = false;
    const timeout = setTimeout(async () => {
      try {
        const res = await fetch('/api/validate-workspace', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ path: workspacePath }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (data.valid) {
          setStatus('valid');
          setInvalidReason(null);
        } else {
          setStatus('invalid');
          setInvalidReason(typeof data.reason === 'string' ? data.reason : data.error ?? null);
        }
      } catch {
        if (!cancelled) {
          setStatus('invalid');
          setInvalidReason('error');
        }
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [workspacePath]);

  // ── load sessions when workspace changes ──────────────────────────────────
  useEffect(() => {
    if (!workspacePath) {
      setSessions([]);
      setInitialMessages([]);
      return;
    }
    const loaded = readJSON<StoredSession[]>(SESSIONS_KEY(workspacePath), []);
    setSessions(loaded);
    // start a fresh session for the newly-opened workspace
    const fresh = `s-${Date.now()}`;
    setSessionId(fresh);
    setInitialMessages([]);
    setDraft(null);
    draftRef.current = null;
    setTouchedFiles([]);
  }, [workspacePath]);

  // ── persist recents whenever a workspace becomes valid/invalid ────────────
  const upsertRecent = useCallback(
    (path: string, lastStatus: WorkspaceStatus) => {
      setRecents((prev) => {
        const name = baseName(path);
        const existing = prev.find((r) => r.path === path);
        const entry: RecentWorkspace = {
          path,
          name,
          lastStatus,
          readmeState: existing?.readmeState,
          chatCount: existing?.chatCount,
          lastUsedAt: Date.now(),
        };
        const next = [entry, ...prev.filter((r) => r.path !== path)].slice(0, MAX_RECENTS);
        writeJSON(RECENTS_KEY, next);
        return next;
      });
    },
    []
  );

  useEffect(() => {
    if (workspacePath && (status === 'valid' || status === 'invalid')) {
      upsertRecent(workspacePath, status);
    }
  }, [workspacePath, status, upsertRecent]);

  // ── native folder picker (existing /api/browse) ───────────────────────────
  const selectWorkspace = useCallback(async () => {
    setMenu(null);
    try {
      const res = await fetch('/api/browse');
      const data = await res.json();
      if (data.canceled) return;
      if (typeof data.path === 'string' && data.path) {
        setWorkspacePath(data.path.replace(/\/+$/, ''));
      }
    } catch {
      /* ignore */
    }
  }, []);

  // ── session helpers ───────────────────────────────────────────────────────
  const persistSessions = useCallback(
    (next: StoredSession[]) => {
      setSessions(next);
      if (workspacePath) writeJSON(SESSIONS_KEY(workspacePath), next);
    },
    [workspacePath]
  );

  const handlePersistMessages = useCallback(
    (messages: UIMessage[]) => {
      if (!workspacePath) return;
      setSessions((prev) => {
        const firstUser = messages.find((m) => m.role === 'user');
        const title =
          firstUser?.parts
            ?.filter((p): p is { type: 'text'; text: string } => p.type === 'text')
            .map((p) => p.text)
            .join(' ')
            .slice(0, 60) || 'New chat';
        const existing = prev.find((s) => s.id === sessionId);
        const currentDraft = draftRef.current ?? existing?.draft;
        const compactMessages = compactMessagesForStorage(messages.slice(-MAX_MESSAGES));
        const record: StoredSession = {
          id: sessionId,
          title: existing?.title && existing.title !== 'New chat' ? existing.title : title,
          createdAt: existing?.createdAt ?? Date.now(),
          updatedAt: Date.now(),
          messageCount: messages.length,
          readmeVersion: currentDraft?.version ?? existing?.readmeVersion,
          draft: currentDraft,
          messages: compactMessages,
        };
        const next = [record, ...prev.filter((s) => s.id !== sessionId)];
        writeJSON(SESSIONS_KEY(workspacePath), next);
        return next;
      });
    },
    [workspacePath, sessionId]
  );

  const handleDraft = useCallback(
    (nextDraft: ReadmeDraft) => {
      draftRef.current = nextDraft;
      setDraft(nextDraft);
      // Note: we do NOT call setSessions here. The draft is persisted via
      // draftRef.current which handlePersistMessages reads when building the
      // session record. This avoids a duplicate setSessions call that was
      // causing cascading re-renders.
    },
    []
  );

  const newChat = useCallback(() => {
    setMenu(null);
    setSessionId(`s-${Date.now()}`);
    setInitialMessages([]);
    setDraft(null);
    draftRef.current = null;
    setTouchedFiles([]);
  }, []);

  const selectSession = useCallback(
    (id: string) => {
      setMenu(null);
      const s = sessions.find((x) => x.id === id);
      if (!s) return;
      setSessionId(id);
      setInitialMessages((s.messages as UIMessage[]) ?? []);
      setDraft(s.draft ?? null);
      draftRef.current = s.draft ?? null;
      setTouchedFiles(s.draft?.sourceFiles ?? []);
    },
    [sessions]
  );

  // Confirmation is handled inline by OverflowMenu/HistoryMenu — no native confirm here.
  const clearAllSessions = useCallback(() => {
    persistSessions([]);
    newChat();
  }, [persistSessions, newChat]);

  const sessionMetas: SessionMeta[] = useMemo(
    () =>
      sessions.map((s) => ({
        id: s.id,
        title: s.title,
        createdAt: s.createdAt,
        messageCount: s.messageCount,
        readmeVersion: s.readmeVersion,
      })),
    [sessions]
  );

  // ── workspace info for the chip ───────────────────────────────────────────
  const workspaceInfo: WorkspaceInfo | undefined = useMemo(() => {
    if (!workspacePath) return undefined;
    return {
      path: workspacePath,
      name: baseName(workspacePath),
      status: forcedValid ? 'valid' : status,
      reason: null,
    };
  }, [workspacePath, status, forcedValid]);

  const openViewer = useCallback((path: string, line?: number) => {
    setViewerFile({ path, line });
  }, []);

  // ── layout modifiers ──────────────────────────────────────────────────────
  const showReadme = draft != null && readmeVisible;
  const firstRun = !workspacePath;
  const invalidBlocking = status === 'invalid' && !forcedValid;

  const bodyClass = [
    'rb-body',
    treeCollapsed ? 'rb-tree-collapsed' : '',
    !showReadme ? 'rb-no-readme' : '',
    firstRun || invalidBlocking ? 'rb-solo' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="rb-app">
      <div className="rb-menu-anchor">
        <TopBar
          workspace={workspaceInfo}
          canGenerate={isValid && !running}
          running={running}
          onSelectWorkspace={selectWorkspace}
          onOpenWorkspaceMenu={() => setMenu((m) => (m === 'workspace' ? null : 'workspace'))}
          onGenerate={() => chatRef.current?.generate()}
          onStop={() => chatRef.current?.stop()}
          onOpenOverflow={() => setMenu((m) => (m === 'overflow' ? null : 'overflow'))}
        />
        {menu === 'workspace' && (
          <div style={{ position: 'absolute', top: 46, left: 240 }}>
            <WorkspaceMenu
              recents={recents}
              currentPath={workspacePath}
              onSelect={(p) => {
                setMenu(null);
                setWorkspacePath(p);
              }}
              onAddWorkspace={selectWorkspace}
              onClose={() => setMenu(null)}
            />
          </div>
        )}
        {menu === 'overflow' && (
          <div style={{ position: 'absolute', top: 46, right: 16 }}>
            <OverflowMenu
              onClearHistory={clearAllSessions}
              onClose={() => setMenu(null)}
            />
          </div>
        )}
      </div>

      {/* BODY */}
      {firstRun ? (
        <div className={bodyClass}>
          <EmptyState onSelect={selectWorkspace} />
        </div>
      ) : invalidBlocking ? (
        <div className={bodyClass}>
          <div className="rb-invalid-center">
            <div className="rb-invalid-callout">
              <span className="rb-callout-glyph">⚠</span>
              <div>
                {invalidReason === 'missing-dir' ? (
                  <>
                    <strong>Folder not found.</strong> <code>{workspacePath}</code> does not exist
                    or is not a directory.
                    <br />
                    <span className="rb-invalid-sub">Choose another folder to continue.</span>
                  </>
                ) : (
                  <>
                    <strong>Not a workflow workspace.</strong> No workflow definition file found in{' '}
                    <code>{workspacePath}</code>.
                    <br />
                    <span className="rb-invalid-sub">
                      Choose a folder that contains a workflow, or continue anyway to browse files.
                    </span>
                  </>
                )}
                <div className="rb-callout-actions">
                  <button type="button" className="rb-btn-solid-warn" onClick={selectWorkspace}>
                    Choose another folder
                  </button>
                  <button
                    type="button"
                    className="rb-btn-outline-warn"
                    onClick={() => setForcedValid(true)}
                  >
                    Continue anyway
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className={bodyClass}>
          {!treeCollapsed && (
            <FileTree
              workspaceRoot={workspacePath}
              touchedFiles={touchedFiles}
              onOpenFile={(p) => openViewer(p)}
            />
          )}

          <div className="rb-chat-anchor" style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <div className="rb-chat-header">
              <span className="rb-chat-header-label">CHAT</span>
              <button
                type="button"
                className="rb-history-chip"
                onClick={() => setMenu((m) => (m === 'history' ? null : 'history'))}
              >
                🕘 History <span className="rb-history-count">{sessions.length}</span>
              </button>
            </div>
            <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex' }}>
              {menu === 'history' && (
                <div style={{ position: 'absolute', top: 4, right: 16, zIndex: 60 }}>
                  <HistoryMenu
                    workspaceName={baseName(workspacePath)}
                    sessions={sessionMetas}
                    currentSessionId={sessionId}
                    onSelectSession={selectSession}
                    onNewChat={newChat}
                    onClearAll={clearAllSessions}
                    onClose={() => setMenu(null)}
                  />
                </div>
              )}
              <Chat
                key={workspacePath + ':' + sessionId}
                ref={chatRef}
                workspacePath={workspacePath}
                sessionId={sessionId}
                isWorkspaceValid={isValid}
                initialMessages={initialMessages}
                onDraft={handleDraft}
                onFilesTouched={setTouchedFiles}
                onRunStateChange={setRunning}
                onPersistMessages={handlePersistMessages}
                onOpenReadme={() => setReadmeVisible(true)}
              />
            </div>
          </div>

          {showReadme && draft && (
            <ReadmePane
              draft={draft}
              workspaceRoot={workspacePath}
              onOpenSource={openViewer}
            />
          )}
        </div>
      )}

      {viewerFile && (
        <FileViewerModal
          workspaceRoot={workspacePath}
          filePath={viewerFile.path}
          line={viewerFile.line}
          onClose={() => setViewerFile(null)}
        />
      )}
    </div>
  );
}

function EmptyState({ onSelect }: { onSelect: () => void }) {
  return (
    <div className="rb-empty">
      <div className="rb-empty-tile">⌘</div>
      <div className="rb-empty-title">Point me at a workflow workspace</div>
      <div className="rb-empty-desc">
        I&apos;ll read the workflow files, screens, and docs, then draft a README that preserves the
        business process — not just the code.
      </div>
      <button type="button" className="rb-empty-cta" onClick={onSelect}>
        Select workspace folder
      </button>
      <div className="rb-empty-note">
        Chat and Generate are disabled until a workspace is selected
      </div>
    </div>
  );
}
