/** Public browser configuration (safe to ship: anon/publishable key only, never the service key). */
export const env = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL as string,
  supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string,
  // Full URL, or a bare host from Render's Blueprint (then https:// is added).
  apiUrl: (() => {
    const v = ((import.meta.env.VITE_API_URL as string | undefined) ?? "http://127.0.0.1:8787").replace(/\/$/, "");
    return /^https?:\/\//.test(v) ? v : `https://${v}`;
  })(),
  /**
   * Supabase Edge region to run the API in (D42): the database's region, e.g. "eu-west-1". Without it Supabase
   * runs the function near the user, far from the database, which made pages up to 5x slower in the M4b test.
   */
  apiRegion: (import.meta.env.VITE_API_REGION as string | undefined) || "",
};

/** Extra headers for every API call (the region pin, when set). */
export const apiHeaders = (): Record<string, string> => (env.apiRegion ? { "x-region": env.apiRegion } : {});
