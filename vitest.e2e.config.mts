import { defineConfig } from "vitest/config";
import path from "node:path";

// Browser smoke test against the built site. Run `npm run build` first, then `npm run e2e`.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: { include: ["tests/e2e/**/*.e2e.ts"], environment: "node", testTimeout: 120_000, hookTimeout: 60_000 },
});
