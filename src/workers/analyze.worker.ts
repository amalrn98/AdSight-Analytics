/// <reference lib="webworker" />
import { expand } from "../lib/archive";
import { ingest } from "../lib/ingest";
import { analyze } from "../lib/engine";
import type { Analysis } from "../lib/types";

export interface AnalysisPair {
  full: Analysis;
  /** Same analysis with sensitive topics left out, for sharing. */
  safe: Analysis;
}

export type WorkerIn = { type: "analyze"; files: File[] };
export type WorkerOut =
  | { type: "progress"; stage: string; done: number; total: number; current?: string }
  | { type: "result"; analysis: AnalysisPair }
  | { type: "error"; message: string };

const post = (m: WorkerOut) => (self as unknown as Worker).postMessage(m);

let busy = false;

self.onmessage = async (ev: MessageEvent<WorkerIn>) => {
  const msg = ev.data;
  // Only the page that created this worker can message it. Still, accept one well-formed job and nothing else.
  if (busy || !msg || msg.type !== "analyze" || !Array.isArray(msg.files) || !msg.files.every((f) => f instanceof File)) return;
  busy = true;
  try {
    const warnings: string[] = [];
    const sources = await expand(msg.files, warnings, (current, done, total) => post({ type: "progress", stage: "Opening files", done, total, current }));
    const parsed = await ingest(sources, (p) => post({ type: "progress", stage: "Reading your data", done: p.done, total: p.total, current: p.current }));
    parsed.warnings = [...warnings, ...parsed.warnings];
    post({ type: "progress", stage: "Working out why", done: 1, total: 1 });
    const analysis = { full: analyze(parsed), safe: analyze(parsed, { excludeSensitive: true }) };
    post({ type: "result", analysis });
  } catch (err) {
    post({ type: "error", message: (err as Error).message || "Something went wrong while reading the files." });
  }
};
