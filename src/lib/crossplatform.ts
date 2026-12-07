import type { AdvertiserResult, Analysis, CategoryNode, PlatformId } from "./types";

/** The company behind each platform. Facebook and Instagram are both Meta; YouTube is Google. */
export type Company = "Meta" | "Google" | "TikTok" | "LinkedIn";
export const COMPANY: Record<PlatformId, Company> = {
  facebook: "Meta",
  instagram: "Meta",
  meta: "Meta",
  google: "Google",
  youtube: "Google",
  tiktok: "TikTok",
  linkedin: "LinkedIn",
};
export const COMPANIES: Company[] = ["Meta", "Google", "TikTok", "LinkedIn"];

/** How one company knows about a topic: the platform said so, or only AdSight inferred it from activity there. */
export type Knowledge = "stated" | "inferred";

export interface SharedTopic {
  node: CategoryNode;
  by: Partial<Record<Company, { knowledge: Knowledge; count: number }>>;
  companies: Company[];
}

export interface SharedAdvertiser {
  advertiser: AdvertiserResult;
  companies: Company[];
  platforms: PlatformId[];
}

export interface CrossPlatform {
  /** Companies with any data in this analysis. */
  companies: Company[];
  topics: SharedTopic[];
  advertisers: SharedAdvertiser[];
}

const companiesOf = (platforms: PlatformId[]) => COMPANIES.filter((c) => platforms.some((p) => COMPANY[p] === c));

/**
 * Topics and advertisers that appear in the data of more than one company (or, for advertisers,
 * more than one platform). Each company's evidence is counted separately: appearing in two exports
 * means each company has its own signal, not that they shared data with each other.
 */
export function crossPlatform(a: Analysis): CrossPlatform {
  const companies = companiesOf(a.platforms.map((p) => p.id));

  const topics: SharedTopic[] = [];
  for (const node of Object.values(a.nodes)) {
    if (!(node.level === 3 || node.unmapped)) continue;
    const by: SharedTopic["by"] = {};
    for (const [p, c] of Object.entries(node.byPlatform) as [PlatformId, { count: number; stated: number }][]) {
      const co = COMPANY[p];
      const cur = (by[co] ??= { knowledge: "inferred", count: 0 });
      cur.count += c.count;
      if (c.stated > 0) cur.knowledge = "stated";
    }
    const cs = COMPANIES.filter((c) => by[c]);
    if (cs.length >= 2) topics.push({ node, by, companies: cs });
  }
  topics.sort((x, y) => y.companies.length - x.companies.length || y.node.score - x.node.score);

  const advertisers: SharedAdvertiser[] = a.advertisers
    .filter((r) => r.platforms.length >= 2)
    .map((r) => ({ advertiser: r, companies: companiesOf(r.platforms), platforms: r.platforms }))
    .sort((x, y) => y.companies.length - x.companies.length || y.platforms.length - x.platforms.length || y.advertiser.methods.length - x.advertiser.methods.length);

  return { companies, topics, advertisers };
}
