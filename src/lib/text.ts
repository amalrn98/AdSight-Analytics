/** Shared text helpers. Nothing here touches the network or storage. */
import { LIMITS } from "./limits";

/** Meta writes UTF-8 bytes as separate \u00XX escapes. Undo that, strictly. */
export function fixMojibake(s: string): string {
  if (!/[\u0080-\u00ff]/.test(s)) return s;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0xff) return s;
  try {
    const bytes = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return s;
  }
}

/** Strip C0/C1 control characters and Unicode bidi overrides; collapse line breaks to single spaces. */
export function stripControlChars(s: string): string {
  return s
    .replace(/[\r\n\t]+/g, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "")
    .trim();
}

export function fixMojibakeDeep<T>(v: T, depth = 0): T {
  if (depth > LIMITS.maxJsonDepth) return v;
  if (typeof v === "string") return fixMojibake(v) as unknown as T;
  if (Array.isArray(v)) return v.map((item) => fixMojibakeDeep(item, depth + 1)) as unknown as T;
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    // defineProperty, not assignment: a "__proto__" key in the file must stay a plain key
    // instead of replacing this object's prototype.
    for (const [k, val] of Object.entries(v as Record<string, unknown>))
      Object.defineProperty(out, fixMojibake(k), { value: fixMojibakeDeep(val, depth + 1), enumerable: true, writable: true, configurable: true });
    return out as T;
  }
  return v;
}

export function normalize(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim();
}

/** Stable lookup key that falls back to lowercased trimmed text for non-Latin names. */
export function stableKey(s: string): string {
  return normalize(s) || s.trim().toLowerCase();
}

export function normKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** Normalised seconds or milliseconds to ms. Returns undefined for junk. */
export function toMs(v: unknown): number | undefined {
  if (v == null || v === "") return undefined;
  if (typeof v === "number") {
    if (!Number.isFinite(v) || v <= 0) return undefined;
    if (v < 1e11) return v * 1000;
    if (v > 1e14) return Math.round(v / 1000); // microseconds
    return v;
  }
  if (typeof v === "string") {
    const t = v.trim();
    if (/^\d{9,16}$/.test(t)) return toMs(Number(t));
    let s = t.replace(/\//g, "-");
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) s = s.replace(" ", "T") + "Z";
    s = s.replace(/ UTC$/, "Z").replace(/Z+$/, "Z");
    const ms = Date.parse(s);
    return Number.isFinite(ms) && ms > 0 ? ms : undefined;
  }
  return undefined;
}

export function isUrl(s: string): boolean {
  return /^https?:\/\//i.test(s.trim());
}

export function domainOf(url: string): string | undefined {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return undefined;
  }
}

let counter = 0;
export function uid(prefix = "s"): string {
  counter += 1;
  return `${prefix}${counter.toString(36)}`;
}

/** Iterative depth-first walk over parsed JSON with depth bound so crafted nesting cannot overflow the stack. */
export function walk(root: unknown, cb: (n: unknown, key: string | undefined, parent: unknown) => void, key?: string, parent?: unknown): void {
  const stack: { node: unknown; key: string | undefined; parent: unknown; depth: number }[] = [{ node: root, key, parent, depth: 0 }];
  while (stack.length) {
    const cur = stack.pop()!;
    cb(cur.node, cur.key, cur.parent);
    if (cur.depth >= LIMITS.maxJsonDepth) continue;
    if (Array.isArray(cur.node)) {
      for (let i = cur.node.length - 1; i >= 0; i--) stack.push({ node: cur.node[i], key: cur.key, parent: cur.node, depth: cur.depth + 1 });
    } else if (cur.node && typeof cur.node === "object") {
      const entries = Object.entries(cur.node as Record<string, unknown>);
      for (let i = entries.length - 1; i >= 0; i--) stack.push({ node: entries[i][1], key: entries[i][0], parent: cur.node, depth: cur.depth + 1 });
    }
  }
}

export function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

/** Case-insensitive, punctuation-insensitive property read. */
export function prop(o: Record<string, unknown>, ...names: string[]): unknown {
  const want = names.map(normKey);
  for (const k of Object.keys(o)) if (want.includes(normKey(k))) return o[k];
  return undefined;
}

export function str(v: unknown): string | undefined {
  if (typeof v === "string") {
    const t = v.trim();
    return t ? t : undefined;
  }
  if (typeof v === "number") return String(v);
  return undefined;
}

/** All meaningful string leaves under a node, skipping urls and noise keys. Bounded by maxJsonDepth. */
export function collectStrings(node: unknown, skipKeys: string[] = ["href", "uri", "url", "timestamp", "fbid", "id", "media"]): string[] {
  const out: string[] = [];
  const skip = new Set(skipKeys.map(normKey));
  const stack: { n: unknown; k?: string; depth: number }[] = [{ n: node, depth: 0 }];
  while (stack.length) {
    const { n, k, depth } = stack.pop()!;
    if (typeof n === "string") {
      const t = n.trim();
      if (t && !isUrl(t) && !/^\d+$/.test(t) && !(k && skip.has(normKey(k)))) out.push(t);
    } else if (depth < LIMITS.maxJsonDepth) {
      if (Array.isArray(n)) {
        for (let i = n.length - 1; i >= 0; i--) stack.push({ n: n[i], k, depth: depth + 1 });
      } else if (isObj(n)) {
        const entries = Object.entries(n);
        for (let i = entries.length - 1; i >= 0; i--) {
          const [kk, v] = entries[i];
          if (!skip.has(normKey(kk))) stack.push({ n: v, k: kk, depth: depth + 1 });
        }
      }
    }
  }
  return out;
}

/* ------------------------------ user agent parsing ------------------------------ */

export interface UA {
  label: string;
  os?: string;
  kind: "phone" | "tablet" | "computer" | "unknown";
}

/**
 * The device model in an Android user agent: the segment before " Build/", or else the one after "Android ...;".
 * Done with indexOf rather than a regex, because the equivalent regex backtracks badly on long input.
 */
function androidModel(s: string): string | undefined {
  const build = s.search(/\sBuild\//);
  if (build >= 0) {
    const start = s.lastIndexOf(";", build) + 1;
    const seg = s.slice(start, build).trim();
    if (start > 0 && seg && !/[()]/.test(seg)) return seg;
  }
  const at = s.indexOf("Android");
  if (at < 0) return undefined;
  const semi = s.indexOf(";", at);
  if (semi < 0) return undefined;
  const rest = s.slice(semi + 1);
  const end = rest.search(/[;)]/);
  const seg = (end < 0 ? rest : rest.slice(0, end)).trim();
  return seg || undefined;
}

export function parseUserAgent(ua: string): UA {
  // Real user agents are a few hundred characters. Capping the length keeps the regexes below linear in practice.
  const s = (ua || "").slice(0, LIMITS.maxUserAgentChars);
  let os: string | undefined;
  let kind: UA["kind"] = "unknown";
  let device = "";
  if (/iPhone/i.test(s)) { os = "iOS"; kind = "phone"; device = "iPhone"; }
  else if (/iPad/i.test(s)) { os = "iPadOS"; kind = "tablet"; device = "iPad"; }
  else if (/Android/i.test(s)) {
    os = "Android";
    kind = /Mobile/i.test(s) ? "phone" : "tablet";
    const model = androidModel(s);
    device = model && !/^(wv|U|en|Linux)/i.test(model) ? model : "Android device";
  } else if (/Windows/i.test(s)) { os = "Windows"; kind = "computer"; device = "Windows computer"; }
  else if (/Macintosh|Mac OS X/i.test(s)) { os = "macOS"; kind = "computer"; device = "Mac"; }
  else if (/CrOS/i.test(s)) { os = "ChromeOS"; kind = "computer"; device = "Chromebook"; }
  else if (/Linux|X11/i.test(s)) { os = "Linux"; kind = "computer"; device = "Linux computer"; }
  let app = "";
  if (/Instagram/i.test(s)) app = "Instagram app";
  else if (/FBAN|FBAV|FB_IAB/i.test(s)) app = "Facebook app";
  else if (/musical_ly|TikTok|BytedanceWebview/i.test(s)) app = "TikTok app";
  else if (/LinkedInApp/i.test(s)) app = "LinkedIn app";
  else if (/Edg\//i.test(s)) app = "Edge";
  else if (/OPR\//i.test(s)) app = "Opera";
  else if (/Firefox|FxiOS/i.test(s)) app = "Firefox";
  else if (/Chrome|CriOS/i.test(s)) app = "Chrome";
  else if (/Safari/i.test(s)) app = "Safari";
  if (!device) return { label: s.slice(0, 60) || "Unknown device", kind };
  return { label: app ? `${device} (${app})` : device, os, kind };
}
