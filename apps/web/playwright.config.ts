/**
 * M7-T18: end-to-end browser tests (S1–S4) at 1440 px and 375 px, in Microsoft Edge (installed on Windows, so no
 * browser download). They start the local API (apps/api/.env: the TEST project) and the web app (apps/web/.env.local:
 * the TEST project), and use a new synthetic user and business each run. Nothing is sent: a new business has sending off.
 * Run: npx playwright test   (from apps/web)
 */
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 180_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:5173", channel: "msedge", trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [
    { name: "desktop-1440", use: { viewport: { width: 1440, height: 900 } } },
    { name: "phone-375", use: { viewport: { width: 375, height: 812 }, isMobile: false } },
  ],
  webServer: [
    { command: "npm run dev:api", cwd: "../..", url: "http://127.0.0.1:8787/health", reuseExistingServer: true, timeout: 120_000 },
    { command: "npm run dev -- --host 127.0.0.1 --port 5173 --strictPort", url: "http://127.0.0.1:5173", reuseExistingServer: true, timeout: 120_000 },
  ],
});
