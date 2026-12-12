import { LIMITS } from "./limits";
import { stripControlChars } from "./text";
import type { AdvertiserMethod } from "./types";

export type Law = "gdpr" | "uk-gdpr" | "ccpa";
export type RequestKind = "access" | "delete" | "both";

export const LAW_LABEL: Record<Law, string> = {
  gdpr: "EU GDPR",
  "uk-gdpr": "UK GDPR",
  ccpa: "California (CCPA/CPRA)",
};
export const KIND_LABEL: Record<RequestKind, string> = {
  access: "Copy of my data",
  delete: "Delete my data and stop marketing",
  both: "Both",
};

export interface LetterInput {
  law: Law;
  kind: RequestKind;
  advertiser: string;
  /** Where the export lists them, e.g. "Instagram". */
  platforms: string[];
  methods: AdvertiserMethod[];
  name?: string;
  email?: string;
  date: Date;
}

const HOW: Record<AdvertiserMethod, string> = {
  "data-file": "uploaded a customer list that includes me",
  remarketing: "added me to a remarketing audience",
  "in-person": "reported an in-person store visit linked to me",
  listed: "used my activity or information to show me ads",
};

const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
const cleanField = (s: string | undefined) => stripControlChars(s ?? "").slice(0, LIMITS.maxLetterFieldChars);

/** A plain-text data request. A template the user reviews and sends themselves; nothing is sent from AdSight. */
export function buildLetter(i: LetterInput): { subject: string; body: string } {
  const access = i.kind !== "delete";
  const del = i.kind !== "access";
  const advertiser = cleanField(i.advertiser) || "the advertiser";
  const platforms = i.platforms.map((p) => cleanField(p)).filter(Boolean);
  const how = list(i.methods.map((m) => HOW[m]));
  const where = list(platforms);
  const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "long" }).format(i.date);
  const context = `My ${where} data export lists ${advertiser} as an advertiser that ${how || HOW.listed}.`;
  const sign = ["", "Yours faithfully,", "", cleanField(i.name) || "[Your name]", cleanField(i.email) || "[The email address or phone number your records might use]"];

  if (i.law === "ccpa") {
    const subject = `Consumer request under the CCPA: ${[access && "right to know", del && "right to delete and opt out"].filter(Boolean).join(", ")}`;
    const body = [
      date,
      "",
      `To the privacy team at ${advertiser},`,
      "",
      `${context} I am a California resident making this request under the California Consumer Privacy Act, as amended by the California Privacy Rights Act (Cal. Civ. Code § 1798.100 et seq.).`,
      ...(access
        ? ["", "Right to know (§ 1798.110): please tell me the categories of personal information you have collected about me, the categories of sources, the business or commercial purpose for collecting, selling or sharing it, the categories of third parties you disclose it to, and the specific pieces of personal information you hold about me."]
        : []),
      ...(del
        ? [
            "",
            "Right to delete (§ 1798.105): please delete the personal information you have collected about me, including any customer lists or audiences you uploaded to advertising platforms, and tell your service providers and contractors to do the same.",
            "",
            "Right to opt out (§ 1798.120): I opt out of the sale and sharing of my personal information, including sharing for cross-context behavioural advertising.",
          ]
        : []),
      "",
      "Please respond within 45 days of receiving this request, as § 1798.130 requires. Please use the details below to find my records and ask only for what you need to verify my identity.",
      ...sign,
    ].join("\n");
    return { subject, body };
  }

  const uk = i.law === "uk-gdpr";
  const reg = uk ? "the UK General Data Protection Regulation (UK GDPR) and the Data Protection Act 2018" : "the General Data Protection Regulation (GDPR)";
  const subject = `Data subject request: ${[access && "access (Article 15)", del && "erasure (Article 17) and objection (Article 21)"].filter(Boolean).join(", ")}`;
  const body = [
    date,
    "",
    `To the Data Protection Officer at ${advertiser},`,
    "",
    `${context} I am making this request under ${reg}.`,
    ...(access
      ? [
          "",
          "Access (Article 15): please confirm whether you process personal data about me and, if you do, send me a copy of it together with the purposes of the processing, the categories of data, the recipients (including any advertising platforms you shared it with), how long you will keep it, and, under Article 15(1)(g), where you got it if you did not collect it from me.",
        ]
      : []),
    ...(del
      ? [
          "",
          "Objection (Article 21(2)): I object to the processing of my personal data for direct marketing, including profiling for that purpose. Under Article 21(3) you must then stop processing it for direct marketing.",
          "",
          "Erasure (Article 17): please erase the personal data you hold about me, including any customer lists or audiences uploaded to advertising platforms, and tell any recipients of the erasure as Article 19 requires.",
        ]
      : []),
    "",
    `Please respond without undue delay and within one month of receiving this request, as Article 12(3) requires. If you do not, I may complain to ${uk ? "the Information Commissioner's Office" : "my data protection supervisory authority"}. Please use the details below to find my records and ask only for what you need to confirm my identity.`,
    ...sign,
  ].join("\n");
  return { subject, body };
}
