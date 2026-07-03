import * as fs from 'fs/promises';
import * as path from 'path';

// ─────────────────────────────────────────────────────────────────────────────
// SHARED FS UTILITIES
// Copied out of lib/tools.ts so both tools.ts and the /api/files, /api/file
// routes can share one guard + lister. (tools.ts is owned by another worker and
// is NOT edited here — this is a copy, not a move, for Wave 1.)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Path-traversal guard. Resolves `filePath` against `workspaceRoot` and verifies
 * it stays within the root. Returns null if safe, or an error string if it escapes.
 */
export function assertWithinWorkspace(
  filePath: string,
  workspaceRoot: string
): string | null {
  const resolved = path.resolve(workspaceRoot, filePath);
  const normalizedRoot = path.resolve(workspaceRoot);
  if (!resolved.startsWith(normalizedRoot + path.sep) && resolved !== normalizedRoot) {
    return `Security error: path "${filePath}" resolves outside the workspace root. Access denied.`;
  }
  return null;
}

export interface ListedFile {
  path: string;
  size: number;
  extension: string;
}

/**
 * Recursively list files under `dir`, returning paths relative to `workspaceRoot`.
 * Skips hidden dirs, node_modules, __pycache__, .git.
 */
export async function listFilesRecursive(
  dir: string,
  workspaceRoot: string,
  maxDepth = 8,
  currentDepth = 0
): Promise<ListedFile[]> {
  if (currentDepth > maxDepth) return [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const results: ListedFile[] = [];

  for (const entry of entries) {
    if (
      entry.name.startsWith('.') ||
      entry.name === 'node_modules' ||
      entry.name === '__pycache__' ||
      entry.name === '.git'
    ) {
      continue;
    }

    const fullPath = path.join(dir, entry.name);
    const relativePath = path.relative(workspaceRoot, fullPath);

    if (entry.isDirectory()) {
      const children = await listFilesRecursive(fullPath, workspaceRoot, maxDepth, currentDepth + 1);
      results.push(...children);
    } else {
      try {
        const stat = await fs.stat(fullPath);
        results.push({
          path: relativePath,
          size: stat.size,
          extension: path.extname(entry.name).toLowerCase(),
        });
      } catch {
        // skip unreadable files
      }
    }
  }
  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// SOURCE MARKER STRIPPING
// The model annotates the README with `[src: path/to/file.ts:42]` and `[inferred]`
// markers. The ReadmePane renders them as chips/pills; on save (both the model's
// saveReadme tool and the /api/save-readme button) the markers are stripped so the
// written file is clean. Single implementation lives here.
// ─────────────────────────────────────────────────────────────────────────────

// stripSourceMarkers moved to '@/lib/markers' (client-safe module — this file
// pulls in fs/promises and cannot be imported from client components).
export { stripSourceMarkers } from './markers';
