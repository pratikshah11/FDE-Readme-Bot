import { NextResponse } from 'next/server';
import * as fs from 'fs/promises';
import * as path from 'path';
import { assertWithinWorkspace } from '@/lib/fs-utils';

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/file?root=<absolutePath>&path=<relativePath>
// Reads a single file for the read-only FileViewerModal.
// Path-guarded (403 on escape), utf-8, capped at 200KB with a truncation marker.
// Returns { path, content, truncated }. Always JSON.
// ─────────────────────────────────────────────────────────────────────────────
const MAX_BYTES = 200 * 1024; // 200KB
const TRUNCATION_MARKER = '\n\n… [file truncated — exceeds 200KB]';

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const root = searchParams.get('root');
  const relPath = searchParams.get('path');

  if (!root || typeof root !== 'string' || !root.trim()) {
    return NextResponse.json({ error: 'Missing "root" query parameter' }, { status: 400 });
  }
  if (!relPath || typeof relPath !== 'string' || !relPath.trim()) {
    return NextResponse.json({ error: 'Missing "path" query parameter' }, { status: 400 });
  }

  // Path-traversal guard: deny anything that resolves outside the root.
  const escapeError = assertWithinWorkspace(relPath, root);
  if (escapeError) {
    return NextResponse.json({ error: escapeError }, { status: 403 });
  }

  const absPath = path.resolve(root, relPath);

  try {
    const stat = await fs.stat(absPath);
    if (!stat.isFile()) {
      return NextResponse.json({ error: 'Not a file' }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: 'File does not exist' }, { status: 404 });
  }

  try {
    const buf = await fs.readFile(absPath);
    const truncated = buf.byteLength > MAX_BYTES;
    let content = buf.subarray(0, MAX_BYTES).toString('utf-8');
    if (truncated) content += TRUNCATION_MARKER;
    return NextResponse.json({ path: relPath, content, truncated });
  } catch {
    return NextResponse.json({ error: 'Failed to read file' }, { status: 500 });
  }
}
