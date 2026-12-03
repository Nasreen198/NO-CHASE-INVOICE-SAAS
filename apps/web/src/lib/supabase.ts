import { createClient } from "@supabase/supabase-js";
import { env } from "./env";

/**
 * Used for login and for reading screens directly (row-level security limits rows to the user's business).
 * Sessions never come from the address bar (security review S-14: a link carrying someone else's tokens must not sign
 * you in to their account); NoChase signs in with email and password only.
 */
export const supabase = createClient(env.supabaseUrl ?? "http://127.0.0.1:54321", env.supabaseAnonKey ?? "missing-key", {
  auth: { detectSessionInUrl: false, flowType: "pkce" },
});
