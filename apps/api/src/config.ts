/** Runtime configuration. All secrets come from environment variables (never from code). */
function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

export interface Config {
  port: number;
  /**
   * Postgres connection for API requests: the restricted `nochase_api` login (decision D17), which can only
   * switch into `api_user`, so row-level security always applies. Cloud: Supabase session pooler (port 5432).
   */
  databaseUrl: string;
  /** Owner connection for pg-boss background jobs only (falls back to DATABASE_URL in local development). */
  jobsDatabaseUrl: string;
  /** e.g. http://127.0.0.1:54321 locally, https://<ref>.supabase.co in the cloud. */
  supabaseUrl: string;
  /** Browser origins allowed to call the API. */
  corsOrigins: string[];
  /** Start pg-boss workers (off in unit tests that don't need jobs). */
  startJobs: boolean;
  /** Address to listen on: all interfaces on Render, this computer only in local development. */
  host: string;
  /** Header with the real client IP set by the edge (Cloudflare on Render); never X-Forwarded-For. */
  clientIpHeader?: string;
}

export function loadConfig(): Config {
  const supabaseUrl = required("SUPABASE_URL").replace(/\/$/, "");
  return {
    port: Number(process.env.PORT ?? 8787),
    databaseUrl: required("DATABASE_URL"),
    jobsDatabaseUrl: process.env.JOBS_DATABASE_URL ?? required("DATABASE_URL"),
    supabaseUrl,
    // Entries may be full origins or bare hosts (Render's Blueprint passes the web app's host without a scheme).
    corsOrigins: (process.env.CORS_ORIGINS ?? "http://127.0.0.1:5173,http://localhost:5173")
      .split(",").map((s) => s.trim()).filter(Boolean)
      .map((s) => (/^https?:\/\//.test(s) ? s : `https://${s}`).replace(/\/$/, "")),
    startJobs: process.env.START_JOBS !== "false",
    host: process.env.HOST ?? (process.env.RENDER || process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1"),
    clientIpHeader: process.env.CLIENT_IP_HEADER ?? (process.env.RENDER ? "cf-connecting-ip" : undefined),
  };
}
