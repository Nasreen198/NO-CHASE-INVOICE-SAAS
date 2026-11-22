import { env } from "./env";
import { supabase } from "./supabase";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

/** Calls the NoChase API with the user's access token. Errors come back as { code, message, details }. */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  let res: Response;
  try {
    res = await fetch(`${env.apiUrl}${path}`, {
      method: init.method ?? "GET",
      headers: {
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    // Network failure (server asleep, restarting or offline): say so in plain words.
    throw new ApiError(0, "network", "Can't reach the NoChase server right now. It may be waking up; try again in a moment.");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, json?.code ?? "error", json?.message ?? `Request failed (${res.status})`, json?.details);
  }
  return json as T;
}

/** Wakes the free backend while the user signs in (REQ-OPS-001). Resolves to true when it answers. */
export async function warmUp(timeoutMs = 90_000): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${env.apiUrl}/health`, { signal: ctrl.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export interface Me {
  user: { id: string; email: string | null };
  membership: { role: "admin" | "member" | "viewer" } | null;
  business: { id: string; name: string; time_zone: string; home_currency: string } | null;
}

export interface Settings {
  name: string;
  time_zone: string;
  home_currency: string;
  reply_to_email: string | null;
  grace_days: number;
  min_gap_days: number;
  claim_check_days: number;
  freshness_days: number;
  escalation_after: number;
  admin_only_approval: boolean;
  sending_enabled: boolean;
}
