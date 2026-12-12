/**
 * Resource limits for reading untrusted files in the browser.
 *
 * Files come from the user, but a ZIP can still be damaged or crafted (for example a "zip bomb" whose
 * entries claim to be small and expand to gigabytes). These limits keep the tab responsive and stop
 * one bad file from exhausting memory. Real exports are far below every limit.
 */
export const LIMITS = {
  /** Largest single file AdSight will read as text. Also enforced while decompressing, not only from ZIP headers. */
  maxFileBytes: 400 * 1024 * 1024,
  /** Total text read across every file in one analysis. */
  maxTotalBytes: 1536 * 1024 * 1024,
  /** Most recognised files read from one analysis (all ZIPs and folders together). */
  maxFiles: 5000,
  /** Most ZIP central-directory entries inspected per archive to prevent entry-flood freezes. */
  maxZipEntries: 50_000,
  /** Maximum JSON nesting depth traversed by parsers and text helpers. */
  maxJsonDepth: 64,
  /** Maximum nested folder depth walked on drag-and-drop. */
  maxFolderDepth: 20,
  /** Longest user agent string passed to the regex-based parser. */
  maxUserAgentChars: 1024,
  /** Longest user-supplied field accepted in generated request letters. */
  maxLetterFieldChars: 200,
} as const;

export const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;
