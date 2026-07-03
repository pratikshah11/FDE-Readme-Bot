import * as fs from 'fs/promises';
import * as path from 'path';
import { tool } from 'ai';
import { z } from 'zod';
import {
  assertWithinWorkspace,
  listFilesRecursive,
  stripSourceMarkers,
} from '@/lib/fs-utils';

// ─────────────────────────────────────────────────────────────────────────────
// RESULT SUMMARY MARKER
// Each tool's success output begins with a machine-readable first line
//   ⟨summary⟩<short summary>
// followed by a blank line, then the existing payload. ToolCallDisplay reads the
// first line (when it starts with '⟨') to render the compact row summary.
// ─────────────────────────────────────────────────────────────────────────────
function withSummary(summary: string, payload: string): string {
  return `⟨summary⟩${summary}\n\n${payload}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// TOOL FACTORY
// Each tool receives `workspaceRoot` via closure.
// Decision: Tools are factory functions rather than classes — simpler, no this-binding issues.
// ─────────────────────────────────────────────────────────────────────────────
export function createTools(workspaceRoot: string) {
  return {

    // ── TIER 1: File System Primitives ────────────────────────────────────────

    listFiles: tool({
      description:
        'List all files in the workflow workspace recursively. Use this first to understand the workspace structure before reading individual files. Returns file paths, sizes, and extensions.',
      inputSchema: z.object({
        subdirectory: z
          .string()
          .optional()
          .describe('Optional subdirectory to list (relative to workspace root). Leave empty to list the entire workspace.'),
      }),
      execute: async ({ subdirectory }) => {
        const targetDir = subdirectory
          ? path.resolve(workspaceRoot, subdirectory)
          : workspaceRoot;

        if (subdirectory) {
          const guardError = assertWithinWorkspace(subdirectory, workspaceRoot);
          if (guardError) return guardError;
        }

        try {
          const files = await listFilesRecursive(targetDir, workspaceRoot);
          if (files.length === 0) return 'No files found in this directory.';

          const summary = files
            .map(f => `${f.path} (${f.extension || 'no ext'}, ${(f.size / 1024).toFixed(1)}KB)`)
            .join('\n');
          return withSummary(
            `${files.length} files`,
            `Found ${files.length} files in workspace:\n\n${summary}`
          );
        } catch (err) {
          return `Error listing files: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    }),

    readFile: tool({
      description:
        'Read the contents of a specific file in the workspace. Always include the file path in your analysis so the README can reference the source. For large files, the content will be truncated at 50KB.',
      inputSchema: z.object({
        filePath: z
          .string()
          .describe('Path to the file relative to the workspace root (e.g., "src/workflow.ts" or "screens/review.tsx")'),
      }),
      execute: async ({ filePath }) => {
        const guardError = assertWithinWorkspace(filePath, workspaceRoot);
        if (guardError) return guardError;

        const fullPath = path.resolve(workspaceRoot, filePath);
        try {
          const content = await fs.readFile(fullPath, 'utf-8');
          const lineCount = content.split('\n').length;
          const MAX_BYTES = 50 * 1024; // 50KB
          if (content.length > MAX_BYTES) {
            return withSummary(
              `${lineCount} lines`,
              `[FILE: ${filePath}] (truncated to 50KB)\n\n${content.slice(0, MAX_BYTES)}\n\n...[truncated]`
            );
          }
          return withSummary(`${lineCount} lines`, `[FILE: ${filePath}]\n\n${content}`);
        } catch (err) {
          return `Error reading file "${filePath}": ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    }),

    searchFiles: tool({
      description:
        'Search for a text pattern across all files in the workspace. Returns matching lines with file names and line numbers. Useful for finding business rules, approval logic, error handling, or specific variable names.',
      inputSchema: z.object({
        pattern: z
          .string()
          .describe('Text or keyword to search for (case-insensitive). Examples: "approval", "reject", "submit", "error", "review"'),
        fileExtensions: z
          .array(z.string())
          .optional()
          .describe('Optional array of file extensions to filter by (e.g., [".ts", ".js", ".py"]). Leave empty to search all files.'),
      }),
      execute: async ({ pattern, fileExtensions }) => {
        try {
          const allFiles = await listFilesRecursive(workspaceRoot, workspaceRoot);
          const filtered = fileExtensions
            ? allFiles.filter(f => fileExtensions.includes(f.extension))
            : allFiles;

          const matches: string[] = [];
          const lowerPattern = pattern.toLowerCase();

          for (const file of filtered) {
            const fullPath = path.resolve(workspaceRoot, file.path);
            // Guard: all files from listFilesRecursive are already inside workspaceRoot
            try {
              const content = await fs.readFile(fullPath, 'utf-8');
              const lines = content.split('\n');
              for (let i = 0; i < lines.length; i++) {
                if (lines[i].toLowerCase().includes(lowerPattern)) {
                  matches.push(`${file.path}:${i + 1}: ${lines[i].trim()}`);
                  if (matches.length >= 100) break; // cap results
                }
              }
              if (matches.length >= 100) break;
            } catch {
              // skip unreadable files
            }
          }

          if (matches.length === 0) {
            return `No matches found for pattern "${pattern}"${fileExtensions ? ` in ${fileExtensions.join(', ')} files` : ''}.`;
          }
          return withSummary(
            `${matches.length} matches`,
            `Found ${matches.length} matches for "${pattern}":\n\n${matches.join('\n')}`
          );
        } catch (err) {
          return `Error searching files: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    }),

    // ── TIER 2: Workflow Intelligence ─────────────────────────────────────────

    inspectWorkflowDefinition: tool({
      description:
        'Find and read the main workflow definition file(s) in the workspace. Looks for files matching common workflow patterns (workflow.ts, *.workflow.*, index.ts in workflow dirs, etc.). Use this early in your analysis to understand the workflow spine.',
      inputSchema: z.object({
        hint: z
          .string()
          .optional()
          .describe('Optional hint about the workflow file name or directory if you already know it from listFiles.'),
      }),
      execute: async ({ hint }) => {
        try {
          const allFiles = await listFilesRecursive(workspaceRoot, workspaceRoot);

          // Priority patterns for workflow definitions
          const workflowPatterns = [
            // Exact hints first
            ...(hint ? allFiles.filter(f => f.path.toLowerCase().includes(hint.toLowerCase())) : []),
            // Common workflow file patterns
            ...allFiles.filter(f =>
              /workflow/i.test(f.path) &&
              ['.ts', '.js', '.py', '.json', '.yaml', '.yml'].includes(f.extension)
            ),
            // Index files in directories named "workflow"
            ...allFiles.filter(f =>
              f.path.includes('/workflow/') &&
              (f.path.endsWith('index.ts') || f.path.endsWith('index.js'))
            ),
            // Entry point files
            ...allFiles.filter(f =>
              ['main.ts', 'main.js', 'index.ts', 'app.ts'].includes(path.basename(f.path)) &&
              f.size > 500
            ),
          ];

          // Deduplicate
          const seen = new Set<string>();
          const candidates = workflowPatterns.filter(f => {
            if (seen.has(f.path)) return false;
            seen.add(f.path);
            return true;
          }).slice(0, 5); // read up to 5 candidates

          if (candidates.length === 0) {
            return 'No obvious workflow definition files found. Use listFiles to survey the workspace and readFile to inspect specific files.';
          }

          const results: string[] = [];
          for (const file of candidates) {
            const fullPath = path.resolve(workspaceRoot, file.path);
            const content = await fs.readFile(fullPath, 'utf-8');
            const MAX = 30 * 1024;
            results.push(`\n${'='.repeat(60)}\n[WORKFLOW FILE: ${file.path}]\n${'='.repeat(60)}\n${content.slice(0, MAX)}${content.length > MAX ? '\n...[truncated]' : ''}`);
          }

          return withSummary(
            `${candidates.length} candidate files`,
            `Found ${candidates.length} potential workflow definition file(s):${results.join('\n')}`
          );
        } catch (err) {
          return `Error inspecting workflow definition: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    }),

    findWorkflowScreens: tool({
      description:
        'Find files related to UI screens, human review forms, and user-facing interfaces in the workflow. These represent human decision points — the most important thing for an FDE to document. Returns file paths and key content.',
      inputSchema: z.object({}),
      execute: async () => {
        try {
          const allFiles = await listFilesRecursive(workspaceRoot, workspaceRoot);

          const screenPatterns = [
            ...allFiles.filter(f =>
              /screen|view|form|review|approve|reject|decision|modal|dialog|page/i.test(f.path) &&
              ['.ts', '.tsx', '.js', '.jsx', '.html', '.vue', '.py', '.json'].includes(f.extension)
            ),
          ];

          const seen = new Set<string>();
          const candidates = screenPatterns.filter(f => {
            if (seen.has(f.path)) return false;
            seen.add(f.path);
            return true;
          }).slice(0, 8);

          if (candidates.length === 0) {
            return 'No obvious screen or review UI files found. Try searchFiles with "review", "approve", or "form" to locate human decision points.';
          }

          const results: string[] = [`Found ${candidates.length} potential screen/review file(s):\n`];
          for (const file of candidates) {
            const fullPath = path.resolve(workspaceRoot, file.path);
            const content = await fs.readFile(fullPath, 'utf-8');
            const MAX = 15 * 1024;
            results.push(`\n[SCREEN: ${file.path}]\n${content.slice(0, MAX)}${content.length > MAX ? '\n...[truncated]' : ''}`);
          }
          return withSummary(`${candidates.length} screens`, results.join('\n---\n'));
        } catch (err) {
          return `Error finding screens: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    }),

    inspectBusinessRules: tool({
      description:
        'Search the workspace for business rule patterns: conditionals, validation logic, approval gates, thresholds, routing decisions. Returns a consolidated view of decision-making code across the workspace.',
      inputSchema: z.object({
        focusArea: z
          .string()
          .optional()
          .describe('Optional focus area to narrow the search (e.g., "validation", "approval", "routing", "escalation").'),
      }),
      execute: async ({ focusArea }) => {
        try {
          const allFiles = await listFilesRecursive(workspaceRoot, workspaceRoot);
          const codeFiles = allFiles.filter(f =>
            ['.ts', '.tsx', '.js', '.jsx', '.py', '.java', '.cs', '.go', '.rb'].includes(f.extension)
          );

          // Business rule indicator patterns
          const rulePatterns = focusArea
            ? [focusArea]
            : ['if (', 'switch (', 'case ', 'approve', 'reject', 'deny', 'validate', 'threshold', 'limit', 'require', 'must', 'should', 'escalat', 'route', 'assign'];

          const findings: Map<string, string[]> = new Map();

          for (const file of codeFiles) {
            const fullPath = path.resolve(workspaceRoot, file.path);
            try {
              const content = await fs.readFile(fullPath, 'utf-8');
              const lines = content.split('\n');
              const fileMatches: string[] = [];

              for (let i = 0; i < lines.length; i++) {
                const line = lines[i];
                const lowerLine = line.toLowerCase();
                if (rulePatterns.some(p => lowerLine.includes(p.toLowerCase()))) {
                  // Include surrounding context (2 lines before and after)
                  const start = Math.max(0, i - 1);
                  const end = Math.min(lines.length - 1, i + 2);
                  const context = lines.slice(start, end + 1).map((l, idx) =>
                    `  ${start + idx + 1}: ${l}`
                  ).join('\n');
                  fileMatches.push(context);
                  i += 2; // skip ahead to avoid duplicate context
                }
                if (fileMatches.length >= 20) break; // cap per file
              }

              if (fileMatches.length > 0) {
                findings.set(file.path, fileMatches);
              }
            } catch {
              // skip unreadable
            }
          }

          if (findings.size === 0) {
            return `No business rule patterns found${focusArea ? ` for focus area "${focusArea}"` : ''}. Try searchFiles with more specific terms.`;
          }

          const output: string[] = [`Business rule findings across ${findings.size} file(s):\n`];
          for (const [filePath, matches] of findings) {
            output.push(`\n[${filePath}] (${matches.length} patterns found):`);
            output.push(matches.slice(0, 10).join('\n  ---\n'));
          }
          return withSummary(`${findings.size} files with rules`, output.join('\n'));
        } catch (err) {
          return `Error inspecting business rules: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    }),

    // ── TIER 3: Output ────────────────────────────────────────────────────────

    draftReadme: tool({
      description:
        'Record the complete workflow README draft. Call this INSTEAD of printing the README in chat. Call it again with the full updated content whenever the README changes.',
      inputSchema: z.object({
        content: z.string().describe('The FULL markdown content of the README draft (every section, verbatim, with [src: …]/[inferred] markers and the mermaid block).'),
        summary: z.string().describe('One sentence describing what was created or changed in this draft.'),
        sourceFiles: z
          .array(z.string())
          .describe('Relative paths of the source files cited in the draft.'),
      }),
      execute: async ({ content }) => {
        const sectionCount = (content.match(/^##\s/gm) || []).length;
        return withSummary(
          `README draft recorded (${sectionCount} sections)`,
          'Draft recorded.'
        );
      },
    }),

    saveReadme: tool({
      description:
        'Save the generated README content to a file in the workspace. ONLY call this after the user has confirmed they want to save. The file will be written to WORKFLOW_README.md in the workspace root by default.',
      inputSchema: z.object({
        content: z.string().describe('The full README markdown content to save.'),
        fileName: z
          .string()
          .optional()
          .describe('Optional file name (default: "WORKFLOW_README.md"). Must be a simple filename, not a path.'),
      }),
      execute: async ({ content, fileName }) => {
        // Security: strip any path separators from filename to prevent path injection
        const safeName = (fileName || 'WORKFLOW_README.md').replace(/[/\\]/g, '');
        const targetPath = path.join(workspaceRoot, safeName);

        // Final guard: ensure target is in workspace
        const guardError = assertWithinWorkspace(safeName, workspaceRoot);
        if (guardError) return guardError;

        try {
          const clean = stripSourceMarkers(content);
          await fs.writeFile(targetPath, clean, 'utf-8');
          return withSummary(
            `saved ${safeName}`,
            `✅ README saved successfully to: ${targetPath}\n\nFile size: ${(clean.length / 1024).toFixed(1)}KB`
          );
        } catch (err) {
          return `Error saving README: ${err instanceof Error ? err.message : String(err)}`;
        }
      },
    }),
  };
}
