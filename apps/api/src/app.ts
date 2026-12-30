import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import type { AuthUser } from "./auth.js";
import { withUser, type Db, type Tx } from "./db.js";
import { ApiError, conflict, forbidden, notFound, safeErr } from "./errors.js";
import { writeAudit } from "./audit.js";
import { isMoneyCurrency } from "./currencies.js";
import { LoggedNotFound, registerM2 } from "./routes-m2.js";
import { registerM3 } from "./routes-m3.js";
import { registerM4 } from "./routes-m4.js";
import { registerDashboard } from "./routes-dash.js";
import { registerPayments } from "./routes-payments.js";
import { registerM5 } from "./routes-m5.js";
import { registerM6 } from "./routes-m6.js";
import { registerM7 } from "./routes-m7.js";
import { registerAi } from "./routes-ai.js";
import { registerM9 } from "./routes-m9.js";
import { registerM10 } from "./routes-m10.js";
import { registerM11 } from "./routes-m11.js";
import { m13Debug, NO_WHATSAPP, type WhatsAppConfig } from "./whatsapp.js";
import { registerM13 } from "./routes-whatsapp.js";
import { registerM15 } from "./routes-m15.js";
import { registerM12 } from "./routes-m12.js";
import { registerM14 } from "./routes-m14.js";
import type { ConfigWithPush } from "./accounting-push.js";
import { makePushJob } from "./invoice-push.js";
import { registerPromises } from "./routes-promises.js";
import { makeAccountingSyncJob } from "./accounting-sync.js";
import type { MailConfig } from "./mail.js";
import type { AiConfig } from "./ai.js";
import type { EmailConfig } from "./email.js";
import { recheckAllDrafts } from "./reminders.js";
import { pauseApprovedReminders } from "./sending.js";
import { reopenPromisesForGrace } from "./daily.js";
import { enqueueJob, runJobs, HANDLERS } from "./jobs.js";

export type Role = "admin" | "member" | "viewer";

export interface Membership {
  businessId: string;
  role: Role;
}

export interface AppDeps {
  /** Pool used ONLY through withUser (row-level security applies). Route handlers never query it directly. */
  db: Db;
  verify: (req: FastifyRequest) => Promise<AuthUser>;
  corsOrigins: string[];
  /**
   * Header carrying the real client IP, set by the edge in front of the API and NOT forgeable by clients.
   * On Render the edge is Cloudflare, which overwrites `cf-connecting-ip`. X-Forwarded-For is never trusted
   * for rate limiting, because clients can prepend fake entries (re-audit V1R-01).
   */
  clientIpHeader?: string;
  /** Per-IP request budget per minute across the API (abuse protection). */
  rateLimitPerMinute?: number;
  /**
   * Shared secret for POST /jobs/run (pg_cron sends it from Supabase Vault). Without it, /jobs/run answers 503.
   * Decision D42: jobs run on pgmq + pg_cron instead of pg-boss.
   */
  jobsSecret?: string;
  /**
   * Email sending (M5): provider, test-inbox allowlist and daily limit. Without it nothing can be sent
   * (sends stay queued with "Email sending is not set up yet").
   */
  email?: EmailConfig;
  /** M7: AI help (OpenRouter); off when not configured */
  ai?: AiConfig;
  /** M13 (D79): WhatsApp through Meta's Cloud API; off (no provider, no secrets) without its settings. */
  whatsapp?: WhatsAppConfig;
  /** M10 (D67): the business mailbox through Composio; off without its settings. */
  mail?: MailConfig;
  /** M11 (D69): the accounting tool through Composio (read only); off without its settings. */
  accounting?: ConfigWithPush;
  /** FlagCore: is a feature on for this user? Set by server.ts and the Edge Function; without it every feature is on, as before. */
  flags?: {
    isEnabled: (flagKey: string, userId: string, fallback: boolean) => Promise<boolean>;
    /** Tells the web app that this user is in a running test (FlagCore's Evaluation Lab). Empty for everyone else. */
    testHeaders?: (userId: string, flagKeys: string[]) => Promise<Record<string, string>>;
  };
  /** Path prefix to remove before routing, e.g. /functions/v1/api when running as a Supabase Edge Function (D42). */
  stripPrefix?: RegExp;
}

// Money currencies come from the official ISO 4217 list (audit V1-06); the database enforces the same list.
export { isMoneyCurrency };

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const SETTINGS_FIELDS = {
  name: { type: "string", minLength: 1, maxLength: 200, pattern: "\\S" },
  time_zone: { type: "string", minLength: 1, maxLength: 64 },
  home_currency: { type: "string", pattern: "^[A-Z]{3}$" },
  reply_to_email: { anyOf: [{ type: "string", format: "email", maxLength: 254 }, { type: "null" }] },
  grace_days: { type: "integer", minimum: 0, maximum: 14 },
  min_gap_days: { type: "integer", minimum: 3, maximum: 30 },
  claim_check_days: { type: "integer", minimum: 1, maximum: 20 },
  freshness_days: { type: "integer", minimum: 1, maximum: 7 },
  escalation_after: { type: "integer", minimum: 1, maximum: 10 },
  admin_only_approval: { type: "boolean" },
  sending_enabled: { type: "boolean" },
  // M13, D82 condition 2: switches off the AUTOMATIC fixed-wording WhatsApp replies for this business (the STOP confirmation always goes)
  whatsapp_auto_replies: { type: "boolean" },
  whatsapp_simulation: { type: "boolean" }, // M13: on = WhatsApp goes to the on-screen simulator, never to Meta
  // M9 (D63 #2, #4): shown on created invoices
  address: { anyOf: [{ type: "string", maxLength: 500 }, { type: "null" }] },
  tax_number: { anyOf: [{ type: "string", maxLength: 50 }, { type: "null" }] },
  billing_email: { anyOf: [{ type: "string", format: "email", maxLength: 254 }, { type: "null" }] },
  invoice_prefix: { type: "string", pattern: "^[A-Za-z0-9/_.-]{0,12}$" },
  // D74: the business's own contact number, with its country code
  phone_e164: { anyOf: [{ type: "string", pattern: "^\\+[1-9][0-9]{6,14}$" }, { type: "null" }] },
} as const;
const SETTINGS_COLUMNS = Object.keys(SETTINGS_FIELDS);

/** Friendly field names for validation messages shown to users. */
const FIELD_LABELS: Record<string, string> = {
  name: "Business name", time_zone: "Time zone", home_currency: "Home currency", reply_to_email: "Accounts email",
  grace_days: "Promise grace", min_gap_days: "Minimum gap", claim_check_days: "'Client says paid' check",
  freshness_days: "Payment data freshness", escalation_after: "Escalate after",
  admin_only_approval: "Admin-only approval", sending_enabled: "Sending", whatsapp_auto_replies: "Automatic WhatsApp replies", whatsapp_simulation: "WhatsApp simulation mode",
  address: "Address", tax_number: "Tax number", billing_email: "Email on invoices", invoice_prefix: "Invoice number prefix", phone_e164: "Contact number",
};

function validateBusinessFields(body: Record<string, unknown>) {
  if (typeof body.time_zone === "string") {
    if (!isValidTimeZone(body.time_zone)) {
      throw new ApiError(400, "validation_failed", "Time zone is not recognised.", { field: "time_zone" });
    }
    // Store the canonical name ("utc" -> "UTC"), re-audit V1R-06.
    body.time_zone = new Intl.DateTimeFormat("en", { timeZone: body.time_zone }).resolvedOptions().timeZone;
  }
  if (typeof body.home_currency === "string" && !isMoneyCurrency(body.home_currency)) {
    throw new ApiError(400, "validation_failed", "Home currency is not a recognised currency.", { field: "home_currency" });
  }
  if (typeof body.name === "string") body.name = body.name.trim();
  // Optional text fields: trimmed, and empty means "not set".
  for (const k of ["address", "tax_number", "billing_email"]) {
    if (typeof body[k] === "string") body[k] = (body[k] as string).trim() || null;
  }
}

/** Postgres error codes mapped to client errors (anything else stays a 500). */
function mapDbError(code: string | undefined): ApiError | null {
  switch (code) {
    case "23505": return new ApiError(409, "conflict", "That already exists.");
    case "23503": return new ApiError(400, "invalid_reference", "A referenced record was not found.");
    case "23514": case "23502": case "22P02": case "22001": case "22003": case "22008": case "22007":
      return new ApiError(400, "validation_failed", "Some values are not allowed.");
    case "57014": return new ApiError(503, "timeout", "The request took too long. Try again.");
    case "40P01": case "40001": return new ApiError(409, "busy", "Someone else changed these records at the same moment. Try again.");
    case "42501": return forbidden();
    default: return null;
  }
}

async function loadMembership(tx: Tx): Promise<Membership | null> {
  const { rows } = await tx.query<{ business_id: string; role: Role }>(
    "select business_id, role from public.memberships where user_id = private.current_user_id()",
  );
  return rows[0] ? { businessId: rows[0].business_id, role: rows[0].role } : null;
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    // Request logs keep the path only: query strings (e.g. a client search ?q=<name>) are never logged (audit M7-17).
    logger: process.env.NODE_ENV === "test" ? false : {
      level: process.env.LOG_LEVEL ?? "info",
      serializers: { req: (r: { method?: string; url?: string; id?: string }) => ({ method: r.method, url: (r.url ?? "").split("?")[0], id: r.id }) },
    },
    trustProxy: false,
    bodyLimit: 64 * 1024,
    ...(deps.stripPrefix ? { rewriteUrl: (req: { url?: string }) => { const u = (req.url ?? "/").replace(deps.stripPrefix!, ""); return u.startsWith("/") ? u : `/${u}`; } } : {}),
    // Strict types: "5" is not an integer, 1 is not a boolean. Unknown fields are rejected by each schema.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, allErrors: false } },
  });

  // Plugins are awaited BEFORE routes are declared, so per-route rate limits attach (finding V1-04).
  // DELETE is used by the web app (disconnect the mailbox or accounting tool, remove a service, discard a draft
  // invoice): without it the browser's preflight refuses those calls (security review 2026-12, S-02).
  // PUT: the push settings (M12, PUT /accounting/push/settings); missing, the browser refused "Choose bank account"
  // on the TEST project (V12-A21, 2026-12-15). edge-delete.test.ts checks every route's method is listed here.
  await app.register(cors, { origin: deps.corsOrigins, methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    maxAge: 7200 /* the browser remembers the permission for 2 hours, instead of asking again before every request */ });
  await app.register(rateLimit, {
    global: true,
    max: deps.rateLimitPerMinute ?? 300,
    timeWindow: "1 minute",
    keyGenerator: (req) => {
      const h = deps.clientIpHeader ? req.headers[deps.clientIpHeader] : undefined;
      const ip = Array.isArray(h) ? h[0] : h;
      return ip && isIP(ip.trim()) ? ip.trim() : req.socket.remoteAddress ?? "unknown";
    },
    errorResponseBuilder: (_req, ctx) => ({
      statusCode: 429, code: "rate_limited", message: "Too many requests. Try again shortly.", details: { retryAfter: ctx.after },
    }),
  });

  // The Supabase Edge Runtime hands a DELETE without a body to this server as a chunked request with no content type,
  // which Fastify refuses (415, "The request could not be read"). No DELETE route here reads a body, so such a request
  // is treated as having none. Found on the TEST project when "Disconnect" (Xero) failed, 2026-12-10 (V12-A20).
  app.addHook("onRequest", async (req) => {
    if (req.method === "DELETE" && req.headers["content-type"] === undefined && req.raw.headers["transfer-encoding"] !== undefined) {
      delete req.raw.headers["transfer-encoding"];
    }
  });

  // CPU time spent on each request, as a standard Server-Timing header (M4b-T05: Supabase Edge allows 2 s CPU
  // per request). An upper bound when one worker serves requests in parallel. No data, only a number.
  const cpuAt = new WeakMap<object, NodeJS.CpuUsage>();
  if (typeof process.cpuUsage === "function") {
    app.addHook("onRequest", async (req) => { cpuAt.set(req, process.cpuUsage()); });
  }

  // Basic security headers on every API response.
  app.addHook("onSend", async (req, reply, payload) => {
    const start = cpuAt.get(req);
    if (start) {
      const used = process.cpuUsage(start);
      reply.header("Server-Timing", `cpu;dur=${((used.user + used.system) / 1000).toFixed(1)}`);
    }
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("Referrer-Policy", "no-referrer");
    reply.header("Cache-Control", "no-store");
    // The API serves JSON and CSV only: nothing in a response may run, load or be framed (security review 2026-12).
    reply.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    reply.header("X-Frame-Options", "DENY");
    return payload;
  });

  // One error shape for everything: { code, message, details } (PRD §9.8; finding V1-07).
  app.setErrorHandler((err, _req, reply) => {
    if (m13Debug() && !(err instanceof ApiError)) console.error("[unexpected error]", err); // opt-in, for finding a cause in tests
    if (err instanceof ApiError) {
      return reply.status(err.statusCode).send({ code: err.code, message: err.message, details: err.details ?? null });
    }
    const e = err as { validation?: Array<{ instancePath?: string; params?: Record<string, unknown> }>; statusCode?: number; code?: string; message: string };
    if (e.validation) {
      const first = e.validation[0];
      const field = (first?.instancePath ?? "").replace(/^\//, "") || String(first?.params?.missingProperty ?? first?.params?.additionalProperty ?? "");
      if (!field) {
        return reply.status(400).send({ code: "validation_failed", message: "The request body must be a JSON object.", details: null });
      }
      const label = FIELD_LABELS[field] ?? field;
      const message = first?.params?.additionalProperty ? `Unknown field: ${field}.` : label ? `${label}: please check this value.` : "Some values are not valid.";
      return reply.status(400).send({ code: "validation_failed", message, details: { field } });
    }
    if (e.statusCode === 429) {
      return reply.status(429).send({ code: "rate_limited", message: "Too many requests. Try again shortly.", details: null });
    }
    if (e.statusCode === 503) {
      return reply.status(503).send({ code: "unavailable", message: "This is temporarily unavailable. Try again shortly.", details: null });
    }
    if (e.statusCode && e.statusCode >= 400 && e.statusCode < 500) {
      const code = e.code === "FST_ERR_CTP_INVALID_JSON_BODY" || e.code === "FST_ERR_CTP_EMPTY_JSON_BODY" ? "invalid_json" : "bad_request";
      return reply.status(e.statusCode).send({ code, message: e.statusCode === 413 ? "Request too large." : "The request could not be read.", details: null });
    }
    const mapped = mapDbError(e.code);
    if (mapped) return reply.status(mapped.statusCode).send({ code: mapped.code, message: mapped.message, details: null });
    app.log.error({ error: safeErr(err) }, "request failed"); // no row values in logs (D9-01)
    return reply.status(500).send({ code: "internal_error", message: "Something went wrong.", details: null });
  });

  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ code: "not_found", message: "Not found", details: null }));

  /** Runs `fn` as the signed-in user, with their membership (or null). */
  async function asUser<T>(req: FastifyRequest, fn: (tx: Tx, user: AuthUser, m: Membership | null) => Promise<T>) {
    const user = await deps.verify(req);
    let logged = false;
    const result = await withUser(deps.db, user.claims, async (tx) => {
      try {
        return await fn(tx, user, await loadMembership(tx));
      } catch (e) {
        // A cross-business attempt was logged: keep the transaction (and the event), then answer 404.
        if (e instanceof LoggedNotFound) { logged = true; return undefined as T; }
        throw e;
      }
    });
    if (logged) throw notFound();
    return result;
  }

  function requireRole(m: Membership | null, roles: Role[]): Membership {
    if (!m) throw forbidden("Create or join a business first.");
    if (!roles.includes(m.role)) throw forbidden();
    return m;
  }

  // ---- health (no auth, no database; the login page checks the API answers) ----
  app.get("/health", { config: { rateLimit: false } }, async () => ({ status: "ok", service: "nochase-api", time: new Date().toISOString() }));

  // ---- who am I ----
  app.get("/me", async (req) =>
    asUser(req, async (tx, user, m) => {
      const { rows: st } = await tx.query<{ ok: boolean }>("select private.is_staff() as ok");
      const me = { id: user.id, email: user.email ?? null, is_staff: !!st[0]?.ok };
      if (!m) return { user: me, membership: null, business: null };
      // reply_to_email: "Open in Gmail" opens that account; sending is refused while it is empty (M7)
      const { rows } = await tx.query("select id, name, time_zone, home_currency, reply_to_email from public.businesses where id = $1", [m.businessId]);
      return { user: me, membership: { role: m.role }, business: rows[0] ?? null };
    }),
  );

  // ---- which features are on for me (FlagCore). No database: the invoice form asks every few seconds ----
  const aiInvoiceOn = async (userId: string) => deps.flags ? deps.flags.isEnabled("ai-invoice", userId, false) : true;
  app.get("/features", async (req, reply) => {
    const { id } = await deps.verify(req);
    const ai_invoice = await aiInvoiceOn(id);
    reply.headers(await deps.flags?.testHeaders?.(id, ["ai-invoice"]) ?? {});
    return { ai_invoice };
  });

  // ---- create a business (sign-up step) ----
  app.post(
    "/businesses",
    {
      config: { rateLimit: { max: 10, timeWindow: "1 minute" } },
      schema: {
        body: {
          type: "object",
          required: ["name", "time_zone", "home_currency"],
          additionalProperties: false,
          properties: {
            name: SETTINGS_FIELDS.name,
            time_zone: SETTINGS_FIELDS.time_zone,
            home_currency: SETTINGS_FIELDS.home_currency,
            reply_to_email: SETTINGS_FIELDS.reply_to_email,
            phone_e164: SETTINGS_FIELDS.phone_e164, // onboarding: the business's contact number (D74), optional
          },
        },
      },
    },
    async (req, reply) =>
      asUser(req, async (tx, user, m) => {
        if (m) throw conflict("already_member", "You already belong to a business (one per user in the MVP).");
        const body = req.body as { name: string; time_zone: string; home_currency: string; reply_to_email?: string | null; phone_e164?: string | null };
        validateBusinessFields(body as unknown as Record<string, unknown>);
        const id = randomUUID();
        await tx.query(
          "insert into public.businesses (id, name, time_zone, home_currency, reply_to_email, phone_e164) values ($1, $2, $3, $4, $5, $6)",
          [id, body.name, body.time_zone, body.home_currency, body.reply_to_email ?? null, body.phone_e164 ?? null],
        );
        await tx.query("insert into public.memberships (user_id, business_id, role) values ($1, $2, 'admin')", [user.id, id]);
        const { rows } = await tx.query("select id, name, time_zone, home_currency, reply_to_email, phone_e164 from public.businesses where id = $1", [id]);
        await writeAudit(tx, { businessId: id, actor: user.id, entity: "business", entityId: id, action: "created", after: rows[0] });
        reply.status(201);
        return { business: rows[0], membership: { role: "admin" } };
      }),
  );

  // ---- settings (FR-22) ----
  // Members and Viewers may READ settings (shown read-only); only Admins may change them (decision pending, V1-17).
  app.get("/settings", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query(`select ${SETTINGS_COLUMNS.join(", ")} from public.businesses where id = $1`, [mm.businessId]);
      return rows[0];
    }),
  );

  app.patch(
    "/settings",
    { schema: { body: { type: "object", minProperties: 1, additionalProperties: false, properties: SETTINGS_FIELDS } } },
    async (req) =>
      asUser(req, async (tx, user, m) => {
        const mm = requireRole(m, ["admin"]);
        const changes = req.body as Record<string, unknown>;
        validateBusinessFields(changes);
        // Column names come only from SETTINGS_FIELDS (schema rejects anything else).
        const cols = Object.keys(changes).filter((c) => SETTINGS_COLUMNS.includes(c));
        // Lock the row so "before" is exact even with two admins saving at once (V1-11).
        const { rows: beforeRows } = await tx.query(`select ${SETTINGS_COLUMNS.join(", ")} from public.businesses where id = $1 for update`, [mm.businessId]);
        const before = beforeRows[0] as Record<string, unknown>;
        const changed = cols.filter((c) => before[c] !== changes[c]);
        if (changed.length === 0) return before;
        const sets = changed.map((c, i) => `${c} = $${i + 2}`).join(", ");
        const { rows } = await tx.query(
          `update public.businesses set ${sets} where id = $1 returning ${SETTINGS_COLUMNS.join(", ")}`,
          [mm.businessId, ...changed.map((c) => changes[c])],
        );
        const after = rows[0] as Record<string, unknown>;
        // A new accounts email (the reminders' reply-to): approved reminders go back for review (gap report A1).
        // Not for a first address (reminders waiting for one may go) nor a change of letter case only.
        const oldReply = String(before.reply_to_email ?? "").trim().toLowerCase();
        const newReply = String(after.reply_to_email ?? "").trim().toLowerCase();
        const paused = changed.includes("reply_to_email") && oldReply && oldReply !== newReply
          ? await pauseApprovedReminders(tx, mm.businessId, user.id, "the accounts email changed") : 0;
        // More grace days can put a saved broken promise back inside its grace period (A8, M12 review).
        if (changed.includes("grace_days")) await reopenPromisesForGrace(tx, mm.businessId, user.id, Number(after.grace_days));
        // Rule settings (grace, gap, freshness...) can change what is ready: re-check open drafts (audit V4-04).
        await recheckAllDrafts(tx, mm.businessId, user.id);
        await writeAudit(tx, {
          businessId: mm.businessId, actor: user.id, entity: "settings", entityId: mm.businessId, action: "updated",
          before: Object.fromEntries(changed.map((c) => [c, before[c]])),
          after: Object.fromEntries(changed.map((c) => [c, after[c]])),
        });
        return paused ? { ...after, paused_reminders: paused } : after;
      }),
  );

  // ---- foreign IDs return 404 and are logged as a security event (FR-01 AC3) ----
  app.get(
    "/invoices/:id",
    { schema: { params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } } },
    async (req, reply) =>
      asUser(req, async (tx, user, m) => {
        const mm = requireRole(m, ["admin", "member", "viewer"]);
        const { id } = req.params as { id: string };
        const { rows } = await tx.query(
          `select i.*, i.total_minor::text as total_minor, b.paid_minor::text, b.credit_minor::text, b.reversed_minor::text, b.balance_minor::text
             from public.invoices i join public.invoice_balances b on b.invoice_id = i.id where i.id = $1`, [id]);
        if (rows[0]) {
          const { rows: payments } = await tx.query(
            `select id, kind, amount_minor::text, currency, paid_on::text, reference, source, recorded_by, created_at
               from public.payments where invoice_id = $1 order by paid_on, created_at`, [id]);
          return { ...rows[0], payments };
        }
        // Ownership lookup inside the same transaction (no second pool connection: finding V1-02).
        const { rows: owner } = await tx.query<{ business_id: string | null }>("select private.invoice_business($1) as business_id", [id]);
        if (owner[0]?.business_id && owner[0].business_id !== mm.businessId) {
          await writeAudit(tx, {
            businessId: mm.businessId, actor: user.id, entity: "security", entityId: id,
            action: "cross_tenant_access_refused", reason: "invoice belongs to another business",
          });
        }
        // Reply 404 without throwing, so the transaction commits and the security event is kept.
        reply.status(404);
        return { code: "not_found", message: "Not found", details: null };
      }),
  );

  // ---- Milestone 2: import, payments, invoice list ----
  registerM2(app, { asUser, requireRole, pushAvailable: Boolean(deps.accounting?.push) });
  // ---- Milestone 3: rules engine, holds, promises, disputes ----
  registerM3(app, { asUser, requireRole });
  registerPromises(app, { asUser, requireRole }); // Task 8: promises log (read-only)
  // ---- Milestone 4: priority list and reminder drafts ----
  registerM4(app, { asUser, requireRole });
  // ---- Dashboard overview (design v7): read-only counts and money received ----
  registerDashboard(app, { asUser, requireRole });
  registerPayments(app, { asUser, requireRole }); // GET /payments: the payments list, read-only (Phase 2 B2)

  // ---- Milestone 5: approval, final re-check, email sending ----
  registerM5(app, { asUser, requireRole, email: deps.email ?? { provider: null, allowlist: [], dailyLimit: 100 }, whatsapp: deps.whatsapp });
  // ---- Milestone 6: replies, daily job, tasks, audit log, team, dashboard activity, staff health ----
  registerM6(app, { asUser, requireRole });
  registerM7(app, { asUser, requireRole, ai: deps.ai ?? { provider: null } });
  registerAi(app, { asUser, requireRole, ai: deps.ai ?? { provider: null }, aiInvoiceOn }); // AI invoice draft: suggestions only
  registerM9(app, { asUser, requireRole });
  // M15: send an invoice to the client (email with the PDF, or the PDF on WhatsApp). Same gates as reminders.
  registerM15(app, { asUser, requireRole, email: deps.email ?? { provider: null, allowlist: [], dailyLimit: 100 }, whatsapp: deps.whatsapp });
  // M13: WhatsApp. Shares ONE daily limit with email.
  registerM13(app, { asUser, requireRole, db: deps.db, whatsapp: deps.whatsapp ?? NO_WHATSAPP, email: deps.email, dailyLimit: () => deps.email?.dailyLimit ?? 100 });
  registerM10(app, { asUser, requireRole, mail: deps.mail ?? { provider: null, webhookSecret: null, appUrl: null }, db: deps.db });
  const accounting = deps.accounting ?? { adapters: {}, appUrl: null };
  registerM11(app, { asUser, requireRole, accounting });
  // the nightly sync (queued before the daily check); only an app given the accounting settings sets it
  if (deps.accounting) HANDLERS.accounting_sync = makeAccountingSyncJob(deps.accounting);
  // M12 (D79): push approved payments to Xero; the job does nothing without the server flag ACCOUNTING_PUSH_ENABLED=true
  registerM12(app, { asUser, requireRole, accounting });
  // M14 (D82): create invoices made in NoChase in Xero, as drafts; the same job, its own switch per business
  registerM14(app, { asUser, requireRole, accounting });
  if (deps.accounting) HANDLERS.accounting_push = makePushJob(deps.accounting);

  // ---- background jobs (D42): queue a no-op job, proving the queue end to end (M1-T11) ----
  app.post("/jobs/noop", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req) =>
    asUser(req, async (tx, _user, m) => {
      requireRole(m, ["admin"]);
      return { jobId: await enqueueJob(tx, "noop") };
    }),
  );

  // ---- run due jobs: called every minute by pg_cron (Supabase) with the shared secret; never by browsers ----
  const secretHash = deps.jobsSecret ? createHash("sha256").update(deps.jobsSecret).digest() : null;
  app.post("/jobs/run", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (req) => {
    if (!secretHash) throw new ApiError(503, "jobs_off", "Background jobs are not configured.");
    const given = req.headers["x-nochase-job-secret"];
    const ok = typeof given === "string" && timingSafeEqual(createHash("sha256").update(given).digest(), secretHash);
    if (!ok) throw new ApiError(401, "unauthorized", "Not allowed.");
    return runJobs(deps.db, { log: (msg) => req.log.info(msg) });
  });

  return app;
}
