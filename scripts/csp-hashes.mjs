// Post-build step: give every exported page a hash-based script policy.
//
// Next.js inlines a few bootstrap scripts into each static page, so the site-wide header in vercel.json
// has to allow 'unsafe-inline' for scripts. This step hashes the inline scripts of each built page and adds
// a <meta> Content-Security-Policy that allows exactly those scripts and same-origin files. Browsers enforce
// the header and the meta policy together, so any inline script that was not in the build is blocked.
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const OUT = path.resolve(process.argv[2] ?? "out");
const INLINE = /<script(?![^>]*\ssrc=)([^>]*)>([\s\S]*?)<\/script>/gi;

async function* htmlFiles(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* htmlFiles(p);
    else if (e.name.endsWith(".html")) yield p;
  }
}

/** Policy for one page. Directives that a <meta> policy ignores (frame-ancestors, sandbox, report-uri) stay in the header. */
export function policyFor(hashes) {
  return [
    "default-src 'self'",
    `script-src 'self' ${hashes.map((h) => `'${h}'`).join(" ")}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

let pages = 0;
for await (const file of htmlFiles(OUT)) {
  let html = await readFile(file, "utf8");
  if (html.includes('http-equiv="Content-Security-Policy"')) throw new Error(`${file} already has a CSP meta tag; run this once per build.`);
  const hashes = new Set();
  for (const m of html.matchAll(INLINE)) {
    if (/\stype=["']?application\/(ld\+)?json/i.test(m[1])) continue; // data blocks never execute
    hashes.add(`sha256-${createHash("sha256").update(m[2], "utf8").digest("base64")}`);
  }
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policyFor([...hashes])}"/>`;
  // The policy only covers scripts that come after it, so it goes straight after <meta charset> and before any script.
  const at = html.search(/<meta charSet="utf-8"\/>|<meta charset="utf-8">/i);
  if (at < 0) throw new Error(`${file}: no <meta charset> to anchor the policy after.`);
  const end = html.indexOf(">", at) + 1;
  if (html.slice(0, end).includes("<script")) throw new Error(`${file}: a script comes before <meta charset>.`);
  html = html.slice(0, end) + meta + html.slice(end);
  await writeFile(file, html);
  pages += 1;
  console.log(`csp: ${path.relative(OUT, file)} (${hashes.size} inline script${hashes.size === 1 ? "" : "s"})`);
}
if (!pages) throw new Error(`No HTML pages found in ${OUT}. Run next build first.`);
