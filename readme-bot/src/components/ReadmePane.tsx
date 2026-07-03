'use client';

import { useMemo, useState } from 'react';
import type { Components } from 'react-markdown';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import MermaidDiagram from './MermaidDiagram';
import { stripSourceMarkers } from '@/lib/markers';
import type { ReadmeDraft } from '@/lib/types';

// ─────────────────────────────────────────────────────────────────────────────
// ReadmePane — 460px right pane. Header README.md + DRAFT vN pill + Preview/
// Markdown toggle; body renders draft with source chips / INFERRED pills /
// open-question callouts; footer counts + Copy + Save to workspace.
//
// Marker preprocessing (Preview mode):
//   The model emits inline markers that are not valid markdown on their own.
//   Before handing content to react-markdown we rewrite them into ordinary
//   markdown link syntax with private URL schemes, so the standard `a` renderer
//   can intercept them:
//     [src: path/to/file.ts:42]  →  [path/to/file.ts:42](rb-src://path/to/file.ts#L42)
//     [src: path/to/file.ts]     →  [path/to/file.ts](rb-src://path/to/file.ts)
//     [inferred]                 →  [INFERRED](rb-inf://x)
//   The `a` renderer then turns rb-src:// links into <button.rb-source-chip>
//   (wired to onOpenSource) and rb-inf:// links into <span.rb-inferred-pill>.
//   Blockquotes beginning with "Open question" render as the amber callout.
//   ```mermaid code fences render via <MermaidDiagram/>.
// ─────────────────────────────────────────────────────────────────────────────

export interface ReadmePaneProps {
  /** The current draft to display. */
  draft: ReadmeDraft;
  /** Workspace root — needed for Save to workspace + source-chip file opens. */
  workspaceRoot: string;
  /** Open a source file (from a [src: file:line] chip) in the viewer modal. */
  onOpenSource: (relativePath: string, line?: number) => void;
}

// [src: path:line] or [src: path]
const SRC_MARKER = /\[src:\s*([^\]]+?)\s*\]/gi;
const INFERRED_MARKER = /\[inferred\]/gi;

/** Split a "path:line" reference into path + optional line number. */
function splitRef(ref: string): { path: string; line?: number } {
  const m = ref.match(/^(.*?):(\d+)\s*$/);
  if (m) return { path: m[1], line: Number(m[2]) };
  return { path: ref.trim() };
}

/** Rewrite inline markers into markdown links the `a` renderer can intercept. */
function preprocessMarkers(md: string): string {
  return md
    .replace(SRC_MARKER, (_all, ref: string) => {
      const { path, line } = splitRef(ref);
      const label = line != null ? `${path}:${line}` : path;
      const hash = line != null ? `#L${line}` : '';
      return `[${label}](rb-src://${path}${hash})`;
    })
    .replace(INFERRED_MARKER, '[INFERRED](rb-inf://x)');
}

/** Count occurrences of a global regex without mutating shared lastIndex. */
function countMatches(md: string, re: RegExp): number {
  const m = md.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g'));
  return m ? m.length : 0;
}

/** Extract the plain-text of a react-markdown node's children. */
function nodeText(children: React.ReactNode): string {
  if (typeof children === 'string') return children;
  if (Array.isArray(children)) return children.map(nodeText).join('');
  if (children && typeof children === 'object' && 'props' in children) {
    // @ts-expect-error — runtime-safe access to child props
    return nodeText(children.props?.children);
  }
  return '';
}

function formatTime(at: number): string {
  try {
    return new Date(at).toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export default function ReadmePane({ draft, workspaceRoot, onOpenSource }: ReadmePaneProps) {
  const [view, setView] = useState<'preview' | 'markdown'>('preview');
  const [saveState, setSaveState] = useState<SaveState>('idle');

  const content = draft.content ?? '';
  const processed = useMemo(() => preprocessMarkers(content), [content]);

  // ── footer / meta counts (from the raw markers, not the processed output) ──
  const sourceBacked = useMemo(() => countMatches(content, SRC_MARKER), [content]);
  const inferredCount = useMemo(() => countMatches(content, INFERRED_MARKER), [content]);
  const openQuestions = useMemo(
    () => countMatches(content, /^\s*>\s*\*{0,2}Open question/gim),
    [content]
  );
  const sectionCount = useMemo(() => countMatches(content, /^##\s+/gm), [content]);
  const sourceFileCount = useMemo(() => {
    if (draft.sourceFiles?.length) return draft.sourceFiles.length;
    const paths = new Set<string>();
    for (const m of content.matchAll(SRC_MARKER)) {
      paths.add(splitRef(m[1]).path);
    }
    return paths.size;
  }, [content, draft.sourceFiles]);

  const generatedTime = useMemo(() => formatTime(draft.at), [draft.at]);

  const components: Components = useMemo(
    () => ({
      a({ href, children }) {
        if (href?.startsWith('rb-src://')) {
          const url = href.slice('rb-src://'.length);
          const [path, hash] = url.split('#');
          const line = hash?.startsWith('L') ? Number(hash.slice(1)) : undefined;
          const label = nodeText(children) || path;
          return (
            <button
              type="button"
              className="rb-source-chip"
              onClick={() => onOpenSource(path, Number.isFinite(line) ? line : undefined)}
              title={line != null ? `${path}:${line}` : path}
            >
              {label}
            </button>
          );
        }
        if (href?.startsWith('rb-inf://')) {
          return <span className="rb-inferred-pill">INFERRED</span>;
        }
        return (
          <a href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        );
      },
      blockquote({ children }) {
        const text = nodeText(children);
        if (/^\s*Open question/i.test(text.replace(/\*/g, ''))) {
          return <div className="rb-openq">{children}</div>;
        }
        return <blockquote>{children}</blockquote>;
      },
      code({ className, children, ...props }) {
        const lang = /language-(\w+)/.exec(className || '')?.[1];
        const isInline = !className && !String(children).includes('\n');
        if (lang === 'mermaid') {
          return <MermaidDiagram chart={String(children).replace(/\n$/, '')} />;
        }
        if (isInline) {
          return <code {...props}>{children}</code>;
        }
        return (
          <code className={className} {...props}>
            {children}
          </code>
        );
      },
    }),
    [onOpenSource]
  );

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(stripSourceMarkers(content));
    } catch {
      /* clipboard unavailable — ignore */
    }
  }

  async function handleSave() {
    setSaveState('saving');
    try {
      const res = await fetch('/api/save-readme', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: stripSourceMarkers(content),
          workspacePath: workspaceRoot,
        }),
      });
      if (!res.ok) throw new Error('save failed');
      setSaveState('saved');
      setTimeout(() => setSaveState('idle'), 2500);
    } catch {
      setSaveState('error');
      setTimeout(() => setSaveState('idle'), 3000);
    }
  }

  const saveLabel =
    saveState === 'saving'
      ? 'Saving…'
      : saveState === 'saved'
      ? 'Saved ✓'
      : saveState === 'error'
      ? 'Save failed — retry'
      : 'Save to workspace';

  return (
    <section className="rb-readme">
      <div className="rb-readme-header">
        <span className="rb-readme-filename">README.md</span>
        <span className="rb-draft-pill">DRAFT v{draft.version}</span>
        <div className="rb-readme-toggle">
          <div className="rb-segmented rb-seg-sm">
            <button
              type="button"
              className={'rb-seg-option' + (view === 'preview' ? ' rb-active' : '')}
              onClick={() => setView('preview')}
            >
              Preview
            </button>
            <button
              type="button"
              className={'rb-seg-option' + (view === 'markdown' ? ' rb-active' : '')}
              onClick={() => setView('markdown')}
            >
              Markdown
            </button>
          </div>
        </div>
      </div>

      {view === 'markdown' ? (
        <pre className="rb-readme-raw">{content}</pre>
      ) : (
        <div className="rb-readme-body">
          <div className="rb-readme-doc-meta">
            Generated {generatedTime} · {sourceFileCount} source files · {sectionCount} sections
          </div>
          <div className="rb-markdown">
            {/* urlTransform: react-markdown's default strips non-http(s) protocols,
                which would erase our private rb-src:// / rb-inf:// scheme hrefs
                before the `a` renderer sees them. Pass rb-* through unchanged. */}
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={components}
              urlTransform={(url) => (url.startsWith('rb-') ? url : defaultUrlTransform(url))}
            >
              {processed}
            </ReactMarkdown>
          </div>
        </div>
      )}

      <div className="rb-readme-footer">
        <span className="rb-readme-counts">
          {sourceBacked} source-backed · {inferredCount} inferred · {openQuestions} open question
          {openQuestions === 1 ? '' : 's'}
        </span>
        <div className="rb-readme-footer-actions">
          <button type="button" className="rb-btn-outline" onClick={handleCopy}>
            Copy
          </button>
          <button
            type="button"
            className="rb-btn-accent"
            onClick={handleSave}
            disabled={saveState === 'saving'}
          >
            {saveLabel}
          </button>
        </div>
      </div>
    </section>
  );
}
