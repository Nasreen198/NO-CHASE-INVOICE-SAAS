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

export function applyTheme(t: Theme, remember = true) {
  document.documentElement.dataset.theme = t;
  if (remember) {
    try { localStorage.setItem(KEY, t); } catch { /* private window: still works for this visit */ }
  }
}
