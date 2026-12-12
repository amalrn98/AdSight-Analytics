import { META_KEY_FILES } from "./parsers/meta";
import { GOOGLE_KEY_FILES } from "./parsers/google";
import { LINKEDIN_KEY_FILES } from "./parsers/linkedin";
import { stableKey } from "./text";
import { PLATFORM_LABEL, type AdvertiserMethod, type AdvertiserResult, type Analysis, type CategoryNode, type DeviceResult } from "./types";

/** Minimum change in a topic's score to count as rising or falling. */
export const SCORE_SHIFT = 0.15;

export interface TopicShift {
  node: CategoryNode;
  from: number;
  to: number;
}

export interface ExportDiff {
  earlier: Analysis;
  later: Analysis;
  /** Things that differ in what was exported, so differences there may not be real changes. */
  caveats: string[];
  advertisers: { added: AdvertiserResult[]; removed: AdvertiserResult[]; newMethods: { advertiser: AdvertiserResult; methods: AdvertiserMethod[] }[] };
  stated: { added: CategoryNode[]; removed: CategoryNode[] };
  inferred: { rising: TopicShift[]; falling: TopicShift[]; added: CategoryNode[]; removed: CategoryNode[] };
  offPlatform: { added: string[]; removed: string[] };
  devices: { added: DeviceResult[] };
  /** True when nothing changed in any section. */
  same: boolean;
}

const KEY_FILES = [...META_KEY_FILES, ...GOOGLE_KEY_FILES, ...LINKEDIN_KEY_FILES];
const topics = (a: Analysis) => Object.values(a.nodes).filter((n) => n.level === 3 || n.unmapped);
const isStated = (n: CategoryNode) => n.statedCount > 0;

/** Compare two analyses. They are ordered by their newest data point, whatever order they were given in. */
export function diffAnalyses(x: Analysis, y: Analysis): ExportDiff {
  const [earlier, later] = (x.span.last ?? x.generatedAt) <= (y.span.last ?? y.generatedAt) ? [x, y] : [y, x];

  // What each export contained.
  const caveats: string[] = [];
  const platE = new Set(earlier.platforms.map((p) => p.id));
  const platL = new Set(later.platforms.map((p) => p.id));
  for (const p of platE) if (!platL.has(p)) caveats.push(`Only the earlier export has ${PLATFORM_LABEL[p]} data.`);
  for (const p of platL) if (!platE.has(p)) caveats.push(`Only the later export has ${PLATFORM_LABEL[p]} data.`);
  const has = (a: Analysis, re: RegExp) => a.coverage.some((c) => c.read && re.test(c.path));
  for (const k of KEY_FILES) {
    const e = has(earlier, k.test);
    const l = has(later, k.test);
    if (e !== l) caveats.push(`Only the ${e ? "earlier" : "later"} export includes "${k.label}", so differences there may come from what was exported rather than a real change.`);
  }

  // Advertisers the platform lists as holding your data or using your activity.
  const holders = (a: Analysis) => new Map(a.advertisers.filter((r) => r.methods.length).map((r) => [stableKey(r.name), r]));
  const hE = holders(earlier);
  const hL = holders(later);
  const advertisers: ExportDiff["advertisers"] = {
    added: [...hL].filter(([k]) => !hE.has(k)).map(([, r]) => r),
    removed: [...hE].filter(([k]) => !hL.has(k)).map(([, r]) => r),
    newMethods: [...hL]
      .filter(([k]) => hE.has(k))
      .map(([k, r]) => ({ advertiser: r, methods: r.methods.filter((m) => !hE.get(k)!.methods.includes(m)) }))
      .filter((d) => d.methods.length),
  };

  // Topics.
  const tE = new Map(topics(earlier).map((n) => [n.id, n]));
  const tL = new Map(topics(later).map((n) => [n.id, n]));
  const stated = {
    added: [...tL.values()].filter((n) => isStated(n) && !(tE.get(n.id) && isStated(tE.get(n.id)!))),
    removed: [...tE.values()].filter((n) => isStated(n) && !(tL.get(n.id) && isStated(tL.get(n.id)!))),
  };
  const inferredE = [...tE.values()].filter((n) => !isStated(n));
  const inferredL = [...tL.values()].filter((n) => !isStated(n));
  const shifts: TopicShift[] = inferredL.filter((n) => tE.has(n.id) && !isStated(tE.get(n.id)!)).map((n) => ({ node: n, from: tE.get(n.id)!.score, to: n.score }));
  const inferred = {
    rising: shifts.filter((s) => s.to - s.from >= SCORE_SHIFT).sort((p, q) => q.to - q.from - (p.to - p.from)),
    falling: shifts.filter((s) => s.from - s.to >= SCORE_SHIFT).sort((p, q) => p.to - p.from - (q.to - q.from)),
    added: inferredL.filter((n) => !tE.has(n.id)).sort((p, q) => q.score - p.score),
    removed: inferredE.filter((n) => !tL.has(n.id)).sort((p, q) => q.score - p.score),
  };

  // Businesses reporting your activity elsewhere.
  const offKeys = (a: Analysis) => new Map(a.offPlatform.map((e) => [stableKey(e.name), e.name]));
  const oE = offKeys(earlier);
  const oL = offKeys(later);
  const offPlatform = { added: [...oL].filter(([k]) => !oE.has(k)).map(([, v]) => v), removed: [...oE].filter(([k]) => !oL.has(k)).map(([, v]) => v) };

  const devKey = (d: DeviceResult) => `${d.platform}|${d.label}`;
  const dE = new Set(earlier.devices.map(devKey));
  const devices = { added: later.devices.filter((d) => !dE.has(devKey(d))) };

  const same =
    !advertisers.added.length && !advertisers.removed.length && !advertisers.newMethods.length &&
    !stated.added.length && !stated.removed.length &&
    !inferred.rising.length && !inferred.falling.length && !inferred.added.length && !inferred.removed.length &&
    !offPlatform.added.length && !offPlatform.removed.length && !devices.added.length;

  return { earlier, later, caveats, advertisers, stated, inferred, offPlatform, devices, same };
}
