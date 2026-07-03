// Client-safe marker utilities — NO Node builtins here.
// Imported by both client components (ReadmePane) and server code (tools.ts via fs-utils re-export).

/**
 * Remove `[src: …]` and `[inferred]` inline markers from README markdown.
 * Also collapses any doubled spaces left behind by the removal.
 */
export function stripSourceMarkers(md: string): string {
  return md
    // [src: path/to/file.ts:42] or [src: path/to/file.ts] — bracketed, case-insensitive
    .replace(/\[src:[^\]]*\]/gi, '')
    // [inferred] marker
    .replace(/\[inferred\]/gi, '')
    // collapse runs of spaces/tabs left behind (not newlines)
    .replace(/[ \t]{2,}/g, ' ')
    // trim trailing whitespace on each line
    .replace(/[ \t]+$/gm, '');
}
