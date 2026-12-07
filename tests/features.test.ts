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


import { diffAnalyses } from "../src/lib/diff";

describe("comparing two exports", () => {
  const at = (y: number, m: number) => Date.UTC(y, m, 1);
  const older = analyze(
    parsedWith(
      [
        sig({ platform: "instagram", kind: "stated-interest", text: "Tennis", ts: undefined, source: "instagram-x/ads_information/other_categories_used_to_reach_you.json" }),
        sig({ platform: "google", kind: "search", text: "sourdough starter", ts: at(2024, 0) }),
        sig({ platform: "instagram", kind: "off-platform", text: "Zalando", ts: at(2024, 0) }),
      ],
      {
        advertisers: [
          { platform: "instagram", name: "Acme Bank", methods: ["remarketing"], source: "a.json" },
          { platform: "instagram", name: "Old Shop", methods: ["listed"], source: "a.json" },
        ],
        coverage: [{ path: "instagram-x/ads_information/instagram_ads_and_businesses/advertisers_using_your_activity_or_information.json", platform: "instagram", read: true, records: 2 }],
      },
    ),
    { timezone: "UTC", now: at(2024, 1) },
  );
  const newer = analyze(
    parsedWith(
      [
        sig({ platform: "instagram", kind: "stated-interest", text: "Pet Supplies", ts: undefined }),
        ...Array.from({ length: 6 }, (_, i) => sig({ platform: "google", kind: "search", text: "sourdough bread recipe", ts: at(2024, 8) + i })),
        sig({ platform: "instagram", kind: "off-platform", text: "Amazon", ts: at(2024, 8) }),
      ],
      { advertisers: [{ platform: "instagram", name: "ACME BANK", methods: ["remarketing", "data-file"], source: "a.json" }, { platform: "instagram", name: "New Shop", methods: ["listed"], source: "a.json" }] },
    ),
    { timezone: "UTC", now: at(2024, 9) },
  );

  it("orders the exports by their data, not by upload order", () => {
    expect(diffAnalyses(newer, older).earlier).toBe(older);
    expect(diffAnalyses(older, newer).later).toBe(newer);
  });

  it("reports advertiser, topic and off-platform changes", () => {
    const d = diffAnalyses(newer, older);
    expect(d.advertisers.added.map((r) => r.name)).toEqual(["New Shop"]);
    expect(d.advertisers.removed.map((r) => r.name)).toEqual(["Old Shop"]);
    expect(d.advertisers.newMethods.map((m) => [m.advertiser.name, m.methods])).toEqual([["ACME BANK", ["data-file"]]]);
    expect(d.stated.added.map((n) => n.name)).toEqual(["Pet Supplies"]);
    expect(d.stated.removed.map((n) => n.name)).toEqual(["Tennis and Golf"]);
    expect(d.inferred.rising.map((s) => s.node.id)).toEqual(["food-and-drink/cooking-at-home/recipes-and-cooking"]);
    expect(d.offPlatform).toEqual({ added: ["Amazon"], removed: ["Zalando"] });
    expect(d.same).toBe(false);
  });

  it("warns when the exports contain different key files or platforms", () => {
    const d = diffAnalyses(newer, older);
    expect(d.caveats.join(" ")).toMatch(/Only the earlier export has Google data|Only the earlier export includes "Advertisers using your activity or information"/);
    expect(d.caveats.some((c) => c.includes('Only the earlier export includes "Advertisers using your activity or information"'))).toBe(true);
  });

  it("finds no changes between an export and itself", () => {
    const d = diffAnalyses(older, older);
    expect(d.same).toBe(true);
    expect(d.caveats).toEqual([]);
  });
});

describe("summary card", () => {
  const parsed = () =>
    parsedWith(
      [
        ...Array.from({ length: 4 }, () => sig({ platform: "google", kind: "search", text: "sourdough bread recipe" })),
        sig({ platform: "google", kind: "search", text: "pregnancy test early signs" }),
        sig({ platform: "instagram", kind: "stated-interest", text: "Tennis" }),
        sig({ platform: "instagram", kind: "stated-interest", text: "Pregnancy" }),
      ],
      {
        advertisers: [
          { platform: "instagram", name: "Fertility Clinic", methods: ["data-file"], source: "a.json" },
          { platform: "instagram", name: "Shoe Shop", methods: ["remarketing"], source: "a.json" },
          { platform: "instagram", name: "Listed Only", methods: [], source: "a.json" },
        ],
      },
    );

  it("uses counts and broad categories only, and leaves sensitive topics out", async () => {
    const { cardData } = await import("../src/lib/card");
    const safe = analyze(parsed(), { timezone: "UTC", now: NOW, excludeSensitive: true });
    const d = cardData(safe);
    expect(d.companies).toEqual(["Meta", "Google"]);
    expect(d.advertisersHolding).toBe(2);
    expect(d.statedTopics).toBeGreaterThanOrEqual(1);
    expect(d.inferredTopics).toBeGreaterThanOrEqual(1);
    const names = d.topCategories.map((t) => t.name);
    expect(names).toContain("Food and Drink");
    expect(JSON.stringify(d)).not.toMatch(/pregnan|fertility|clinic|sourdough|shoe/i);
  });

  it("filters sensitive categories even when given the full analysis", async () => {
    const { cardData } = await import("../src/lib/card");
    const full = analyze(parsed(), { timezone: "UTC", now: NOW });
    expect(Object.values(full.nodes).some((n) => n.sensitive)).toBe(true);
    const sensitiveRoots = new Set(Object.values(full.nodes).filter((n) => n.level === 1 && n.sensitive).map((n) => n.name));
    expect(cardData(full).topCategories.some((t) => sensitiveRoots.has(t.name))).toBe(false);
  });
});
