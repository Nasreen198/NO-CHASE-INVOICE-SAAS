import { randomUUID } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import type { AuthUser } from "./auth.js";
import { withUser, type Db, type Tx } from "./db.js";
import { ApiError, conflict, forbidden, notFound } from "./errors.js";
import { writeAudit } from "./audit.js";

export type Role = "admin" | "member" | "viewer";

export interface Membership {
  businessId: string;
  role: Role;
}

export interface AppDeps {
  db: Db;
  verify: (req: FastifyRequest) => Promise<AuthUser>;
  corsOrigins: string[];
  /** Queue a no-op job (pg-boss); undefined when jobs are off. */
  enqueueNoop?: () => Promise<string | null>;
}

const SETTINGS_FIELDS = {
  name: { type: "string", minLength: 1, maxLength: 200 },
  time_zone: { type: "string", minLength: 1, maxLength: 64 },
  home_currency: { type: "string", pattern: "^[A-Z]{3}$" },
  reply_to_email: { type: ["string", "null"], maxLength: 254 },
  grace_days: { type: "integer", minimum: 0, maximum: 14 },
  min_gap_days: { type: "integer", minimum: 3, maximum: 30 },
  claim_check_days: { type: "integer", minimum: 1, maximum: 20 },
  freshness_days: { type: "integer", minimum: 1, maximum: 7 },
  escalation_after: { type: "integer", minimum: 1, maximum: 10 },
  admin_only_approval: { type: "boolean" },
  sending_enabled: { type: "boolean" },
} as const;
const SETTINGS_COLUMNS = Object.keys(SETTINGS_FIELDS);

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

async function loadMembership(tx: Tx): Promise<Membership | null> {
  const { rows } = await tx.query<{ business_id: string; role: Role }>(
    "select business_id, role from public.memberships where user_id = private.current_user_id()",
  );
  return rows[0] ? { businessId: rows[0].business_id, role: rows[0].role } : null;
}

export function buildApp(deps: AppDeps): FastifyInstance {
  const app = Fastify({
    logger: process.env.NODE_ENV === "test" ? false : { level: process.env.LOG_LEVEL ?? "info" },
    ajv: { customOptions: { removeAdditional: false } },
  });

  app.register(cors, { origin: deps.corsOrigins, methods: ["GET", "POST", "PATCH"] });
  app.register(rateLimit, { global: false });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ApiError) {
      return reply.status(err.statusCode).send({ code: err.code, message: err.message, details: err.details ?? null });
    }
    const e = err as { validation?: unknown; statusCode?: number; message: string };
    if (e.validation) {
      return reply.status(400).send({ code: "validation_failed", message: e.message, details: e.validation });
    }
    if (e.statusCode === 429) {
      return reply.status(429).send({ code: "rate_limited", message: "Too many requests. Try again shortly.", details: null });
    }
    app.log.error(err);
    return reply.status(500).send({ code: "internal_error", message: "Something went wrong.", details: null });
  });

  /** Runs `fn` as the signed-in user, with their membership (or null). */
  async function asUser<T>(req: FastifyRequest, fn: (tx: Tx, user: AuthUser, m: Membership | null) => Promise<T>) {
    const user = await deps.verify(req);
    return withUser(deps.db, user.claims, async (tx) => fn(tx, user, await loadMembership(tx)));
  }

  function requireRole(m: Membership | null, roles: Role[]): Membership {
    if (!m) throw forbidden("Create or join a business first.");
    if (!roles.includes(m.role)) throw forbidden();
    return m;
  }

  // ---- health (no auth; called by the login page to wake the free server) ----
  app.get("/health", async () => ({ status: "ok", service: "nochase-api", time: new Date().toISOString() }));

  // ---- who am I ----
  app.get("/me", async (req) =>
    asUser(req, async (tx, user, m) => {
      if (!m) return { user: { id: user.id, email: user.email ?? null }, membership: null, business: null };
      const { rows } = await tx.query("select id, name, time_zone, home_currency from public.businesses where id = $1", [m.businessId]);
      return { user: { id: user.id, email: user.email ?? null }, membership: { role: m.role }, business: rows[0] ?? null };
    }),
  );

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
          },
        },
      },
    },
    async (req, reply) =>
      asUser(req, async (tx, user, m) => {
        if (m) throw conflict("already_member", "You already belong to a business (one per user in the MVP).");
        const body = req.body as { name: string; time_zone: string; home_currency: string; reply_to_email?: string | null };
        if (!isValidTimeZone(body.time_zone)) {
          throw new ApiError(400, "validation_failed", "Unknown time zone", { field: "time_zone" });
        }
        const id = randomUUID();
        await tx.query(
          "insert into public.businesses (id, name, time_zone, home_currency, reply_to_email) values ($1, $2, $3, $4, $5)",
          [id, body.name.trim(), body.time_zone, body.home_currency, body.reply_to_email ?? null],
        );
        await tx.query("insert into public.memberships (user_id, business_id, role) values ($1, $2, 'admin')", [user.id, id]);
        await writeAudit(tx, { businessId: id, actor: user.id, entity: "business", entityId: id, action: "created", after: body });
        reply.status(201);
        return { business: { id, name: body.name.trim(), time_zone: body.time_zone, home_currency: body.home_currency }, membership: { role: "admin" } };
      }),
  );

  // ---- settings (FR-22) ----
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
        if (typeof changes.time_zone === "string" && !isValidTimeZone(changes.time_zone)) {
          throw new ApiError(400, "validation_failed", "Unknown time zone", { field: "time_zone" });
        }
        const cols = Object.keys(changes);
        const { rows: beforeRows } = await tx.query(`select ${cols.join(", ")} from public.businesses where id = $1`, [mm.businessId]);
        const sets = cols.map((c, i) => `${c} = $${i + 2}`).join(", ");
        const { rows } = await tx.query(
          `update public.businesses set ${sets} where id = $1 returning ${SETTINGS_COLUMNS.join(", ")}`,
          [mm.businessId, ...cols.map((c) => changes[c])],
        );
        await writeAudit(tx, {
          businessId: mm.businessId, actor: user.id, entity: "settings", entityId: mm.businessId,
          action: "updated", before: beforeRows[0], after: changes,
        });
        return rows[0];
      }),
  );

  // ---- foreign IDs return 404 and are logged as a security event (FR-01 AC3) ----
  app.get("/invoices/:id", async (req, reply) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { id } = req.params as { id: string };
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw notFound();
      const { rows } = await tx.query("select * from public.invoices where id = $1", [id]);
      if (rows[0]) return rows[0];
      const { rows: owner } = await deps.db.query<{ business_id: string }>("select business_id from public.invoices where id = $1", [id]);
      if (owner[0] && owner[0].business_id !== mm.businessId) {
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

  // ---- write routes built in later milestones: role guard is in place now ----
  const later: Array<[string, string, string]> = [
    ["POST", "/imports/invoices", "Milestone 2"],
    ["POST", "/imports/payments", "Milestone 2"],
    ["POST", "/reminders/generate", "Milestone 4"],
    ["POST", "/reminders/:id/approve", "Milestone 5"],
    ["POST", "/reminders/:id/send", "Milestone 5"],
  ];
  for (const [method, url, milestone] of later) {
    app.route({
      method: method as "POST",
      url,
      handler: async (req) =>
        asUser(req, async (_tx, _user, m) => {
          requireRole(m, ["admin", "member"]);
          throw new ApiError(501, "not_built_yet", `This action is built in ${milestone}.`);
        }),
    });
  }

  // ---- background jobs: proves pg-boss works end to end (M1-T11) ----
  app.post("/jobs/noop", async (req) =>
    asUser(req, async (_tx, _user, m) => {
      requireRole(m, ["admin"]);
      if (!deps.enqueueNoop) throw new ApiError(503, "jobs_off", "Background jobs are not running.");
      return { jobId: await deps.enqueueNoop() };
    }),
  );

  return app;
}
