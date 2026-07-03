import { NextResponse } from 'next/server';
import * as fs from 'fs/promises';
import { listFilesRecursive } from '@/lib/fs-utils';

// ─────────────────────────────────────────────────────────────────────────────
// GET /api/files?root=<absolutePath>
// Recursively lists files under the workspace root for the FileTree pane.
// Returns { files: [{ path, size, extension }] } with paths relative to root.
// Always returns JSON — never throws an HTML error page.
// ─────────────────────────────────────────────────────────────────────────────
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const root = searchParams.get('root');

  if (!root || typeof root !== 'string' || !root.trim()) {
    return NextResponse.json({ error: 'Missing "root" query parameter' }, { status: 400 });
  }

  // Reject obvious traversal attempts on the root itself.
  if (root.includes('..')) {
    return NextResponse.json({ error: 'Invalid root path' }, { status: 400 });
  }

  try {
    const stat = await fs.stat(root);
    if (!stat.isDirectory()) {
      return NextResponse.json({ error: 'Root is not a directory' }, { status: 400 });
    }
  } catch {
    return NextResponse.json({ error: 'Root does not exist' }, { status: 400 });
  }

  try {
    const files = await listFilesRecursive(root, root);
    return NextResponse.json({ files });
  } catch {
    return NextResponse.json({ error: 'Failed to list workspace files' }, { status: 500 });
  }
}
