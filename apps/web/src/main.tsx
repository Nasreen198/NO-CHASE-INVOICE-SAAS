import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { App } from "./App";
import { applyTheme, storedTheme } from "./lib/theme";

// Also applied here, so the sign-in page follows the remembered theme even if theme-init.js didn't run.
applyTheme(storedTheme(), false);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
