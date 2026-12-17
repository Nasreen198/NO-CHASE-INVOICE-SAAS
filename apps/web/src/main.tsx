import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { applyTheme, storedTheme } from "./lib/theme";

// Also applied here, so the sign-in page follows the remembered theme even if theme-init.js didn't run.
applyTheme(storedTheme(), false);

// The font is added after the page starts, so a slow font server never holds up the first paint.
const font = document.createElement("link");
font.rel = "stylesheet";
font.href = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap";
document.head.append(font);

// After a new release, a tab left open can ask for a page file that no longer exists: reload once to get the new version.
window.addEventListener("vite:preloadError", (e) => {
  try {
    if (Date.now() - Number(sessionStorage.getItem("nochase-reloaded") ?? 0) < 60_000) return;
    sessionStorage.setItem("nochase-reloaded", String(Date.now()));
  } catch { return; }
  e.preventDefault();
  window.location.reload();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
