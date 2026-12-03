/** Light/dark theme. Dark midnight by default (D77, Nasreen 2026-12-04); the choice is remembered in this browser only. */
export type Theme = "light" | "dark";
const KEY = "nochase-theme";

export function storedTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export const THEME_EVENT = "nochase:theme";

export function applyTheme(t: Theme, remember = true) {
  const changed = document.documentElement.dataset.theme !== t;
  document.documentElement.dataset.theme = t;
  if (changed) window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: t }));
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#121a2c" : "#f6f5f0");
  if (remember) {
    try { localStorage.setItem(KEY, t); } catch { /* private window: still works for this visit */ }
  }
}
