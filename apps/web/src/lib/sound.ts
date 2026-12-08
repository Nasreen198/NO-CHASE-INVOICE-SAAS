/**
 * Notification sound (2026-12-08): a short, quiet two-note chime made in the browser with Web Audio. There's no audio
 * file and no new origin, so it fits the page's CSP. The setting is kept in this browser, like the theme.
 *
 * Browsers only let a page play sound after the person has clicked or typed on it, so nothing plays before that: the
 * first click or key press "unlocks" the sound, and until then a chime is skipped (never queued for later).
 */
const KEY = "nochase-sound";
const SEEN_KEY = "nochase-notified";
export const SOUND_EVENT = "nochase:sound";
/** At most one chime in this many milliseconds, however many things arrive together. */
const GAP_MS = 5000;

/** On unless the person turned it off in Settings > Appearance. */
export function soundOn(): boolean {
  try { return localStorage.getItem(KEY) !== "off"; } catch { return true; }
}
export function setSoundOn(on: boolean) {
  try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* private window: works for this visit */ }
  window.dispatchEvent(new CustomEvent(SOUND_EVENT, { detail: on }));
}

type Ctx = AudioContext;
let ctx: Ctx | null = null;
let lastChime = 0;

function audioClass(): (new () => Ctx) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { AudioContext?: new () => Ctx; webkitAudioContext?: new () => Ctx };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/** Makes (or wakes) the audio context. Only works from a click or key press, as browsers require. */
async function wake(): Promise<Ctx | null> {
  const A = audioClass();
  if (!A) return null;
  try {
    ctx ??= new A();
    if (ctx.state === "suspended") await ctx.resume();
    return ctx;
  } catch { return null; }
}

let listening = false;
/** Called once by the app: the first click or key press on the page lets later chimes play. */
export function unlockOnFirstGesture() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  const go = () => {
    if (!soundOn()) return; // nothing to unlock for; try again on the next gesture
    void wake().then((c) => { if (c?.state === "running") { window.removeEventListener("pointerdown", go, true); window.removeEventListener("keydown", go, true); } });
  };
  window.addEventListener("pointerdown", go, true);
  window.addEventListener("keydown", go, true);
}

/** Two soft sine notes, about 0.35 s in all. */
function play(c: Ctx) {
  const t = c.currentTime + 0.01;
  for (const [freq, at] of [[880, 0], [1318.5, 0.12]] as const) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t + at);
    gain.gain.exponentialRampToValueAtTime(0.07, t + at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.22);
    osc.connect(gain).connect(c.destination);
    osc.start(t + at);
    osc.stop(t + at + 0.25);
  }
}

/**
 * A chime for something new. Skipped when the sound is off, when the page hasn't been clicked or typed on yet, when the
 * tab is in the background, or when one played in the last few seconds. Returns whether it played.
 */
export function chime(): boolean {
  if (!soundOn() || !ctx || ctx.state !== "running") return false;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return false;
  const now = Date.now();
  if (now - lastChime < GAP_MS) return false;
  lastChime = now;
  try { play(ctx); return true; } catch { return false; }
}

/** The preview button in Settings (a click, so the browser allows it). */
export async function previewSound(): Promise<"played" | "blocked" | "unsupported"> {
  if (!audioClass()) return "unsupported";
  const c = await wake();
  if (!c || c.state !== "running") return "blocked";
  try { play(c); lastChime = Date.now(); return "played"; } catch { return "blocked"; }
}

/**
 * Things already announced, by key, kept in this browser so a reload, a second tab or the next check doesn't chime for
 * them again. The first check after sign-in only records what's there: it never chimes for old items.
 */
export function newSinceLastCheck(scope: string, keys: string[]): string[] {
  const key = `${SEEN_KEY}:${scope}`; // one list per business, so switching business doesn't chime for its old items
  let seen: string[] | null = null;
  try { const raw = localStorage.getItem(key); seen = raw ? (JSON.parse(raw) as string[]) : null; } catch { seen = null; }
  const fresh = seen ? keys.filter((k) => !seen!.includes(k)) : [];
  // keep the newest 400 keys: today's items plus some history
  const next = [...new Set([...keys, ...(seen ?? [])])].slice(0, 400);
  try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* private window */ }
  return fresh;
}
