import { BlobReader, Writer, ZipReader, configure } from "@zip.js/zip.js";
import { isCandidate, type SourceFile } from "./ingest";
import { LIMITS, mb } from "./limits";

// Decompress on the current thread. AdSight already runs this inside its own worker,
// and zip.js's extra workers would need a blob: URL that the Content Security Policy does not allow.
configure({ useWebWorkers: false });

/**
 * Collects an entry as UTF-8 text and refuses to grow past a byte limit.
 * ZIP headers declare each entry's size, but nothing checks them before decompression,
 * so a crafted archive could claim a few bytes and expand to gigabytes. This writer
 * counts the bytes that actually come out and stops as soon as the limit is passed.
 */
export class BoundedTextWriter extends Writer<string> {
  private readonly decoder = new TextDecoder("utf-8");
  private readonly parts: string[] = [];
  private bytes = 0;

  constructor(private readonly limit: number) {
    super();
  }

  writeUint8Array(chunk: Uint8Array): void {
    this.bytes += chunk.length;
    if (this.bytes > this.limit) throw new Error(`it expands to more than ${mb(this.limit)}`);
    this.parts.push(this.decoder.decode(chunk, { stream: true }));
  }

  getData(): string {
    this.parts.push(this.decoder.decode());
    return this.parts.join("");
  }
}

/** Is this a file AdSight might read, or one it should warn about (HTML/TXT versions)? */
export const wanted = (path: string) => isCandidate(path) || /\.(html?|txt)$/i.test(path);

/** Make a path from a ZIP or folder safe to show and match: forward slashes, no leading slash, no "..". */
export function cleanPath(raw: string): string {
  return raw
    .replace(/\\/g, "/")
    .split("/")
    .filter((seg) => seg && seg !== "." && seg !== "..")
    .join("/");
}

export type Progress = (current: string, done: number, total: number) => void;

/**
 * Turn the picked files into lazily read sources. ZIPs are opened in place and only the
 * entries AdSight recognises are listed; nothing is decompressed until it is read.
 */
export async function expand(files: File[], warnings: string[], onProgress?: Progress): Promise<SourceFile[]> {
  const out: SourceFile[] = [];
  let capped = false;
  const add = (s: SourceFile) => {
    if (out.length >= LIMITS.maxFiles) {
      capped = true;
      return;
    }
    out.push(s);
  };

  let i = 0;
  for (const file of files) {
    i += 1;
    onProgress?.(file.name, i, files.length);
    if (/\.zip$/i.test(file.name)) {
      try {
        const reader = new ZipReader(new BlobReader(file));
        const entries = await reader.getEntries();
        let inspected = 0;
        for (const e of entries) {
          inspected += 1;
          if (inspected > LIMITS.maxZipEntries) {
            warnings.push(`Stopped scanning ${file.name} after ${LIMITS.maxZipEntries.toLocaleString("en-GB")} entries.`);
            break;
          }
          if (e.directory) continue;
          const path = cleanPath(e.filename);
          if (!path || !wanted(path)) continue;
          if (e.encrypted) {
            warnings.push(`Skipped ${path} in ${file.name}: it is password protected.`);
            continue;
          }
          add({
            path,
            size: e.uncompressedSize,
            text: (maxBytes?: number) => {
              const limit = maxBytes === undefined ? LIMITS.maxFileBytes : Math.min(LIMITS.maxFileBytes, Math.max(0, maxBytes));
              return e.getData(new BoundedTextWriter(limit));
            },
          });
        }
      } catch (err) {
        warnings.push(`Could not open ${file.name}: ${(err as Error).message}. If it is password protected or damaged, download it again.`);
      }
    } else {
      const path = cleanPath((file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name);
      add({ path, size: file.size, text: () => file.text() });
    }
  }
  if (capped) warnings.push(`Only the first ${LIMITS.maxFiles.toLocaleString("en-GB")} recognised files were read.`);
  return out;
}
