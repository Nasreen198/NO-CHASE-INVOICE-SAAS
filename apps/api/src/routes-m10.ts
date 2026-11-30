/**
 * Milestone 10 routes (D67): one business mailbox, read through Composio. Read only; nothing is sent from it.
 * - Connect / status / disconnect: Admin connects; every role reads the status.
 * - Client emails: fetched live for the client's contact emails; never stored.
 * - New client emails: the signed webhook stores a small marker (no content); people record a reply or dismiss it.
 * Roles are checked before the body is read; another business's ids answer 404 and are logged.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db, Tx } from "./db.js";
import { ApiError, conflict } from "./errors.js";
import { writeAudit } from "./audit.js";
import { notFoundLogged } from "./routes-m2.js";
import { MailServiceError, readNewMailEvent, verifyWebhook, type MailConfig } from "./mail.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface M10Helpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
  mail: MailConfig;
  db: Db;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WRITE_LIMIT = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };
const READ_LIMIT = { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } };
const bad = (message: string, field?: string) => new ApiError(400, "validation_failed", message, field ? { field } : undefined);
const mailOff = () => new ApiError(503, "mail_off", "Email isn't set up for NoChase yet. Everything else works as usual.");
const mailDown = () => new ApiError(502, "mail_unavailable", "The mailbox couldn't be reached right now. Try again, or reconnect it in Settings.");
/** Emails in a Gmail search are limited to plain addresses (no spaces, quotes or brackets). */
const SAFE_EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

function idParam(req: FastifyRequest): string {
  const id = (req.params as Record<string, string>).id ?? "";
  if (!UUID.test(id)) throw bad("Id: please check this value.", "id");
  return id;
}

interface Conn { provider: string; connected_account_id: string; mailbox_email: string | null; status: string; connected_at: string | null; last_event_at: string | null }
async function connection(tx: Tx, businessId: string): Promise<Conn | null> {
  const { rows } = await tx.query<Conn>(
    "select provider, connected_account_id, mailbox_email, status, connected_at::text, last_event_at::text from public.mail_connections where business_id = $1", [businessId]);
  return rows[0] ?? null;
}

export function registerM10(app: FastifyInstance, h: M10Helpers) {
  const { asUser, requireRole, mail, db } = h;

  // ---- status (every role) ----
  app.get("/mail/connection", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const c = await connection(tx, mm.businessId);
      return {
        available: Boolean(mail.provider),
        connection: c ? { provider: c.provider, mailbox_email: c.mailbox_email, status: c.status, connected_at: c.connected_at, last_event_at: c.last_event_at } : null,
      };
    }),
  );

  // ---- connect (Admin): a sign-in link; the connection is confirmed after the person comes back ----
  app.post("/mail/connect", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      if (!mail.provider || !mail.appUrl) throw mailOff();
      let link: { redirectUrl: string; connectedAccountId: string };
      try {
        link = await mail.provider.connectLink(mm.businessId, `${mail.appUrl.replace(/\/$/, "")}/settings/integrations?mail=back`);
      } catch (e) {
        // Set-up only: show the service's own reason so a wrong setting can be found (it carries no mail data or keys).
        if (e instanceof MailServiceError) {
          throw new ApiError(502, "mail_unavailable", `The mailbox service refused to start the connection (${e.status}${e.reason ? `: ${e.reason}` : ""}).`, { provider_status: e.status });
        }
        throw mailDown();
      }
      await tx.query(
        `insert into public.mail_connections (business_id, provider, connected_account_id, status, connected_by)
         values ($1, 'gmail', $2, 'pending', $3)
         on conflict (business_id) do update set provider = 'gmail', connected_account_id = excluded.connected_account_id,
           mailbox_email = null, status = 'pending', connected_by = excluded.connected_by, connected_at = null, last_event_at = null`,
        [mm.businessId, link.connectedAccountId, user.id]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "mailbox", entityId: mm.businessId, action: "mailbox_connect_started", after: { provider: "gmail" } });
      return { redirect_url: link.redirectUrl };
    }),
  );

  // ---- confirm after the sign-in (Admin) ----
  app.post("/mail/connection/confirm", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      if (!mail.provider) throw mailOff();
      const c = await connection(tx, mm.businessId);
      if (!c || c.status === "disconnected") throw conflict("not_started", "Start with Connect Gmail.");
      let s: { active: boolean; email: string | null };
      try { s = await mail.provider.connectionStatus(c.connected_account_id, mm.businessId); } catch (e) {
        if (e instanceof MailServiceError) throw new ApiError(502, "mail_unavailable", `The mailbox service couldn't confirm the connection (${e.status}${e.reason ? `: ${e.reason}` : ""}).`, { provider_status: e.status });
        throw mailDown();
      }
      const status = s.active ? "connected" : "failed";
      // New-email alerts: switched on here, so every connected mailbox gets them (repeating is harmless).
      let alerts = "off";
      if (s.active) {
        try { await mail.provider.ensureNewMailTrigger(c.connected_account_id, mm.businessId); alerts = "on"; }
        catch (e) { alerts = e instanceof MailServiceError ? `off (${e.status}${e.reason ? `: ${e.reason}` : ""})` : "off"; }
      }
      await tx.query("update public.mail_connections set status = $2, mailbox_email = $3, connected_at = case when $2 = 'connected' then now() else connected_at end where business_id = $1",
        [mm.businessId, status, s.email]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "mailbox", entityId: mm.businessId, action: s.active ? "mailbox_connected" : "mailbox_connect_failed", after: { provider: c.provider, mailbox: s.email } });
      return { status, mailbox_email: s.email, new_mail_alerts: alerts };
    }),
  );

  // ---- disconnect (Admin) ----
  app.delete("/mail/connection", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin"]);
      const c = await connection(tx, mm.businessId);
      if (!c || c.status === "disconnected") return { status: "disconnected" };
      if (mail.provider) { try { await mail.provider.disconnect(c.connected_account_id); } catch { /* still disconnected here; Composio's side can be removed later */ } }
      await tx.query("update public.mail_connections set status = 'disconnected' where business_id = $1", [mm.businessId]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "mailbox", entityId: mm.businessId, action: "mailbox_disconnected", before: { mailbox: c.mailbox_email } });
      return { status: "disconnected" };
    }),
  );

  // ---- a client's emails, live (every role; nothing stored) ----
  app.get("/clients/:id/emails", READ_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const id = idParam(req);
      const { rows: cust } = await tx.query("select id from public.customers where id = $1 and business_id = $2", [id, mm.businessId]);
      if (!cust[0]) await notFoundLogged(tx, "customer_business", id, mm.businessId, user.id);
      const c = await connection(tx, mm.businessId);
      if (!mail.provider) return { state: "off", emails: [] };
      if (!c || c.status !== "connected") return { state: "not_connected", emails: [] };
      const { rows: contacts } = await tx.query<{ email: string }>(
        "select distinct lower(email) as email from public.contacts where business_id = $1 and customer_id = $2 and email is not null", [mm.businessId, id]);
      const emails = contacts.map((x) => x.email).filter((e) => SAFE_EMAIL.test(e)).slice(0, 10);
      if (!emails.length) return { state: "no_contact_email", emails: [] };
      const list = emails.join(" OR ");
      const query = `(from:(${list}) OR to:(${list})) newer_than:90d`;
      try {
        const items = await mail.provider.search(c.connected_account_id, mm.businessId, query, 25);
        return { state: "ok", mailbox_email: c.mailbox_email, emails: items };
      } catch { throw mailDown(); }
    }),
  );

  // ---- new client emails waiting for a person (every role reads) ----
  app.get("/mail/new", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const { rows } = await tx.query(
        `select mm.id, mm.customer_id, c.name as customer_name, mm.from_email, mm.received_at::text, mm.thread_id
           from public.mail_messages mm join public.customers c on c.id = mm.customer_id and c.business_id = mm.business_id
          where mm.business_id = $1 and mm.status = 'new' order by mm.received_at desc limit 50`, [mm.businessId]);
      return { emails: rows };
    }),
  );

  // ---- one new email's text, live, to read it and get an AI suggestion (every role) ----
  app.get("/mail/messages/:id", READ_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const id = idParam(req);
      const { rows } = await tx.query<{ provider_message_id: string; customer_id: string; status: string }>(
        "select provider_message_id, customer_id, status from public.mail_messages where id = $1 and business_id = $2", [id, mm.businessId]);
      if (!rows[0]) await notFoundLogged(tx, "mail_message_business", id, mm.businessId, user.id);
      const c = await connection(tx, mm.businessId);
      if (!mail.provider) throw mailOff();
      if (!c || c.status !== "connected") throw conflict("not_connected", "Connect the mailbox in Settings to read this email.");
      try {
        const msg = await mail.provider.message(c.connected_account_id, mm.businessId, rows[0]!.provider_message_id);
        return { id, customer_id: rows[0]!.customer_id, status: rows[0]!.status, email: msg };
      } catch { throw mailDown(); }
    }),
  );

  // ---- mark a new email handled: recorded (linked to the saved reply) or dismissed ----
  app.post("/mail/messages/:id/handled", WRITE_LIMIT, async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = idParam(req);
      const b = (req.body ?? {}) as Record<string, unknown>;
      if (typeof b !== "object" || Array.isArray(b)) throw bad("The request body must be a JSON object.");
      for (const k of Object.keys(b)) if (!["outcome", "response_id"].includes(k)) throw bad(`Unknown field: ${k}.`, k);
      const outcome = b.outcome;
      if (outcome !== "recorded" && outcome !== "dismissed") throw bad("outcome must be recorded or dismissed.", "outcome");
      const responseId = typeof b.response_id === "string" ? b.response_id : null;
      if (outcome === "recorded" && (!responseId || !UUID.test(responseId))) throw bad("Give the saved reply's id.", "response_id");
      const { rows } = await tx.query<{ status: string; customer_id: string }>(
        "select status, customer_id from public.mail_messages where id = $1 and business_id = $2 for update", [id, mm.businessId]);
      if (!rows[0]) await notFoundLogged(tx, "mail_message_business", id, mm.businessId, user.id);
      if (rows[0]!.status !== "new") throw conflict("already_handled", "This email was already handled.");
      if (responseId) {
        const { rows: r } = await tx.query("select 1 from public.customer_responses where id = $1 and business_id = $2 and customer_id = $3", [responseId, mm.businessId, rows[0]!.customer_id]);
        if (!r[0]) throw bad("That reply isn't for this client.", "response_id");
      }
      await tx.query("update public.mail_messages set status = $2, response_id = $3, handled_by = $4, handled_at = now() where id = $1", [id, outcome, responseId, user.id]);
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "mail_message", entityId: id, action: outcome === "recorded" ? "client_email_recorded" : "client_email_dismissed", after: { response_id: responseId } });
      return { id, status: outcome };
    }),
  );

  // ---- Composio webhook: signed; stores a marker only for a client's email. No user, no content. ----
  // Its own scope keeps the raw body for the signature check without changing how other routes read JSON.
  app.register(async (scope) => {
    scope.removeContentTypeParser("application/json");
    scope.addContentTypeParser("application/json", { parseAs: "string", bodyLimit: 256 * 1024 }, (req, body, done) => {
      (req as unknown as { rawBody: string }).rawBody = body as string;
      try { done(null, body ? JSON.parse(body as string) : {}); } catch { done(null, {}); }
    });
    scope.post("/webhooks/composio", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, async (req, reply) => {
      const raw = (req as unknown as { rawBody?: string }).rawBody ?? "";
      if (!mail.webhookSecret || !verifyWebhook(req.headers as Record<string, string>, raw, mail.webhookSecret)) {
        reply.status(401);
        return { code: "unauthorized", message: "Not signed.", details: null };
      }
      const e = readNewMailEvent(req.body);
      if (!e) return { kept: false };
      const c = await db.connect();
      try {
        await c.query("begin");
        await c.query("select set_config('statement_timeout', '10s', true)");
        const { rows } = await c.query<{ id: string | null }>("select private.mail_event($1, $2, $3, $4, $5::timestamptz) as id",
          [e.connectedAccountId, e.messageId, e.threadId, e.from, e.receivedAt]);
        await c.query("commit");
        return { kept: Boolean(rows[0]?.id) };
      } catch (err) {
        await c.query("rollback").catch(() => undefined);
        req.log.warn("mail webhook could not be stored");
        throw err;
      } finally {
        c.release();
      }
    });
  });
}
