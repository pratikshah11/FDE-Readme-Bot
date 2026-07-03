import { NextResponse } from 'next/server';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export async function GET() {
  try {
    // This will open a native macOS folder picker dialog
    // It works because this Next.js app is designed to run locally on the developer's machine
    const { stdout } = await execAsync('osascript -e \'POSIX path of (choose folder)\'');
    
    // The output typically contains a trailing newline, so we trim it
    const selectedPath = stdout.trim();
    
    return NextResponse.json({ path: selectedPath });
  } catch (error: any) {
    // If the user cancels the dialog, osascript exits with an error code (-128)
    if (error.message && error.message.includes('User canceled')) {
      return NextResponse.json({ canceled: true }, { status: 200 });
    }
    
    console.error('Failed to open directory picker:', error);
    return NextResponse.json({ error: 'Failed to open directory picker' }, { status: 500 });
  }
}
