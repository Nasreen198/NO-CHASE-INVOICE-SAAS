/**
 * Milestone 5 routes: approve (FR-14), bulk approve, "Not now", send with the final re-check (FR-15, FR-16).
 * Roles are checked before anything else. Sending talks to the provider OUTSIDE any database transaction:
 * phase 1 (checks + delivery row) commits, then the provider is called, then phase 2 records the outcome.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";
import type { EmailConfig } from "./email.js";
import { NO_WHATSAPP, SIMULATED_WHATSAPP, type WhatsAppConfig } from "./whatsapp.js";
import { notFoundLogged } from "./routes-m2.js";
import { approveReminder, completeSend, notNow, prepareSend, type SendPlan } from "./sending.js";
import { businessContext } from "./status.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface M5Helpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
  email: EmailConfig;
  /** M13: WhatsApp; off (no provider) when not configured */
  whatsapp?: WhatsAppConfig;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const bad = (message: string, field?: string) => new ApiError(400, "validation_failed", message, field ? { field } : undefined);
const WRITE = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };
const SEND = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };

function idParam(req: FastifyRequest): string {
  const id = (req.params as Record<string, string>).id ?? "";
  if (!UUID.test(id)) throw bad("Id: please check this value.", "id");
  return id;
}
function obj(req: FastifyRequest, allowed: string[]): Record<string, unknown> {
  const b = req.body as unknown;
  if (b !== undefined && b !== null && (typeof b !== "object" || Array.isArray(b))) throw bad("The request body must be a JSON object.");
  const o = (b ?? {}) as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!allowed.includes(k)) throw bad(`Unknown field: ${k}.`, k);
  return o;
}

export function registerM5(app: FastifyInstance, h: M5Helpers) {
  const { asUser, requireRole, email } = h;
  const whatsapp = h.whatsapp ?? NO_WHATSAPP;

  // ---- approve one draft (FR-14) ----
  app.post("/reminders/:id/approve", WRITE, async (req) => {
    const out = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = obj(req, ["confirm_recipient"]);
      if (b.confirm_recipient !== undefined && typeof b.confirm_recipient !== "boolean") throw bad("confirm_recipient must be true or false.", "confirm_recipient");
      const r = await approveReminder(tx, mm.businessId, mm.role, user.id, id, b.confirm_recipient === true);
      if (!r) await notFoundLogged(tx, "reminder_business", id, mm.businessId, user.id);
      return r!;
    });
    if (out.conflict) throw new ApiError(409, "facts_changed", out.conflict);
    return { id: out.id, status: out.status };
  });

  // ---- approve several drafts at once: only those with no warnings (FR-14) ----
  app.post("/reminders/approve-bulk", WRITE, async (req) => {
    await asUser(req, async (_tx, _user, m) => requireRole(m, ["admin", "member"])); // the role first
    const b = obj(req, ["ids"]);
    if (!Array.isArray(b.ids) || !b.ids.length || b.ids.length > 50 || !b.ids.every((x) => typeof x === "string" && UUID.test(x))) {
      throw bad("Send 1 to 50 draft ids.", "ids");
    }
    const results: Array<{ id: string; status: string; message?: string }> = [];
    for (const id of new Set(b.ids as string[])) {
      try {
        const out = await asUser(req, async (tx, user, m) => {
          const mm = requireRole(m, ["admin", "member"]);
          const { rows } = await tx.query<{ warnings: string[] | null }>(
            "select checks->'warnings' as warnings from public.reminders where id = $1 and business_id = $2", [id, mm.businessId]);
          // another business's id is logged like everywhere else, then skipped as "Not found" (security review 2026-12, S-04)
          if (!rows[0]) await notFoundLogged(tx, "reminder_business", id, mm.businessId, user.id);
          if ((rows[0]!.warnings ?? []).length) return { id, status: "skipped", message: "Has warnings: review it on its own" };
          const r = await approveReminder(tx, mm.businessId, mm.role, user.id, id, false);
          return r?.conflict ? { id, status: "skipped", message: r.conflict } : { id, status: "approved" };
        });
        results.push(out);
      } catch (e) {
        results.push({ id, status: "skipped", message: e instanceof ApiError ? e.message : "Could not approve" });
      }
    }
    return { results };
  });

  // ---- "Not now": hold the invoices until a date, with a reason (FR-14) ----
  app.post("/reminders/:id/not-now", WRITE, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = obj(req, ["reason", "until"]);
      const reason = typeof b.reason === "string" ? b.reason.trim() : "";
      const until = typeof b.until === "string" ? b.until : "";
      if (reason.length < 3 || reason.length > 300) throw bad("Give a reason (3 to 300 characters).", "reason");
      if (!ISO.test(until)) throw bad("Give an end date (YYYY-MM-DD).", "until");
      const ctx = await businessContext(tx, mm.businessId);
      const r = await notNow(tx, mm.businessId, user.id, id, reason, until, ctx.today);
      if (!r) await notFoundLogged(tx, "reminder_business", id, mm.businessId, user.id);
      return r!;
    }),
  );

  // ---- send one approved reminder: final re-check, then exactly one email (FR-15, FR-16) ----
  app.post("/reminders/:id/send", SEND, async (req) => {
    let id = "";
    const plan: SendPlan = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]); // the role first, then the input (as in every route)
      id = idParam(req);
      obj(req, []);
      const p = await prepareSend(tx, mm.businessId, user.id, id, email, whatsapp);
      if (!p) await notFoundLogged(tx, "reminder_business", id, mm.businessId, user.id);
      return p!;
    });
    if (plan.kind === "conflict") throw new ApiError(409, plan.code, plan.message, plan.newDraftId ? { new_draft_id: plan.newDraftId } : undefined);
    if (plan.kind !== "send") return { id, status: plan.status, message: plan.message };
    // The checks passed and the delivery row is saved: now (and only now) the provider is called.
    // (prepareSend only returns a send plan when the matching provider exists)
    // Simulation mode was read with the checks, in the same transaction: the plan decides, so Meta can't be called by a late change.
    const result = plan.channel === "whatsapp" ? await (plan.simulated ? SIMULATED_WHATSAPP.send() : whatsapp.provider!.send(plan.whatsapp!)) : await email.provider!.send(plan.email!);
    // Phase 3: recorded even if the sender's role changed meanwhile (the authorization happened in phase 1; V5-04).
    return asUser(req, async (tx) => completeSend(tx, id, plan, result));
  });
}
