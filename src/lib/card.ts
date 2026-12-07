import type { Analysis } from "./types";
import { COMPANIES, COMPANY, type Company } from "./crossplatform";

/**
 * What goes on the shareable summary card. Built only from broad, non-sensitive
 * categories and counts: no advertiser names, no search or video text, no places.
 */
export interface CardData {
  companies: Company[];
  /** Advertisers that uploaded or matched data about you (not just "listed"). */
  advertisersHolding: number;
  /** Topics the platforms named themselves. */
  statedTopics: number;
  /** Topics AdSight inferred from activity. */
  inferredTopics: number;
  adsSeen: number;
  topCategories: { name: string; score: number; origin: "stated" | "inferred" }[];
  span: { first?: number; last?: number };
}

export const CARD_TOP = 5;

/** Expects the sensitive-free analysis (`AnalysisPair.safe`), and filters sensitive and unmapped nodes again anyway. */
export function cardData(a: Analysis): CardData {
  const nodes = Object.values(a.nodes).filter((n) => !n.sensitive && !n.unmapped);
  const leaves = nodes.filter((n) => n.children.length === 0);
  const topCategories = nodes
    .filter((n) => n.level === 1 && n.score > 0)
    .sort((x, y) => y.score - x.score || x.name.localeCompare(y.name))
    .slice(0, CARD_TOP)
    .map((n) => ({ name: n.name, score: n.score, origin: n.origin }));
  return {
    companies: COMPANIES.filter((c) => a.platforms.some((p) => COMPANY[p.id] === c)),
    advertisersHolding: a.advertisers.filter((r) => r.methods.length > 0).length,
    statedTopics: leaves.filter((n) => n.origin === "stated").length,
    inferredTopics: leaves.filter((n) => n.origin === "inferred").length,
    adsSeen: a.advertisers.reduce((s, r) => s + r.impressions, 0),
    topCategories,
    span: { ...a.span },
  };
}

const W = 1200;
const H = 630;
const C = {
  paper: "#f2f4f0",
  ink: "#17262b",
  ink2: "#4b5d62",
  rule: "#cbd3cf",
  stated: "#2742e6",
  inferred: "#b86e00",
};
const HEAD = '"Bricolage Grotesque Variable", "Bricolage Grotesque", system-ui, sans-serif';
const BODY = '"Instrument Sans Variable", "Instrument Sans", system-ui, sans-serif';

export const CARD_SIZE = { width: W, height: H };

/** Make sure the site fonts are ready before drawing, or the canvas falls back to system fonts. */
export async function loadCardFonts(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  await Promise.all([
    document.fonts.load(`800 64px ${HEAD}`),
    document.fonts.load(`600 24px ${BODY}`),
    document.fonts.load(`400 24px ${BODY}`),
  ]).catch(() => undefined);
}

const fmtNum = (n: number) => n.toLocaleString("en-GB");
const fmtMonth = (t: number) => new Date(t).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

/** Shorten text with an ellipsis until it fits the width. */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > max) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

export function drawCard(ctx: CanvasRenderingContext2D, d: CardData, opts: { showTopics: boolean }): void {
  ctx.save();
  ctx.fillStyle = C.paper;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = C.ink;
  ctx.fillRect(0, 0, W, 10);
  ctx.textBaseline = "alphabetic";

  const L = 64;
  ctx.fillStyle = C.ink2;
  ctx.font = `600 22px ${BODY}`;
  ctx.fillText("ADSIGHT", L, 66);

  ctx.fillStyle = C.ink;
  ctx.font = `800 54px ${HEAD}`;
  ctx.fillText("What ad platforms know about me", L, 134);

  ctx.fillStyle = C.ink2;
  ctx.font = `400 24px ${BODY}`;
  const range = d.span.first && d.span.last ? `, ${fmtMonth(d.span.first)} to ${fmtMonth(d.span.last)}` : "";
  ctx.fillText(fit(ctx, `From my own data exports: ${d.companies.join(", ") || "no platforms"}${range}`, W - 2 * L), L, 174);

  // Numbers
  const stats: [number, string][] = [
    [d.advertisersHolding, d.advertisersHolding === 1 ? "advertiser holds my data" : "advertisers hold my data"],
    [d.statedTopics, d.statedTopics === 1 ? "topic the platforms named" : "topics the platforms named"],
    [d.inferredTopics, d.inferredTopics === 1 ? "topic my activity suggests" : "topics my activity suggests"],
  ];
  const colW = opts.showTopics ? 340 : (W - 2 * L) / 3;
  stats.forEach(([n, label], i) => {
    const x = L;
    const y = opts.showTopics ? 272 + i * 104 : 330;
    const xx = opts.showTopics ? x : L + i * colW;
    ctx.fillStyle = i === 0 ? C.ink : i === 1 ? C.stated : C.inferred;
    ctx.font = `800 64px ${HEAD}`;
    ctx.fillText(fmtNum(n), xx, y);
    ctx.fillStyle = C.ink2;
    ctx.font = `400 21px ${BODY}`;
    ctx.fillText(fit(ctx, label, colW - 20), xx, y + 32);
  });

  if (opts.showTopics && d.topCategories.length) {
    const x0 = 440;
    const nameW = 250;
    const barMax = W - L - x0 - nameW - 10;
    ctx.fillStyle = C.ink;
    ctx.font = `600 22px ${BODY}`;
    ctx.fillText("Strongest areas", x0, 222);
    ctx.fillStyle = C.rule;
    ctx.fillRect(x0, 236, W - L - x0, 2);
    d.topCategories.forEach((t, i) => {
      const y = 282 + i * 50;
      ctx.fillStyle = C.ink;
      ctx.font = `600 24px ${BODY}`;
      ctx.fillText(fit(ctx, t.name, nameW - 10), x0, y);
      ctx.fillStyle = t.origin === "stated" ? C.stated : C.inferred;
      const w = Math.max(6, Math.round(barMax * Math.min(1, t.score)));
      ctx.fillRect(x0 + nameW, y - 20, w, 22);
    });
    // Legend
    const ly = 282 + CARD_TOP * 50 + 4;
    ctx.font = `400 18px ${BODY}`;
    let lx = x0;
    for (const [color, label] of [[C.stated, "named by a platform"], [C.inferred, "inferred from activity"]] as const) {
      ctx.fillStyle = color;
      ctx.fillRect(lx, ly - 13, 14, 14);
      ctx.fillStyle = C.ink2;
      ctx.fillText(label, lx + 22, ly);
      lx += 22 + ctx.measureText(label).width + 28;
    }
  }

  ctx.fillStyle = C.rule;
  ctx.fillRect(L, H - 74, W - 2 * L, 2);
  ctx.fillStyle = C.ink2;
  ctx.font = `400 19px ${BODY}`;
  ctx.fillText("Analysed in my browser with AdSight. Nothing was uploaded. Sensitive topics left out.", L, H - 38);
  ctx.restore();
}
