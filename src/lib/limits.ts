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
  /** Longest user agent string passed to the regex-based parser. */
  maxUserAgentChars: 1024,
} as const;

export const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;
