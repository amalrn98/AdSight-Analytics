import { beforeAll, describe, expect, it, vi } from "vitest";
import { BlobWriter, TextReader, ZipWriter } from "@zip.js/zip.js";
import { BoundedTextWriter, cleanPath, expand } from "../src/lib/archive";
import { ingest, type SourceFile } from "../src/lib/ingest";
import { analyze } from "../src/lib/engine";
import { LIMITS } from "../src/lib/limits";
import { fixMojibakeDeep, parseUserAgent } from "../src/lib/text";
import { emptyOutput, mergeOutput } from "../src/lib/types";
import { syntheticExport } from "./fixtures/build";

vi.mock("react-dom/client", () => ({ createRoot: () => ({ render: () => {}, unmount: () => {} }) }));
vi.mock("react-dom", () => ({ flushSync: (fn: () => void) => fn() }));
const { buildReportHtml, redactForReport, scrubAccountNames, REPORT_CSP } = await import("../src/lib/report");

async function zipOf(entries: Record<string, string>, password?: string): Promise<File> {
  const zip = new ZipWriter(new BlobWriter("application/zip"), password ? { password } : {});
  for (const [name, text] of Object.entries(entries)) await zip.add(name, new TextReader(text));
  return new File([await zip.close()], "export.zip", { type: "application/zip" });
}

describe("large exports", () => {
  it("reads a 250,000-entry watch history without overflowing the stack", async () => {
    const rows = Array.from({ length: 250_000 }, (_, i) => ({ header: "YouTube", title: `Watched video ${i} about tesla`, time: new Date(1.7e12 + i * 60_000).toISOString() }));
    const text = JSON.stringify(rows);
    const parsed = await ingest([{ path: "Takeout/YouTube/history/watch-history.json", size: text.length, text: async () => text }]);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.signals).toHaveLength(250_000);
    const a = analyze(parsed, { timezone: "UTC" });
    expect(a.counts.signals).toBe(250_000);
    expect(a.span.first).toBe(1.7e12);
    expect(a.nodes["automotive/cars-and-trucks/electric-vehicles"]?.evidenceCount).toBe(250_000);
  }, 60_000);

  it("merges outputs of any size", () => {
    const into = emptyOutput();
    const from = emptyOutput();
    from.warnings = Array.from({ length: 300_000 }, (_, i) => `w${i}`);
    mergeOutput(into, from);
    expect(into.warnings).toHaveLength(300_000);
  });

  it("stops reading once the total size limit is reached", async () => {
    // Sizes are declared, so nothing large is held in memory. Each file is at the per-file limit; four pass the total.
    const big = (i: number): SourceFile => ({ path: `${i}/Takeout/My Activity/Search/MyActivity.json`, size: LIMITS.maxFileBytes, text: async () => "[]" });
    const out = await ingest([big(1), big(2), big(3), big(4)]);
    expect(out.warnings).toHaveLength(1);
    expect(out.warnings[0]).toMatch(/^Skipped 4\/.*together the files are larger than/);
  });
});

describe("archives", () => {
  it("refuses to decompress more than the limit, whatever the header says", async () => {
    const w = new BoundedTextWriter(10);
    w.writeUint8Array(new TextEncoder().encode("0123456789"));
    expect(() => w.writeUint8Array(new Uint8Array([65]))).toThrow(/expands to more than/);
  });

  it("decodes multi-byte UTF-8 split across chunks", () => {
    const w = new BoundedTextWriter(100);
    const bytes = new TextEncoder().encode("café");
    w.writeUint8Array(bytes.slice(0, 4));
    w.writeUint8Array(bytes.slice(4));
    expect(w.getData()).toBe("café");
  });

  it("lists only recognised entries, cleans their paths and reads them lazily", async () => {
    const zip = await zipOf({
      "instagram-x/ads_information/ads_and_topics/ads_viewed.json": "{}",
      "instagram-x/media/photo.json": "{}",
      "notes.md": "x",
    });
    const warnings: string[] = [];
    const sources = await expand([zip], warnings);
    expect(sources.map((s) => s.path)).toEqual(["instagram-x/ads_information/ads_and_topics/ads_viewed.json"]);
    await expect(sources[0].text()).resolves.toBe("{}");
    expect(warnings).toEqual([]);
  });

  it("skips password-protected entries with a warning", async () => {
    const zip = await zipOf({ "Takeout/My Activity/Search/MyActivity.json": "[]" }, "pw");
    const warnings: string[] = [];
    expect(await expand([zip], warnings)).toEqual([]);
    expect(warnings[0]).toMatch(/password protected/);
  });

  it("warns instead of failing on a damaged ZIP", async () => {
    const warnings: string[] = [];
    expect(await expand([new File(["not a zip"], "broken.zip")], warnings)).toEqual([]);
    expect(warnings[0]).toMatch(/Could not open broken\.zip/);
  });

  it("cleans traversal and Windows separators out of paths", () => {
    expect(cleanPath("..\\..\\a\\.\\b/../c.json")).toBe("a/b/c.json");
    expect(cleanPath("/abs/path.json")).toBe("abs/path.json");
  });
});

describe("untrusted content", () => {
  it("keeps a __proto__ key as data instead of a prototype", () => {
    const parsed = JSON.parse('{"__proto__": {"string_map_data": {"x": {"value": "injected"}}}, "a": 1}');
    const fixed = fixMojibakeDeep(parsed) as Record<string, unknown>;
    expect(Object.getPrototypeOf(fixed)).toBe(Object.prototype);
    expect("string_map_data" in fixed).toBe(false);
    expect(Object.keys(fixed)).toEqual(["__proto__", "a"]);
  });

  it("parses hostile user agents in linear time", () => {
    const t = performance.now();
    parseUserAgent(`Mozilla/5.0 (Linux; Android 13;${" ".repeat(200_000)}x`);
    parseUserAgent(`Android ;${"a ".repeat(100_000)}`);
    expect(performance.now() - t).toBeLessThan(250);
    expect(parseUserAgent("Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230805.001; wv)").label).toBe("Pixel 7");
    expect(parseUserAgent("Mozilla/5.0 (Linux; U; Android 4.4.2; en-us; SM-G900F Build/KOT49H) Mobile").label).toBe("SM-G900F");
    expect(parseUserAgent("Mozilla/5.0 (Linux; Android 10; K) Chrome/120 Mobile Safari/537.36").label).toBe("K (Chrome)");
  });
});

describe("downloaded report", () => {
  // Charts render through the DOM; a stand-in is enough because only the text around them is under test.
  beforeAll(() => {
    vi.stubGlobal("document", { createElement: () => ({ innerHTML: "<svg></svg>" }) });
  });
  const opts = { includeSensitive: true, includePlaces: true, includeEvidenceText: true };

  it("carries a policy that forbids scripts and network access", async () => {
    const a = analyze(await ingest(syntheticExport()), { timezone: "UTC", now: Date.UTC(2024, 10, 1) });
    const html = buildReportHtml(redactForReport(a, opts), opts);
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="${REPORT_CSP}">`);
    expect(REPORT_CSP).toMatch(/^default-src 'none'/);
    expect(html).not.toMatch(/<script/i);
  });

  it("escapes markup that arrives in export text", async () => {
    const parsed = emptyOutput();
    parsed.signals.push({ id: "x", platform: "google", kind: "search", basis: "observed", text: `<img src=x onerror=alert(1)> uber eats`, ts: Date.UTC(2024, 9, 1), source: "s.json" });
    const html = buildReportHtml(redactForReport(analyze(parsed, { timezone: "UTC" }), opts), opts);
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("removes account names from Meta export folder names", async () => {
    const a = analyze(await ingest(syntheticExport()), { timezone: "UTC", now: Date.UTC(2024, 10, 1) });
    const json = JSON.stringify(redactForReport(a, opts));
    expect(JSON.stringify(a)).toContain("instagram-user-2024-10-01-abc/");
    expect(json).not.toContain("instagram-user-2024-10-01-abc");
    expect(json).not.toContain("facebook-user-2024-10-01-abc");
    expect(json).toContain("instagram-export/ads_information/");
    expect(scrubAccountNames("x/instagram_ads_and_businesses/a.json")).toBe("x/instagram_ads_and_businesses/a.json");
    expect(scrubAccountNames("Could not read facebook-jane.doe_1/a.json: boom")).toBe("Could not read facebook-export/a.json: boom");
  });
});
