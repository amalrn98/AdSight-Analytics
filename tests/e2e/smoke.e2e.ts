import { existsSync, readFileSync } from "node:fs";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright-core";
import { BlobWriter, TextReader, ZipWriter } from "@zip.js/zip.js";
import { syntheticExport } from "../fixtures/build";
// @ts-expect-error plain ESM script without type declarations
import { start } from "../../scripts/serve.mjs";

/** A Chromium binary: CHROME_PATH, the one bundled with this machine's Playwright, or a system Chrome. */
function chromePath(): string | undefined {
  const candidates = [process.env.CHROME_PATH, "/opt/pw-browsers/chromium-1243/chrome-linux/chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"];
  return candidates.find((p) => p && existsSync(p));
}

async function exportZip(): Promise<Buffer> {
  const zip = new ZipWriter(new BlobWriter("application/zip"));
  for (const f of syntheticExport()) await zip.add(f.path, new TextReader(await f.text()));
  return Buffer.from(await (await zip.close()).arrayBuffer());
}

describe("built site in a browser", () => {
  let server: Server;
  let browser: Browser;
  let page: Page;
  let origin: string;
  const problems: string[] = [];
  const foreignRequests: string[] = [];

  beforeAll(async () => {
    if (!existsSync("out/index.html")) throw new Error("Run `npm run build` before the browser test.");
    server = await start(0);
    origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    browser = await chromium.launch({ executablePath: chromePath() });
    page = await browser.newPage({ acceptDownloads: true });
    page.on("console", (m) => {
      if (m.type() === "error" || /Content Security Policy/i.test(m.text())) problems.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    page.context().on("response", (r) => {
      if (r.status() >= 400) problems.push(`http ${r.status()}: ${r.url()}`);
    });
    // Workers are covered too: Playwright reports their requests on the page's context.
    page.context().on("request", (r) => {
      const u = new URL(r.url());
      if (u.origin !== origin && u.protocol !== "data:" && u.protocol !== "blob:") foreignRequests.push(r.url());
    });
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`));
    });
    await page.goto(origin);
  });

  afterAll(async () => {
    await browser?.close();
    await new Promise((ok) => server?.close(ok));
  });

  it("serves the hardened headers", async () => {
    const res = await page.request.get(origin);
    const h = res.headers();
    expect(h["content-security-policy"]).toContain("connect-src 'self'");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["cross-origin-opener-policy"]).toBe("same-origin");
    const html = await res.text();
    expect(html).toMatch(/<meta http-equiv="Content-Security-Policy" content="[^"]*script-src 'self' 'sha256-/);
  });

  it("blocks inline scripts that were not part of the build", async () => {
    const { ran, violation } = await page.evaluate(async () => {
      const blocked = new Promise<string>((ok) => document.addEventListener("securitypolicyviolation", (e) => ok(e.violatedDirective), { once: true }));
      const s = document.createElement("script");
      s.textContent = "window.__injected = true";
      document.head.appendChild(s);
      return { ran: (window as unknown as { __injected?: boolean }).__injected === true, violation: await blocked };
    });
    expect(ran).toBe(false);
    expect(violation).toMatch(/^script-src/);
    // That attempt is expected to log a violation; start the clean-run check from here.
    problems.length = 0;
  });

  it("analyses an export end to end without leaving the origin", async () => {
    await page.getByRole("checkbox").first().check();
    await page.locator('input[type="file"]').first().setInputFiles({ name: "export.zip", mimeType: "application/zip", buffer: await exportZip() });
    await page.getByRole("button", { name: /^Analyse 1 file$/ }).click();
    await page.getByRole("heading", { name: "Your targeting profile" }).waitFor({ timeout: 60_000 });
    await expect(page.getByText(/signals from/).first().textContent()).resolves.toMatch(/Instagram/);
    expect(problems).toEqual([]);
    expect(foreignRequests).toEqual([]);
  });

  it("downloads a report that cannot run scripts", async () => {
    await page.getByRole("button", { name: "Download report" }).click();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download report (HTML)" }).click()]);
    const html = readFileSync((await download.path())!, "utf8");
    expect(html).toContain(`<meta http-equiv="Content-Security-Policy" content="default-src 'none';`);
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain("Your AdSight report");
    expect(problems).toEqual([]);
    expect(foreignRequests).toEqual([]);
  });

  it("opens every results tab without errors", async () => {
    await page.getByRole("button", { name: "Close" }).click();
    for (const name of ["Take action", "Interests", "Advertisers", "Across platforms", "When", "Devices and places", "Evidence and gaps", "Overview"]) {
      await page.getByRole("tab", { name }).click();
      await page.getByRole("tabpanel").waitFor();
    }
    await page.getByRole("tab", { name: "Take action" }).click();
    await expect(page.getByRole("tabpanel").textContent()).resolves.toMatch(/letter/i);
    expect(problems).toEqual([]);
  });

  it("draws a summary card as a PNG", async () => {
    await page.getByRole("button", { name: "Share a summary card" }).click();
    const save = page.getByRole("button", { name: "Download image (PNG)" });
    await expect.poll(() => save.isEnabled()).toBe(true);
    const [download] = await Promise.all([page.waitForEvent("download"), save.click()]);
    const png = readFileSync((await download.path())!);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.length).toBeGreaterThan(10_000);
    if (process.env.CARD_SHOT) await page.locator("canvas.card-canvas").screenshot({ path: process.env.CARD_SHOT });
    await page.getByRole("button", { name: "Close" }).click();
    expect(problems).toEqual([]);
    expect(foreignRequests).toEqual([]);
  });

  it("compares two exports", async () => {
    await page.getByRole("button", { name: "Compare with another export" }).click();
    await page.locator('input[type="file"]').last().setInputFiles({ name: "export.zip", mimeType: "application/zip", buffer: await exportZip() });
    await page.getByRole("tab", { name: "Changes" }).waitFor({ timeout: 60_000 });
    await expect(page.getByRole("tabpanel").textContent()).resolves.toMatch(/Nothing AdSight tracks changed/);
    expect(problems).toEqual([]);
    expect(foreignRequests).toEqual([]);
  });
});
