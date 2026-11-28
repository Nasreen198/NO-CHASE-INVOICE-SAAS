/**
 * M7-T18: end-to-end browser tests (S1–S4) at 1440 px and 375 px, in Microsoft Edge (installed on Windows, so no
 * browser download). They start the local API (apps/api/.env: the TEST project) and the web app (apps/web/.env.local:
 * the TEST project), and use a new synthetic user and business each run. Nothing is sent: a new business has sending off.
 * Run: npx playwright test   (from apps/web)
 */
import { defineConfig } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Refuse to run unless the local API and web app both point at the TEST project (audit W18).
const read = (f: string) => Object.fromEntries(readFileSync(resolve(import.meta.dirname, f), "utf8").split(/\r?\n/)
  .filter((l) => l.includes("=") && !l.trim().startsWith("#")).map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]));
const testRef = read("../api/.env.test").TEST_PROJECT_REF ?? "";
const api = read("../api/.env");
const web = read(".env.local");
if (!testRef || !api.DATABASE_URL?.includes(testRef) || !api.SUPABASE_URL?.includes(testRef) || !web.VITE_SUPABASE_URL?.includes(testRef)) {
  throw new Error("The e2e tests run only against the TEST project: apps/api/.env and apps/web/.env.local must point at TEST_PROJECT_REF");
}

export default defineConfig({
  testDir: "./e2e",
  timeout: 180_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:5173", channel: "msedge", locale: "en-US", timezoneId: "Asia/Kolkata", trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop-1440", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone-375", use: { viewport: { width: 375, height: 812 }, isMobile: false } },
  ],
  webServer: [
    { command: "npm run dev:api", cwd: "../..", url: "http://127.0.0.1:8787/health", reuseExistingServer: true, timeout: 120_000 },
    { command: "npm run dev -- --host 127.0.0.1 --port 5173 --strictPort", url: "http://127.0.0.1:5173", reuseExistingServer: true, timeout: 120_000 },
  ],
});
