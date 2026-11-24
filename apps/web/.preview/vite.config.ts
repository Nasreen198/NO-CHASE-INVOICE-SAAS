// Local design preview with synthetic data (no sign-in, no network). Run: npx vite --config .preview/vite.config.ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
export default defineConfig({
  root: here("."),
  publicDir: here("../public"),
  plugins: [react(), tailwindcss()],
  resolve: { alias: [
    { find: /^\.\.\/lib\/api$/, replacement: here("./mock-api.ts") },
    { find: /^\.\.\/auth\/AuthProvider$/, replacement: here("./mock-auth.tsx") },
  ] },
  server: { host: "127.0.0.1", port: 5180, fs: { allow: [here("..")] } },
});
