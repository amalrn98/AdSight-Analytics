import { describe, expect, it } from "vitest";
import { TAXONOMY } from "../src/lib/taxonomy";
import { analyze } from "../src/lib/engine";
import { emptyOutput, type Signal } from "../src/lib/types";

const sig = (text: string): Signal => ({ id: text, platform: "google", kind: "search", basis: "observed", text, ts: Date.UTC(2024, 9, 1), source: "s.json" });
describe("taxonomy sensitivity flags", () => {
  it("reads flags on topic lines, whose syntax also contains a colon", () => {
    for (const [id, kind] of [
      ["sports-and-fitness/fans-and-fantasy/fantasy-and-betting", "gambling"],
    ] as const) expect(TAXONOMY.nodes.get(id)?.sensitive).toBe(kind);
    for (const n of TAXONOMY.nodes.values()) {
      expect(n.name).not.toMatch(/[[\]]/);
      expect(n.id).not.toMatch(/sensitive/);
    }
    expect(TAXONOMY.nodes.get("sports-and-fitness/fans-and-fantasy/fantasy-and-betting")?.keywords[0]).toBe("fantasy football");
    const lgbtq = [...TAXONOMY.nodes.values()].find((n) => n.name === "LGBTQ+ Interest");
    expect(lgbtq?.sensitive).toBe("sexuality");
    expect([...TAXONOMY.nodes.values()].find((n) => n.name === "Pregnancy and Fertility")?.sensitive).toBe("health");
  });

  it("keeps flagged topics out of the shareable analysis", () => {
    const parsed = { ...emptyOutput(), signals: [sig("sports betting odds"), sig("pride month events")] };
    const safe = analyze(parsed, { timezone: "UTC", excludeSensitive: true });
    expect(Object.keys(safe.nodes)).toEqual([]);
  });
});
