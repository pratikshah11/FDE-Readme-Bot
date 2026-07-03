import { NextResponse } from 'next/server';
import * as fs from 'fs/promises';
import { listFilesRecursive } from '@/lib/fs-utils';

// ─────────────────────────────────────────────────────────────────────────────
// POST /api/validate-workspace  { path }
// Returns { valid, reason, fileCount? }:
//   reason 'missing-dir'      → path doesn't exist / isn't a directory
//   reason 'no-workflow-file' → dir exists and is readable, but no /workflow/i file
//                                (ext .json/.ts/.js/.yaml/.yml) was found
//   reason null               → valid workflow-looking workspace
// Any readable directory is valid. The workflow-file check is advisory so normal
// app repos can still be selected and analyzed.
// ─────────────────────────────────────────────────────────────────────────────
const WORKFLOW_EXTS = new Set(['.json', '.ts', '.js', '.yaml', '.yml']);

export async function POST(req: Request) {
  const { path: workspacePath } = await req.json();

  if (!workspacePath || typeof workspacePath !== 'string') {
    return NextResponse.json({ valid: false, reason: 'missing-dir', error: 'No path provided' });
  }

  // Basic security: reject paths with obvious traversal attempts
  if (workspacePath.includes('..')) {
    return NextResponse.json({ valid: false, reason: 'missing-dir', error: 'Invalid path' });
  }

  // 1. Directory must exist.
  try {
    const stat = await fs.stat(workspacePath);
    if (!stat.isDirectory()) {
      return NextResponse.json({ valid: false, reason: 'missing-dir' });
    }
  } catch {
    return NextResponse.json({ valid: false, reason: 'missing-dir' });
  }

  // 2. Directory exists — look for a workflow file (recursive).
  try {
    const files = await listFilesRecursive(workspacePath, workspacePath);
    const fileCount = files.length;
    const hasWorkflow = files.some((f) => {
      const name = f.path.split('/').pop() ?? f.path;
      return /workflow/i.test(name) && WORKFLOW_EXTS.has(f.extension);
    });

    return NextResponse.json({
      valid: true,
      reason: hasWorkflow ? null : 'no-workflow-file',
      fileCount,
    });
  } catch {
    // Dir existed but we couldn't scan it. Let the user enter the workspace;
    // file APIs will surface more specific read errors if needed.
    return NextResponse.json({ valid: true, reason: 'no-workflow-file' });
  }
}
