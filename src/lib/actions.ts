import { COMPANY, type Company } from "./crossplatform";
import type { AdvertiserResult, Analysis, PlatformId, SignalKind } from "./types";
import { plural } from "./format";

export interface Action {
  id: string;
  company: Company;
  /** 1: do first (stops data flowing to advertisers), 2: review what platforms use, 3: housekeeping. */
  priority: 1 | 2 | 3;
  title: string;
  /** Why this action applies, stated only from what is in the export. */
  why: string;
  /** Where the setting is. Platforms rename menus, so these are directions, not guarantees. */
  steps: string[];
  link?: { href: string; label: string };
  /** Things to look for once there: advertiser or topic names from the export. */
  items?: string[];
  /** Offer a data request letter for these advertisers. */
  letterFor?: AdvertiserResult[];
}

// Only stable entry points. Deep links into settings change too often to rely on.
const LINK = {
  metaAccounts: { href: "https://accountscenter.facebook.com/", label: "Open Meta Accounts Center" },
  googleAdCenter: { href: "https://myadcenter.google.com/", label: "Open Google My Ad Center" },
  googleControls: { href: "https://myactivity.google.com/activitycontrols", label: "Open Google Activity controls" },
  tiktokHelp: { href: "https://support.tiktok.com/en/account-and-privacy/personalized-ads-and-data/ad-settings", label: "TikTok help: ad settings" },
  linkedinHelp: { href: "https://www.linkedin.com/help/linkedin/answer/62931", label: "LinkedIn help: ads settings" },
} as const;

const unique = (xs: string[]) => [...new Set(xs.map((x) => x.trim()).filter(Boolean))];

export function buildActions(a: Analysis): Action[] {
  const present = new Set(a.platforms.map((p) => COMPANY[p.id]));
  const of = (company: Company) => (p: PlatformId) => COMPANY[p] === company;
  const kinds = (company: Company, ...ks: SignalKind[]) =>
    Object.entries(a.signalsByPlatformKind)
      .filter(([p]) => of(company)(p as PlatformId))
      .reduce((s, [, row]) => s + ks.reduce((t, k) => t + (row?.[k] ?? 0), 0), 0);
  const offFor = (company: Company) => a.offPlatform.filter((e) => of(company)(e.platform)).map((e) => e.name);
  const statedTopics = (company: Company) =>
    Object.values(a.nodes)
      .filter((n) => (n.level === 3 || n.unmapped) && Object.entries(n.byPlatform).some(([p, c]) => of(company)(p as PlatformId) && (c?.stated ?? 0) > 0))
      .sort((x, y) => y.score - x.score);
  const out: Action[] = [];

  if (present.has("Meta")) {
    const metaAdv = a.advertisers.filter((r) => r.platforms.some(of("Meta")));
    const lists = metaAdv.filter((r) => r.methods.includes("data-file"));
    const targeting = metaAdv.filter((r) => r.methods.length > 0);
    const offMeta = unique(offFor("Meta"));

    if (lists.length)
      out.push({
        id: "meta-lists",
        company: "Meta",
        priority: 1,
        title: "Ask advertisers with a customer list to delete it",
        why: `Meta says ${plural(lists.length, "advertiser")} uploaded a customer list that includes you. Hiding their ads on Meta does not delete the list: the advertiser holds it, so the request has to go to them.`,
        steps: ["Write to each advertiser's privacy contact (usually in their privacy policy). The letter below asks for a copy of your data, its source, and deletion."],
        items: lists.map((r) => r.name),
        letterFor: lists,
      });
    if (offMeta.length)
      out.push({
        id: "meta-off",
        company: "Meta",
        priority: 1,
        title: "Disconnect activity from other apps and websites",
        why: `${plural(offMeta.length, "business", "businesses")} reported your activity on their own apps or sites to Meta.`,
        steps: ["Accounts Center", "Your information and permissions", "Your activity off Meta technologies", "Clear previous activity, then Manage future activity and choose Disconnect future activity"],
        link: LINK.metaAccounts,
        items: offMeta.slice(0, 30),
      });
    if (targeting.length)
      out.push({
        id: "meta-advertisers",
        company: "Meta",
        priority: 2,
        title: "Hide ads from advertisers using your activity",
        why: `Meta lists ${plural(targeting.length, "advertiser")} as using your activity or information to reach you.`,
        steps: ["Accounts Center", "Ad preferences", "Find the advertisers below and hide their ads"],
        link: LINK.metaAccounts,
        items: targeting.map((r) => r.name).slice(0, 40),
      });
    const topics = statedTopics("Meta");
    if (topics.length)
      out.push({
        id: "meta-topics",
        company: "Meta",
        priority: 2,
        title: "Review the ad topics Meta uses",
        why: `Meta's files name ${plural(topics.length, "topic")} it uses to reach you${topics.some((t) => t.sensitive) ? ", including sensitive ones" : ""}.`,
        steps: ["Accounts Center", "Ad preferences", "Ad topics", "Choose See less for the topics you do not want"],
        link: LINK.metaAccounts,
        items: topics.map((t) => t.name).slice(0, 40),
      });
  }

  if (present.has("Google")) {
    const activity = kinds("Google", "search", "watch", "visit");
    const adClicks = kinds("Google", "ad-click");
    out.push({
      id: "google-adcenter",
      company: "Google",
      priority: 2,
      title: "Turn off or tune personalised ads in My Ad Center",
      why: `Takeout does not include Google's ad topics, so AdSight inferred ${plural(Object.values(a.nodes).filter((n) => (n.level === 3) && n.platforms.some(of("Google"))).length, "topic")} from your Google activity instead.${adClicks ? ` Your export also records ${plural(adClicks, "ad click")}.` : ""}`,
      steps: ["My Ad Center", "Turn off Personalised ads, or remove topics and brands one at a time", "Under Sensitive, limit ads about alcohol, dating, gambling, pregnancy and parenting, and weight loss"],
      link: LINK.googleAdCenter,
    });
    if (activity)
      out.push({
        id: "google-history",
        company: "Google",
        priority: 3,
        title: "Delete or auto-delete your activity history",
        why: `Your export holds ${plural(activity, "search, watch or visit record")} that Google can use for ads.`,
        steps: ["Activity controls", "Web & App Activity and YouTube History", "Delete past activity, or turn on auto-delete (3, 18 or 36 months)"],
        link: LINK.googleControls,
      });
  }

  if (present.has("TikTok")) {
    const off = unique(offFor("TikTok"));
    if (off.length)
      out.push({
        id: "tiktok-off",
        company: "TikTok",
        priority: 1,
        title: "Clear and stop off-TikTok activity",
        why: `${plural(off.length, "app or site", "apps or sites")} shared your activity with TikTok.`,
        steps: ["In the app: Profile", "Menu", "Settings and privacy", "Ads", "Clear your off-TikTok activity and turn off its use for ads"],
        link: LINK.tiktokHelp,
        items: off.slice(0, 30),
      });
    const topics = statedTopics("TikTok");
    out.push({
      id: "tiktok-personalised",
      company: "TikTok",
      priority: 2,
      title: "Turn off personalised ads",
      why: topics.length ? `TikTok's file lists ${plural(topics.length, "ad interest")} about you.` : "TikTok uses your activity in the app to personalise ads.",
      steps: ["In the app: Profile", "Menu", "Settings and privacy", "Ads (on some versions: Privacy, Ads personalization)", "Turn off Personalized ads"],
      link: LINK.tiktokHelp,
      items: topics.map((t) => t.name).slice(0, 30),
    });
  }

  if (present.has("LinkedIn")) {
    const attrs = a.profile.filter((p) => p.platform === "linkedin").length;
    const inferences = kinds("LinkedIn", "platform-inference");
    out.push({
      id: "linkedin-data",
      company: "LinkedIn",
      priority: 2,
      title: "Limit the data LinkedIn uses for ads",
      why: `LinkedIn's files list ${plural(attrs, "targeting attribute")}${inferences ? ` and ${plural(inferences, "inference")} about you` : ""}.`,
      steps: ["Me", "Settings & Privacy", "Advertising data", "Turn off the profile data, inferences and off-LinkedIn data options you do not want used"],
      link: LINK.linkedinHelp,
    });
  }

  return out.sort((x, y) => x.priority - y.priority);
}
