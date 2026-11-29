/** Sidebar folded to icons only (D58). Remembered in this browser; other parts of the page hear about changes. */
const KEY = "nochase-nav-folded";
export const NAV_EVENT = "nochase:nav";

export function navFolded(): boolean {
  try { return localStorage.getItem(KEY) === "1"; } catch { return false; }
}

export function setNavFolded(folded: boolean) {
  try { localStorage.setItem(KEY, folded ? "1" : "0"); } catch { /* private window: works for this visit */ }
  window.dispatchEvent(new CustomEvent(NAV_EVENT, { detail: folded }));
}
