import { createClient } from "@supabase/supabase-js";
import { env } from "./env";

/** Used for login and for reading screens directly (row-level security limits rows to the user's business). */
export const supabase = createClient(env.supabaseUrl ?? "http://127.0.0.1:54321", env.supabaseAnonKey ?? "missing-key");
