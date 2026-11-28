import { defineConfig, loadEnv } from "vite";
import { defineConfig as defineTestConfig, mergeConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig(({ command, mode }) => {
  // A production build must never silently fall back to localhost or a fake key (audit V1-20).
  if (command === "build" && mode === "production") {
    const env = { ...loadEnv(mode, process.cwd(), "VITE_"), ...process.env };
    const missing = ["VITE_SUPABASE_URL", "VITE_SUPABASE_ANON_KEY", "VITE_API_URL"].filter((k) => !env[k]);
    if (missing.length) throw new Error(`Production build needs: ${missing.join(", ")}`);
    if (String(env.VITE_SUPABASE_ANON_KEY).startsWith("sb_secret_")) {
      throw new Error("VITE_SUPABASE_ANON_KEY is a SECRET key. Use the publishable key (sb_publishable_...).");
    }
  }
  return mergeConfig(
    { plugins: [react(), tailwindcss()], server: { host: "127.0.0.1", port: 5173 } },
    defineTestConfig({ test: { environment: "jsdom", setupFiles: ["./src/test/setup.ts"], include: ["src/**/*.test.{ts,tsx}"] } }), // e2e/ is Playwright
  );
});
