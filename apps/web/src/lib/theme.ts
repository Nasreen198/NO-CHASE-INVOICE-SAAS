/** Light/dark theme (design v7). Light by default; the choice is remembered in this browser only. */
export type Theme = "light" | "dark";
const KEY = "nochase-theme";

export function storedTheme(): Theme {
  try {
    return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export const THEME_EVENT = "nochase:theme";

export function applyTheme(t: Theme, remember = true) {
  const changed = document.documentElement.dataset.theme !== t;
  document.documentElement.dataset.theme = t;
  if (changed) window.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: t }));
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#0b1020" : "#f6f5f0");
  if (remember) {
    try { localStorage.setItem(KEY, t); } catch { /* private window: still works for this visit */ }
  }
}
