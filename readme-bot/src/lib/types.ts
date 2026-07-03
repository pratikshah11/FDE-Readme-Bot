// ─────────────────────────────────────────────────────────────────────────────
// SHARED CONTRACT TYPES (Wave 1 — frozen)
// These are the integration contract between page.tsx and the wave-2 components.
// Do not change without coordinating; wave-2 workers import from here.
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A single README draft produced by the model via the `draftReadme` tool.
 * The client extracts this from the streamed `tool-draftReadme` part input and
 * routes it to the ReadmePane — the draft never renders in the chat stream.
 */
export interface ReadmeDraft {
  /** Full markdown content, including [src: …] and [inferred] markers verbatim. */
  content: string;
  /** 1 on first draftReadme call, +1 per subsequent call. */
  version: number;
  /** Short one-line summary the model provides ("Drafted a README with 12 sections…"). */
  summary?: string;
  /** Epoch millis when the draft was received. */
  at: number;
  /** Relative paths of the source files the draft is backed by (best-effort). */
  sourceFiles?: string[];
}

/** Why a workspace is (in)valid — drives the amber "Continue anyway" state. */
export type WorkspaceStatus = 'valid' | 'invalid' | 'unknown';

/** Reason a workspace failed validation. */
export type WorkspaceInvalidReason =
  | 'missing-dir'      // path does not exist / is not a directory
  | 'no-workflow-file' // dir exists but has no workflow.json / workflow file
  | 'error'            // unexpected error while validating
  | null;

/**
 * Result of validating a workspace path (from /api/validate-workspace).
 * `valid` mirrors the existing route's boolean; the rest is additive.
 */
export interface WorkspaceInfo {
  path: string;
  /** Display name — last path segment (e.g. "GrubToGo"). */
  name: string;
  status: WorkspaceStatus;
  /** Populated when status === 'invalid'. */
  reason?: WorkspaceInvalidReason;
  /** File count for the workspace chip (best-effort, may be undefined until loaded). */
  fileCount?: number;
}

/**
 * A recent-workspace entry persisted in localStorage['rb-workspaces'] (last 8).
 */
export interface RecentWorkspace {
  path: string;
  name: string;
  lastStatus: WorkspaceStatus;
  /** e.g. "README draft v2", "README saved", "workflow.json missing". */
  readmeState?: string;
  /** Number of chat sessions for this workspace. */
  chatCount?: number;
  /** Epoch millis of last use — used for LRU ordering. */
  lastUsedAt?: number;
}

/**
 * Metadata for one chat session, persisted per-workspace in
 * localStorage['rb-sessions:<path>']. The full message array is stored
 * alongside on the persisted record (see StoredSession) but the UI contract
 * for menus only needs this lightweight shape.
 */
export interface SessionMeta {
  id: string;
  title: string;
  createdAt: number;
  messageCount: number;
  /** README version this session produced, if any. */
  readmeVersion?: number;
}

/**
 * Full persisted session record (SessionMeta + messages + updatedAt).
 * `messages` is typed loosely as unknown[] to avoid coupling this contract to a
 * specific AI SDK UIMessage version; Chat.tsx casts on hydrate.
 */
export interface StoredSession extends SessionMeta {
  updatedAt: number;
  /** Latest README draft from this session, stored outside compacted messages. */
  draft?: ReadmeDraft;
  messages: unknown[];
}

/**
 * Imperative handle exposed by Chat via forwardRef/useImperativeHandle so the
 * header's Generate/Stop button can drive the chat.
 */
export interface ChatHandle {
  /** Send the "Generate Workflow README" sentinel user message. */
  generate(): void;
  /** Stop the current streaming run (proxies useChat's stop()). */
  stop(): void;
}

/** Run state broadcast from Chat to page.tsx via onRunStateChange. */
export type RunState = boolean;

/** Appearance mode persisted in localStorage['rb-theme']. */
export type ThemeMode = 'system' | 'light' | 'dark';
/** The resolved theme actually applied to <html data-theme>. */
export type ResolvedTheme = 'light' | 'dark';
