'use client';

import { useEffect, useMemo, useState } from 'react';

// ─────────────────────────────────────────────────────────────────────────────
// FileTree — 256px left pane. Header WORKSPACE + "N read" counter; rows in mono;
// collapsible folders (▾/▸); live "read" pills from touchedFiles; root README.md
// gets amber "target" pill; click file → onOpenFile(relPath).
// Tree data from GET /api/files?root=.
// ─────────────────────────────────────────────────────────────────────────────

export interface FileTreeProps {
  /** Workspace root path — tree is fetched from GET /api/files?root=. */
  workspaceRoot: string;
  /** Relative paths the model has touched this run — drive live "read" pills. */
  touchedFiles: string[];
  /** Open the read-only file viewer modal for a relative path. */
  onOpenFile: (relativePath: string) => void;
}

interface ApiFile {
  path: string;
  size: number;
  extension: string;
}

interface FileNode {
  type: 'file';
  name: string;
  /** Relative path from workspace root. */
  path: string;
}
interface DirNode {
  type: 'dir';
  name: string;
  path: string;
  children: TreeNode[];
}
type TreeNode = FileNode | DirNode;

/** Build a nested tree from a flat list of relative paths (posix-separated). */
function buildTree(files: ApiFile[]): DirNode {
  const root: DirNode = { type: 'dir', name: '', path: '', children: [] };
  for (const f of files) {
    const parts = f.path.split('/').filter(Boolean);
    let cursor = root;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const isLeaf = i === parts.length - 1;
      const curPath = parts.slice(0, i + 1).join('/');
      if (isLeaf) {
        cursor.children.push({ type: 'file', name: part, path: curPath });
      } else {
        let dir = cursor.children.find(
          (c): c is DirNode => c.type === 'dir' && c.name === part
        );
        if (!dir) {
          dir = { type: 'dir', name: part, path: curPath, children: [] };
          cursor.children.push(dir);
        }
        cursor = dir;
      }
    }
  }
  sortDir(root);
  return root;
}

/** Recursively sort: dirs first, then files, each alphabetical. */
function sortDir(dir: DirNode) {
  dir.children.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  for (const c of dir.children) if (c.type === 'dir') sortDir(c);
}

/** Is this relative path the root README.md (any casing)? */
function isRootReadme(relPath: string): boolean {
  return /^readme\.md$/i.test(relPath);
}

export default function FileTree({ workspaceRoot, touchedFiles, onOpenFile }: FileTreeProps) {
  const [files, setFiles] = useState<ApiFile[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const touchedSet = useMemo(() => new Set(touchedFiles), [touchedFiles]);
  const readCount = touchedFiles.length;

  // ── fetch tree on mount / workspace change ────────────────────────────────
  useEffect(() => {
    if (!workspaceRoot) {
      setFiles(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setFiles(null);
    fetch(`/api/files?root=${encodeURIComponent(workspaceRoot)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(typeof data.error === 'string' ? data.error : 'Could not load files');
          setFiles(null);
        } else {
          setFiles(Array.isArray(data.files) ? (data.files as ApiFile[]) : []);
        }
      })
      .catch(() => {
        if (!cancelled) setError('Could not load files');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceRoot]);

  const tree = useMemo(() => (files ? buildTree(files) : null), [files]);

  // ── default expansion: top-level dirs + any dir containing a touched file ──
  useEffect(() => {
    if (!tree) return;
    const next = new Set<string>();
    // top-level dirs expanded
    for (const c of tree.children) {
      if (c.type === 'dir') next.add(c.path);
    }
    // dirs containing a touched file (all ancestor dirs of each touched path)
    for (const t of touchedFiles) {
      const parts = t.split('/').filter(Boolean);
      for (let i = 1; i < parts.length; i++) {
        next.add(parts.slice(0, i).join('/'));
      }
    }
    setExpanded(next);
    // Reset only when the tree data itself changes; touched-file expansion is
    // additive so we recompute here too (safe — user can still collapse).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree]);

  // Additively expand ancestors of newly-touched files without collapsing
  // whatever the user has open.
  useEffect(() => {
    if (touchedFiles.length === 0) return;
    setExpanded((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const t of touchedFiles) {
        const parts = t.split('/').filter(Boolean);
        for (let i = 1; i < parts.length; i++) {
          const p = parts.slice(0, i).join('/');
          if (!next.has(p)) {
            next.add(p);
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, [touchedFiles]);

  const toggle = (dirPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  return (
    <aside className="rb-tree">
      <div className="rb-tree-header">
        <span className="rb-tree-title">WORKSPACE</span>
        <span className="rb-tree-count">{readCount} read</span>
      </div>
      <div className="rb-tree-scroll">
        {loading && (
          <div style={{ padding: '8px 8px', fontSize: 11, color: 'var(--text-faint)' }}>
            Loading files…
          </div>
        )}
        {error && !loading && (
          <div style={{ padding: '8px 8px', fontSize: 11, color: 'var(--text-faint)' }}>
            {error}
          </div>
        )}
        {!loading && !error && tree && tree.children.length === 0 && (
          <div style={{ padding: '8px 8px', fontSize: 11, color: 'var(--text-faint)' }}>
            No files
          </div>
        )}
        {!loading && !error && tree && tree.children.length > 0 && (
          <div className="rb-tree-rows">
            {tree.children.map((node) => (
              <TreeRow
                key={node.path}
                node={node}
                depth={0}
                expanded={expanded}
                onToggle={toggle}
                touchedSet={touchedSet}
                onOpenFile={onOpenFile}
              />
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

function TreeRow({
  node,
  depth,
  expanded,
  onToggle,
  touchedSet,
  onOpenFile,
}: {
  node: TreeNode;
  depth: number;
  expanded: Set<string>;
  onToggle: (path: string) => void;
  touchedSet: Set<string>;
  onOpenFile: (relPath: string) => void;
}) {
  const indent = { paddingLeft: 8 + depth * 16 };

  if (node.type === 'dir') {
    const isOpen = expanded.has(node.path);
    return (
      <>
        <div
          className="rb-tree-row rb-dir"
          style={indent}
          onClick={() => onToggle(node.path)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onToggle(node.path);
            }
          }}
        >
          <span className="rb-tree-caret">{isOpen ? '▾' : '▸'}</span>
          <span className="rb-tree-name">{node.name}</span>
        </div>
        {isOpen &&
          node.children.map((child) => (
            <TreeRow
              key={child.path}
              node={child}
              depth={depth + 1}
              expanded={expanded}
              onToggle={onToggle}
              touchedSet={touchedSet}
              onOpenFile={onOpenFile}
            />
          ))}
      </>
    );
  }

  // file node
  const touched = touchedSet.has(node.path);
  const target = isRootReadme(node.path);
  const nameClass = [
    'rb-tree-name',
    target ? 'rb-target' : '',
    touched ? 'rb-touched' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className="rb-tree-row"
      style={indent}
      onClick={() => onOpenFile(node.path)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenFile(node.path);
        }
      }}
    >
      {/* caret spacer to align file names with dir names */}
      <span className="rb-tree-caret" aria-hidden />
      <span className={nameClass}>{node.name}</span>
      {touched && <span className="rb-pill rb-pill-read">read</span>}
      {target && !touched && <span className="rb-pill rb-pill-target">target</span>}
    </div>
  );
}
