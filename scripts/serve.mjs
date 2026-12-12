// Serve the static export locally with the same security headers as production (read from vercel.json).
// Used by `npm start` and the browser smoke test. Not a production server.
import { createServer } from "node:http";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const OUT = path.join(ROOT, "out");
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".map": "application/json",
};

const vercel = JSON.parse(await readFile(path.join(ROOT, "vercel.json"), "utf8"));
const headerRules = (vercel.headers ?? []).map((r) => ({ re: new RegExp(`^${r.source}$`), headers: r.headers }));

export async function resolveStaticFile(urlPath, outDir = OUT) {
  if (typeof urlPath !== "string" || urlPath.includes("\0")) return undefined;
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return undefined; // malformed escape: treat as not found
  }
  if (decoded.includes("\0")) return undefined;
  let baseReal;
  try {
    baseReal = await realpath(outDir);
  } catch {
    return undefined;
  }
  const clean = path.normalize(decoded).replace(/^(\.\.[/\\])+/, "");
  const candidates = clean.endsWith("/") ? [path.join(clean, "index.html")] : [clean, `${clean}.html`, path.join(clean, "index.html")];
  for (const c of candidates) {
    const full = path.resolve(outDir, "." + path.sep + c.replace(/^[/\\]+/, ""));
    if (!full.startsWith(path.resolve(outDir) + path.sep)) continue;
    try {
      const real = await realpath(full);
      if (!real.startsWith(baseReal + path.sep)) continue;
      if ((await stat(real)).isFile()) return real;
    } catch {}
  }
  return undefined;
}

export function start(port = Number(process.env.PORT ?? 3000)) {
  const server = createServer(async (req, res) => {
    let url;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" }).end("Bad Request");
      return;
    }
    for (const rule of headerRules) if (rule.re.test(url.pathname)) for (const h of rule.headers) res.setHeader(h.key, h.value);
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    const resolved = await resolveStaticFile(url.pathname);
    const file = resolved ?? path.join(OUT, "404.html");
    const status = !resolved && url.pathname !== "/404" ? 404 : 200;
    try {
      const body = await readFile(file);
      res.writeHead(status, {
        "Content-Type": TYPES[path.extname(file)] ?? "application/octet-stream",
        "Content-Length": body.byteLength,
      });
      res.end(req.method === "HEAD" ? undefined : body);
    } catch {
      res.writeHead(404).end();
    }
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 30_000;
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok(server)));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const server = await start();
  console.log(`Serving out/ at http://127.0.0.1:${server.address().port}`);
}
