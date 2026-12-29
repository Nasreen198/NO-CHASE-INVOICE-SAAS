import { useEffect, useState } from "react";
import { api, ApiError } from "./api";

const ASK_MS = 5000;

/**
 * Is "Create with AI" on for me? The API asks FlagCore (GET /features). Asked again every few seconds while the form is
 * open, so the kill switch works without a reload. If a check fails, the last answer stays. An API without this route
 * (the online Edge API) has no flags: the feature is on, and it isn't asked again.
 */
export function useAiInvoiceOn(ask: boolean): boolean {
  const [on, setOn] = useState(false); // hidden until the first answer, so a switched-off box never flashes up
  useEffect(() => {
    if (!ask) return;
    let live = true;
    const check = () => api<{ ai_invoice: boolean }>("/features").then((r) => { if (live) setOn(r?.ai_invoice === true); })
      .catch((e) => { if (live && e instanceof ApiError && e.status === 404) { setOn(true); window.clearInterval(t); } });
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void check(); }, ASK_MS);
    void check();
    return () => { live = false; window.clearInterval(t); };
  }, [ask]);
  return ask && on;
}
