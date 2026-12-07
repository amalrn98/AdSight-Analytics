import { describe, expect, it } from "vitest";
import { ingest } from "../src/lib/ingest";
import { analyze } from "../src/lib/engine";
import { crossPlatform } from "../src/lib/crossplatform";
import { emptyOutput, type ParseOutput, type Signal } from "../src/lib/types";
import { syntheticExport } from "./fixtures/build";

const NOW = Date.UTC(2024, 10, 1);
export const fixture = async () => analyze(await ingest(syntheticExport()), { timezone: "UTC", now: NOW });

let n = 0;
export const sig = (s: Partial<Signal> & Pick<Signal, "platform" | "kind" | "text">): Signal => ({
  id: `t${++n}`,
  basis: s.kind === "stated-interest" ? "stated" : "observed",
  source: `${s.platform}.json`,
  ts: Date.UTC(2024, 9, 1),
  ...s,
});
export const parsedWith = (signals: Signal[], extra: Partial<ParseOutput> = {}): ParseOutput => ({ ...emptyOutput(), signals, ...extra });

describe("cross-platform view", () => {
  it("counts per-platform evidence on every topic", async () => {
    const a = await fixture();
    for (const node of Object.values(a.nodes)) {
      const total = Object.values(node.byPlatform).reduce((s, c) => s + (c?.count ?? 0), 0);
      expect(total).toBe(node.evidenceCount);
    }
  });

  it("groups platforms by company and marks how each one knows", () => {
    const a = analyze(
      parsedWith([
        sig({ platform: "instagram", kind: "stated-interest", text: "Tennis" }),
        sig({ platform: "youtube", kind: "watch", text: "wimbledon tennis highlights" }),
        sig({ platform: "facebook", kind: "search", text: "tennis racket" }),
        sig({ platform: "tiktok", kind: "search", text: "sourdough" }),
      ]),
      { timezone: "UTC", now: NOW },
    );
    const x = crossPlatform(a);
    expect(x.companies).toEqual(["Meta", "Google", "TikTok"]);
    const tennis = x.topics.find((t) => /tennis/i.test(t.node.name))!;
    expect(tennis.companies).toEqual(["Meta", "Google"]);
    expect(tennis.by.Meta).toEqual({ knowledge: "stated", count: 2 });
    expect(tennis.by.Google).toEqual({ knowledge: "inferred", count: 1 });
    // A topic from one company only is not shared.
    expect(x.topics.some((t) => /bread|baking/i.test(t.node.name))).toBe(false);
  });

  it("lists advertisers seen on more than one platform", () => {
    const a = analyze(
      parsedWith([sig({ platform: "instagram", kind: "ad-view", text: "Nike" }), sig({ platform: "facebook", kind: "ad-view", text: "Spotify" })], {
        advertisers: [{ platform: "facebook", name: "NIKE", methods: ["remarketing"], source: "fb.json" }],
      }),
      { timezone: "UTC", now: NOW },
    );
    const x = crossPlatform(a);
    expect(x.advertisers.map((r) => [r.advertiser.name, r.platforms.sort(), r.companies])).toEqual([["NIKE", ["facebook", "instagram"], ["Meta"]]]);
  });
});

import { buildActions } from "../src/lib/actions";
import { buildLetter } from "../src/lib/letters";

describe("opt-out action plan", () => {
  it("builds actions only for companies in the export, from what the export says", async () => {
    const a = await fixture();
    const acts = buildActions(a);
    const ids = acts.map((x) => x.id);
    expect(ids).toEqual(expect.arrayContaining(["meta-lists", "meta-off", "meta-advertisers", "meta-topics", "google-adcenter", "google-history", "tiktok-off", "tiktok-personalised", "linkedin-data"]));
    expect(acts.map((x) => x.priority)).toEqual([...acts.map((x) => x.priority)].sort());
    const lists = acts.find((x) => x.id === "meta-lists")!;
    expect(lists.items).toEqual(["Acme Bank"]);
    expect(lists.letterFor?.map((r) => r.name)).toEqual(["Acme Bank"]);
    expect(acts.find((x) => x.id === "meta-off")!.items).toEqual(["Zalando"]);
    expect(acts.find((x) => x.id === "tiktok-off")!.items).toEqual(["Amazon"]);
    expect(acts.find((x) => x.id === "meta-topics")!.items).toEqual(expect.arrayContaining(["Tennis and Golf"]));
    for (const x of acts) if (x.link) expect(x.link.href).toMatch(/^https:\/\//);
  });

  it("offers nothing for a company that is not in the export", () => {
    const a = analyze(parsedWith([sig({ platform: "linkedin", kind: "search", text: "python jobs" })]), { timezone: "UTC", now: NOW });
    expect(buildActions(a).map((x) => x.company)).toEqual(["LinkedIn"]);
  });

  it("leaves off-platform businesses with sensitive names out of the shareable analysis", () => {
    const parsed = parsedWith([sig({ platform: "facebook", kind: "off-platform", text: "Online Casino Spins" }), sig({ platform: "facebook", kind: "off-platform", text: "Zalando" })]);
    expect(analyze(parsed, { timezone: "UTC" }).offPlatform.map((e) => e.name)).toEqual(["Online Casino Spins", "Zalando"]);
    expect(analyze(parsed, { timezone: "UTC", excludeSensitive: true }).offPlatform.map((e) => e.name)).toEqual(["Zalando"]);
  });
});

describe("data request letters", () => {
  const base = { advertiser: "Acme Bank", platforms: ["Instagram"], methods: ["data-file" as const], date: new Date(Date.UTC(2024, 10, 1)) };

  it("cites the GDPR articles for each part of the request", () => {
    const both = buildLetter({ ...base, law: "gdpr", kind: "both" });
    expect(both.body).toContain("Acme Bank as an advertiser that uploaded a customer list that includes me");
    for (const art of ["Article 15", "Article 15(1)(g)", "Article 17", "Article 21(2)", "Article 12(3)"]) expect(both.body).toContain(art);
    expect(both.body).toContain("[Your name]");
    const access = buildLetter({ ...base, law: "gdpr", kind: "access", name: "Jane Doe" });
    expect(access.body).not.toContain("Article 17");
    expect(access.body).toContain("Jane Doe");
  });

  it("uses UK and California wording where chosen", () => {
    expect(buildLetter({ ...base, law: "uk-gdpr", kind: "delete" }).body).toContain("Information Commissioner's Office");
    const ca = buildLetter({ ...base, law: "ccpa", kind: "both" }).body;
    for (const s of ["§ 1798.110", "§ 1798.105", "§ 1798.120", "45 days"]) expect(ca).toContain(s);
    expect(ca).not.toContain("Article");
  });
});

