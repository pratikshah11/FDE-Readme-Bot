import { NextResponse } from 'next/server';
import * as fs from 'fs/promises';
import * as path from 'path';

export async function POST(req: Request) {
  try {
    const { content, workspacePath } = await req.json();

    if (!content || !workspacePath) {
      return NextResponse.json({ error: 'Missing content or workspacePath' }, { status: 400 });
    }

    // Default target filename
    const targetPath = path.join(workspacePath, 'WORKFLOW_README.md');

    // Make sure we are still inside workspacePath
    const resolvedPath = path.resolve(targetPath);
    const normalizedRoot = path.resolve(workspacePath);

    if (!resolvedPath.startsWith(normalizedRoot)) {
      return NextResponse.json({ error: 'Security error: Invalid path' }, { status: 403 });
    }

    await fs.writeFile(targetPath, content, 'utf-8');
    
    return NextResponse.json({ success: true, path: targetPath });
  } catch (error) {
    console.error('Error saving README:', error);
    return NextResponse.json({ error: 'Failed to save README' }, { status: 500 });
  }
}
