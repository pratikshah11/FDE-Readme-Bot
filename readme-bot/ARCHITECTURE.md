# README Bot — Architecture & Design Notes

POC scope: a local, single-user tool. Choices below optimize for demo clarity and iteration speed, not production hardening.

## Workflow (how a README gets made)

```mermaid
flowchart TD
    U(["User"]) -->|"Generate README / question"| UI["Chat UI (Next.js client)"]
    UI -->|"POST /api/chat (streaming)"| API["Chat route (AI SDK v7 streamText)"]
    API --> M{"GPT-4o agent loop (≤15 steps)"}
    M -->|tool call| T1["listFiles / readFile / searchFiles"]
    M -->|tool call| T2["inspectWorkflowDefinition / findWorkflowScreens / inspectBusinessRules"]
    M -->|tool call| T3["draftReadme (full markdown + markers)"]
    T1 --> FS[("Workspace files (path-guarded)")]
    T2 --> FS
    M -->|streamed UIMessage parts| UI
    UI -->|"tool parts → pills"| TREE["File tree ('read' pills)"]
    UI -->|"draftReadme part → draft"| PANE["README pane (chips, INFERRED pills, vN)"]
    PANE -->|"Save (markers stripped)"| OUT[("WORKFLOW_README.md")]
```

The same streamed message parts drive three surfaces at once: chat timeline (tool-group cards), file tree (live `read` pills), and the README pane (draft versions). There is one source of truth — the message list — and everything else is derived from it.

## Architecture

Three layers, all in one Next.js app:

**Client (React, App Router page)** — `page.tsx` owns app state (workspace, sessions, draft, touched files) and passes it down. `Chat.tsx` owns the AI SDK `useChat` hook and re-emits derived events upward through callbacks (`onDraft`, `onFilesTouched`, `onRunStateChange`). Components are file-disjoint: TopBar/menus, FileTree, Chat column, ReadmePane, FileViewerModal.

**API routes (Node)** — `/api/chat` (streaming agent loop), `/api/files` + `/api/file` (tree + viewer, path-guarded), `/api/validate-workspace` (valid / `missing-dir` / `no-workflow-file`), `/api/save-readme`, `/api/browse` (native folder picker).

**Agent layer** — `lib/tools.ts` (7 tools, factory closure over `workspaceRoot`), `lib/system-prompt.ts` (FDE persona + marker protocol + 14-section README contract).

## Key design patterns & tradeoffs

**1. README delivered via a tool, not chat text (`draftReadme`).**
The model must call `draftReadme({content, summary, sourceFiles})`; the client extracts the draft from the streamed tool-part *input* and routes it to the pane. Chat only ever shows a count summary.
*Tradeoff:* depends on the model following the protocol (prompt-enforced, not schema-enforced). In exchange: the draft never clutters chat, versioning is free (each call = vN), and the UI can render partial drafts as they stream.

**2. Inline provenance markers (`[src: file:line]`, `[inferred]`) inside the markdown.**
Markers survive as plain text through the model, streaming, and storage; the pane rewrites them into clickable source chips / INFERRED pills at render time (private `rb-src://` URL scheme + custom link renderer); `stripSourceMarkers()` removes them on save/copy.
*Tradeoff:* markers are convention, not structure — a malformed marker degrades to visible text (fails loud, not silent). The alternative (structured JSON sections) would fight markdown authoring and lose free-form quality.

**3. Derived state, single source of truth.**
File-tree pills, run state, draft versions, and source counts are all *computed from the message list* rather than tracked separately. Session restore is trivially correct: replay stored messages, all derived state re-emerges.
*Tradeoff:* re-derivation on every stream tick (fine at chat scale; would need memo/indexing at production scale).

**4. Tool-output summary line (`⟨summary⟩N files`).**
Every tool prepends a one-line machine-readable summary; the tool-group row shows it ("24 files", "182 lines") without parsing the payload.
*Tradeoff:* summary travels in-band with the output string (simple, works with any transport) instead of structured metadata.

**5. Path-traversal guard at every FS boundary.**
`assertWithinWorkspace()` is called by every tool and file API; the model cannot read outside the selected root (`../` probes return a security error that renders as a failed tool row).
*Tradeoff:* client supplies `root` (trust-the-local-user model — this is a local POC; a hosted version needs server-held workspace registration).

**6. Token-only theming (dark console / light studio).**
Two full token sets on `html[data-theme]`; components use CSS vars exclusively. System/Light/Dark persists in `localStorage`, with a pre-hydration script to avoid flash.
*Tradeoff:* one layout, two skins — cheaper than two designs, at the cost of light mode not using the studio layout from the design's 1b direction.

**7. localStorage persistence (workspaces, sessions, theme).**
Last 8 workspaces, per-workspace chat sessions (auto-titled, message-capped at 100), no backend DB.
*Tradeoff:* single-browser persistence only. Right-sized for a POC; swap for SQLite/postgres when multi-user matters.

## Known limitations

- Protocol adherence is prompt-enforced; a stubborn model could still print a README in chat.
- No tests on the FS tools (path guard is exercised manually via the failed-row scenario).
- Sessions store full message JSON in localStorage — large analyses can hit quota.
- `api/browse` uses a native macOS picker; Linux/Windows fall back to typing a path.
