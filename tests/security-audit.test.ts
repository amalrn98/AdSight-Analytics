import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { analyze } from "../src/lib/engine";
import { ingest, type SourceFile } from "../src/lib/ingest";
import { buildLetter } from "../src/lib/letters";
import { LIMITS } from "../src/lib/limits";
import { parseLinkedInCsv } from "../src/lib/parsers/linkedin";
import { parseMetaFile } from "../src/lib/parsers/meta";
import { parseTikTok } from "../src/lib/parsers/tiktok";
import { collectStrings, fixMojibakeDeep, walk } from "../src/lib/text";
import { emptyOutput, type Signal } from "../src/lib/types";
import { syntheticExport } from "./fixtures/build";
// @ts-expect-error plain ESM script without type declarations
import { injectCsp } from "../scripts/csp-hashes.mjs";
// @ts-expect-error plain ESM script without type declarations
import { resolveStaticFile } from "../scripts/serve.mjs";

vi.mock("react-dom/client", () => ({ createRoot: () => ({ render: () => {}, unmount: () => {} }) }));
vi.mock("react-dom", () => ({ flushSync: (fn: () => void) => fn() }));
const { buildReportHtml, redactForReport, scrubAccountNames } = await import("../src/lib/report");

beforeAll(() => {
  vi.stubGlobal("document", { createElement: () => ({ innerHTML: "<svg></svg>" }) });
});

describe("deep nesting and prototype hardening", () => {
  it("survives deeply nested JSON objects and arrays without overflowing the stack", () => {
    let deepObj: Record<string, unknown> = { leaf: "caf\u00c3\u00a9" };
    let deepArr: unknown[] = ["hello"];
    for (let i = 0; i < 4000; i++) {
      deepObj = { next: deepObj };
      deepArr = [deepArr];
    }
    expect(() => fixMojibakeDeep(deepObj)).not.toThrow();
    expect(() => fixMojibakeDeep(deepArr)).not.toThrow();
    let visited = 0;
    expect(() => walk(deepObj, () => { visited += 1; })).not.toThrow();
    expect(visited).toBeLessThanOrEqual(LIMITS.maxJsonDepth + 2);
    expect(() => collectStrings(deepArr)).not.toThrow();
  });

  it("handles __proto__ keys inside Meta string_map_data safely", () => {
    const payload = JSON.parse('{"devices_devices":[{"string_map_data":{"__proto__":{"value":"evil"},"User Agent":{"value":"Mozilla/5.0 (iPhone)"}}}]}');
    const out = parseMetaFile("instagram-x/personal_information/device_information/devices.json", payload, "instagram");
    expect(out.devices).toHaveLength(1);
    expect(out.devices[0].label).toContain("iPhone");
  });
});

describe("sensitive data privacy hardening", () => {
  it("prevents sensitive search text from leaking into non-sensitive topics in excludeSensitive mode", () => {
    const parsed = emptyOutput();
    parsed.signals.push(
      { id: "s1", platform: "google", kind: "search", basis: "observed", text: "anxiety therapy near me", ts: Date.UTC(2024, 9, 2), source: "s.json" },
      { id: "s2", platform: "google", kind: "search", basis: "observed", text: "sourdough bread recipe", ts: Date.UTC(2024, 9, 2), source: "s.json" },
    );
    const safe = analyze(parsed, { timezone: "UTC", excludeSensitive: true });
    const serialized = JSON.stringify(safe);
    expect(serialized).not.toMatch(/anxiety|therapy/i);
    expect(serialized).toMatch(/sourdough/i);
  });

  it("redacts sensitive advertisers, profile attributes, and sensitive nodes when includeSensitive is false", () => {
    const parsed = emptyOutput();
    parsed.signals.push(
      { id: "s1", platform: "google", kind: "search", basis: "observed", text: "anxiety therapy near me", ts: Date.UTC(2024, 9, 2), source: "s.json" },
      { id: "s2", platform: "instagram", kind: "stated-interest", basis: "stated", text: "Zorblax Secret Label", source: "s.json" },
      { id: "s3", platform: "google", kind: "search", basis: "observed", text: "sourdough bread recipe", ts: Date.UTC(2024, 9, 2), source: "s.json" },
    );
    parsed.advertisers.push(
      { platform: "instagram", name: "Fertility Clinic IVF", methods: ["data-file"], source: "instagram-janedoe-2024/a.json" },
      { platform: "instagram", name: "Acme Bakery", methods: ["remarketing"], source: "instagram-janedoe-2024/a.json" },
    );
    parsed.profile.push(
      { platform: "linkedin", key: "Member Interests", values: ["Mental Health", "Software Engineering"], source: "a.csv" },
    );
    const full = analyze(parsed, { timezone: "UTC", now: Date.UTC(2024, 10, 1) });
    const opts = { includeSensitive: false, includePlaces: false, includeEvidenceText: true };
    const redacted = redactForReport(full, opts);
    const json = JSON.stringify(redacted);
    const html = buildReportHtml(redacted, opts);

    for (const out of [json, html]) {
      expect(out).not.toMatch(/anxiety|fertility|ivf|mental health|zorblax|janedoe/i);
      expect(out).toContain("Acme Bakery");
      expect(out).toContain("Software Engineering");
      expect(out).toContain("(sensitive advertiser hidden)");
    }
  });

  it("scrubs account names from Meta folder paths and ZIP filenames", () => {
    expect(scrubAccountNames("Skipped a.json in instagram-janedoe-2024-10-01.zip: it is password protected.")).toBe(
      "Skipped a.json in instagram-export.zip: it is password protected.",
    );
    expect(scrubAccountNames("Could not open facebook-john.smith-2024.zip: bad")).toBe("Could not open facebook-export.zip: bad");
    expect(scrubAccountNames("meta-alice-2024/ads_information/a.json")).toBe("meta-export/ads_information/a.json");
  });
});

describe("ingestion budget and letter sanitization", () => {
  it("passes remaining byte budget into SourceFile.text and blocks understated sizes", async () => {
    const seenMaxBytes: (number | undefined)[] = [];
    const files: SourceFile[] = [
      {
        path: "1/Takeout/My Activity/Search/MyActivity.json",
        size: LIMITS.maxFileBytes,
        text: async (max) => {
          seenMaxBytes.push(max);
          return "[]";
        },
      },
      {
        path: "2/Takeout/My Activity/Search/MyActivity.json",
        size: LIMITS.maxFileBytes,
        text: async (max) => {
          seenMaxBytes.push(max);
          return "[]";
        },
      },
      {
        path: "3/Takeout/My Activity/Search/MyActivity.json",
        size: LIMITS.maxFileBytes,
        text: async (max) => {
          seenMaxBytes.push(max);
          return "[]";
        },
      },
      {
        path: "4/Takeout/My Activity/Search/MyActivity.json",
        size: 10,
        text: async (max) => {
          seenMaxBytes.push(max);
          throw new Error(`expands past remaining ${max}`);
        },
      },
    ];
    const out = await ingest(files);
    expect(seenMaxBytes[0]).toBe(LIMITS.maxTotalBytes);
    expect(seenMaxBytes[3]).toBe(LIMITS.maxTotalBytes - 3 * LIMITS.maxFileBytes);
    expect(out.warnings.some((w) => w.includes("Could not read 4/"))).toBe(true);
  });

  it("strips newlines, control characters, and bidi overrides from request letter fields", () => {
    const letter = buildLetter({
      law: "gdpr",
      kind: "both",
      advertiser: "Acme\r\nBcc: evil@example.com\u202E\u0007",
      platforms: ["Instagram\nInjected"],
      methods: ["data-file"],
      name: "Jane\r\nDoe",
      email: "jane@example.com\nX-Header: 1",
      date: new Date(Date.UTC(2024, 10, 1)),
    });
    expect(letter.subject).not.toMatch(/[\r\n\u0000-\u001f\u202e]/);
    expect(letter.body).not.toMatch(/[\r\u0000-\u0008\u000b-\u001f\u202e]/);
    expect(letter.body).toContain("To the Data Protection Officer at Acme Bcc: evil@example.com,");
    expect(letter.body).toContain("Jane Doe");
    expect(letter.body).toContain("jane@example.com X-Header: 1");
  });
});

describe("parser accuracy and international keys", () => {
  it("extracts LinkedIn Ads Clicked ad ID instead of the date column", () => {
    const out = parseLinkedInCsv("Connections/Ads Clicked.csv", [
      ["Ad clicked Date", "Ad Title/Id"],
      ["2024/10/03 12:00:00 UTC", "urn:li:sponsoredCreative:123"],
    ]);
    expect(out.signals).toHaveLength(1);
    expect(out.signals[0].text).toBe("urn:li:sponsoredCreative:123");
    expect(out.signals[0].ts).toBe(Date.parse("2024-10-03T12:00:00Z"));
  });

  it("does not double-count nested TikTok login and search history arrays", () => {
    const out = parseTikTok("user_data_tiktok.json", {
      Profile: {},
      Activity: {
        "Login History": {
          LoginHistoryList: [{ Date: "2024-10-01 10:00:00", IP: "198.51.100.4", DeviceModel: "iPhone14,2", DeviceSystem: "iOS 17.2" }],
        },
        "Search History": {
          SearchList: [{ Date: "2024-10-02 10:00:00", SearchTerm: "vegan recipes" }],
        },
      },
    });
    expect(out.logins).toHaveLength(1);
    expect(out.devices).toHaveLength(1);
    expect(out.signals.filter((s) => s.kind === "search")).toHaveLength(1);
  });

  it("keeps distinct non-Latin advertisers and unmapped labels separate", () => {
    const parsed = emptyOutput();
    const sig = (id: string, kind: Signal["kind"], text: string): Signal => ({
      id,
      platform: "instagram",
      kind,
      basis: kind === "stated-interest" ? "stated" : "observed",
      text,
      source: "s.json",
    });
    parsed.signals.push(
      sig("1", "ad-view", "株式会社テスト"),
      sig("2", "ad-view", "삼성전자"),
      sig("3", "stated-interest", "日本語カテゴリ"),
      sig("4", "stated-interest", "한국어카테고리"),
    );
    const a = analyze(parsed, { timezone: "Not/A_Real_Zone" });
    expect(a.timezone).toBe("UTC");
    expect(a.advertisers.map((r) => r.name).sort()).toEqual(["삼성전자", "株式会社テスト"].sort());
    const unmapped = Object.values(a.nodes).filter((n) => n.unmapped).map((n) => n.name).sort();
    expect(unmapped).toEqual(["한국어카테고리", "日本語カテゴリ"].sort());
  });

  it("keeps synthetic export parsing clean after all fixes", async () => {
    const parsed = await ingest(syntheticExport());
    const liClick = parsed.signals.find((s) => s.platform === "linkedin" && s.kind === "ad-click");
    expect(liClick?.text).toBe("urn:li:sponsoredCreative:123");
    const ttLogins = parsed.logins.filter((l) => l.platform === "tiktok");
    expect(ttLogins).toHaveLength(1);
  });
});

describe("static server and CSP hash script hardening", () => {
  it("blocks path traversal, null bytes, malformed escapes, and symlink escapes", async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "adsight-serve-"));
    const outside = mkdtempSync(path.join(os.tmpdir(), "adsight-out-"));
    try {
      writeFileSync(path.join(dir, "index.html"), "<h1>ok</h1>");
      writeFileSync(path.join(outside, "secret.txt"), "secret");
      symlinkSync(path.join(outside, "secret.txt"), path.join(dir, "leak.txt"));

      expect(await resolveStaticFile("/", dir)).toBe(path.join(dir, "index.html"));
      expect(await resolveStaticFile("/../../etc/passwd", dir)).toBeUndefined();
      expect(await resolveStaticFile("/%00index.html", dir)).toBeUndefined();
      expect(await resolveStaticFile("/%c0%af", dir)).toBeUndefined();
      expect(await resolveStaticFile("/leak.txt", dir)).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it("hashes executable inline scripts and rejects unsafe or duplicate CSP markup", () => {
    const sample = '<!doctype html><html><head><meta charset="utf-8"/><script type="application/ld+json">{"@type":"WebSite"}</script><script>window.__ok=1</script></head><body></body></html>';
    const { html, hashCount } = injectCsp(sample, "test.html");
    expect(hashCount).toBe(1);
    expect(html).toContain('http-equiv="Content-Security-Policy"');
    expect(html).toContain("frame-src 'none'");
    expect(() => injectCsp(html, "test.html")).toThrow(/already has a CSP/);
    expect(() => injectCsp('<script>bad()</script><meta charset="utf-8"/>', "bad.html")).toThrow(/before <meta charset>/);
  });
});
