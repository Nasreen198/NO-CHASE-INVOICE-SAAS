/**
 * Milestone 4b, one-off (delete after use): shows WHICH request headers Supabase's edge sets that look like a
 * client IP, so CLIENT_IP_HEADER can be chosen for rate limiting. Returns header NAMES only, never values.
 */
const IPISH = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]+)$/i;
Deno.serve((req) => {
  const names: string[] = [];
  req.headers.forEach((v, k) => { if (/ip|forwarded|client|real/i.test(k)) names.push(`${k}: ${v.split(",").every((x) => IPISH.test(x.trim())) ? "looks like IP(s)" : "other"}`); });
  return Response.json({ ip_like_headers: names.sort() });
});
