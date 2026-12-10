/**
 * Milestone 10 routes (D67): one business mailbox, read through Composio. Read only; nothing is sent from it.
 * - Connect / status / disconnect: Admin connects; every role reads the status.
 * - Client emails: fetched live for the client's contact emails; never stored.
 * - New client emails: the signed webhook stores a small marker (no content); people record a reply or dismiss it.
 * Roles are checked before the body is read; another business's ids answer 404 and are logged.
 * Client emails are for Admins and the Accounts team only; Viewers see the mailbox status but no emails (D68 #5).
 * Calls to the mailbox service never run while a database connection is held (audit V10-A1): each route reads what
 * it needs in one short transaction, calls the service, then writes in a second short transaction if needed.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Db, Tx } from "./db.js";
import { ApiError, conflict } from "./errors.js";
import { writeAudit } from "./audit.js";
import { notFoundLogged } from "./routes-m2.js";
import { pauseApprovedReminders } from "./sending.js";
import { emailOf, eventTime, MailServiceError, outlookQuery, readNewMailEvent, verifyWebhook, type MailConfig, type MailProvider } from "./mail.js";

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
/** Set-up calls only: the service's own short reason (no mail data, no keys). */
const setupError = (what: string, e: unknown) =>
  e instanceof MailServiceError
    ? new ApiError(502, "mail_unavailable", `The mailbox service ${what} (${e.status}${e.reason ? `: ${e.reason}` : ""}).`, { provider_status: e.status })
    : mailDown();
/**
 * Addresses allowed into a Gmail search: letters or digits first in both parts (a leading "-" would mean NOT in
 * Gmail's search), then the usual characters; each one is quoted in the query (audit V10-A2).
 */
export const SAFE_EMAIL = /^[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}$/;
export function clientQuery(emails: string[]): string {
  const list = emails.map((e) => `"${e}"`).join(" OR ");
  return `(from:(${list}) OR to:(${list})) newer_than:90d`;
}

function idParam(req: FastifyRequest): string {
  const id = (req.params as Record<string, string>).id ?? "";
  if (!UUID.test(id)) throw bad("Id: please check this value.", "id");
  return id;
}

interface Conn { provider: string; connected_account_id: string; pending_account_id: string | null; mailbox_email: string | null; status: string; connected_at: string | null; last_event_at: string | null }
async function connection(tx: Tx, businessId: string, lock = false): Promise<Conn | null> {
  const { rows } = await tx.query<Conn>(
    `select provider, connected_account_id, pending_account_id, mailbox_email, status, connected_at::text, last_event_at::text
       from public.mail_connections where business_id = $1 ${lock ? "for update" : ""}`, [businessId]);
  return rows[0] ?? null;
}

/** The latest mailbox connect or disconnect (A1): mailbox_email is wiped by a new sign-in after a failed one. */
async function lastMailboxEvent(tx: Tx, businessId: string): Promise<{ action: string; mailbox: string | null } | null> {
  const { rows } = await tx.query<{ action: string; mailbox: string | null }>(
    `select action, after->>'mailbox' as mailbox from public.audit_events
      where business_id = $1 and entity = 'mailbox' and action in ('mailbox_connected', 'mailbox_disconnected')
      order by at desc limit 1`, [businessId]);
  return rows[0] ?? null;
}

export function registerM10(app: FastifyInstance, h: M10Helpers) {
  const { asUser, requireRole, mail, db } = h;
  // M10b: Gmail (M10) or Outlook; a business connects one of them
  type Kind = "gmail" | "outlook";
  const NAME: Record<Kind, string> = { gmail: "Gmail", outlook: "Outlook" };
  const adapter = (p: string | undefined): MailProvider | null => (p === "outlook" ? mail.outlook ?? null : mail.provider);
  const available = (): Kind[] => (["gmail", "outlook"] as Kind[]).filter((k) => adapter(k));
  const searchFor = (p: string, emails: string[]) => (p === "outlook" ? outlookQuery(emails) : clientQuery(emails));

  // ---- status (every role) ----
  app.get("/mail/connection", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const c = await connection(tx, mm.businessId);
      return {
        available: available().length > 0,
        providers: available(),
        connection: c ? { provider: c.provider, mailbox_email: c.mailbox_email, status: c.status, connected_at: c.connected_at, last_event_at: c.last_event_at } : null,
      };
    }),
  );

  // ---- connect (Admin): a sign-in link. A working mailbox keeps working until the new sign-in is confirmed (V10-A3). ----
  app.post("/mail/connect", WRITE_LIMIT, async (req) => {
    const mm = await asUser(req, async (_tx, _user, m) => requireRole(m, ["admin"]));
    const body = (req.body ?? {}) as Record<string, unknown>;
    const kind = (body.provider ?? "gmail") as Kind;
    if (kind !== "gmail" && kind !== "outlook") throw bad("Choose Gmail or Outlook.", "provider");
    const chosen = adapter(kind);
    if (!chosen || !mail.appUrl) throw mailOff();
    const current = await asUser(req, (tx) => connection(tx, mm.businessId));
    if (current && current.status === "connected" && current.provider !== kind) {
      throw conflict("other_mailbox_connected", `${NAME[current.provider as Kind] ?? current.provider} is connected. Disconnect it first (one business mailbox).`);
    }
    let link: { redirectUrl: string; connectedAccountId: string };
    try {
      link = await chosen.connectLink(mm.businessId, `${mail.appUrl.replace(/\/$/, "")}/settings/integrations?mail=back`);
    } catch (e) { throw setupError("refused to start the connection", e); }
    let replaced: string | null = null;
    let refused = false;
    const out = await asUser(req, async (tx, user) => {
      const c = await connection(tx, mm.businessId, true);
      // checked again under the lock: another Admin may have confirmed the other type meanwhile (V10b-1)
      if (c && c.status === "connected" && c.provider !== kind) { refused = true; return null; }
      if (c && c.status === "connected") {
        if (c.pending_account_id && c.pending_account_id !== link.connectedAccountId) replaced = c.pending_account_id;
        await tx.query("update public.mail_connections set pending_account_id = $2 where business_id = $1", [mm.businessId, link.connectedAccountId]);
      } else {
        // a sign-in that was started but never confirmed keeps no access at Composio (V10b-6)
        if (c && c.connected_account_id !== link.connectedAccountId) replaced = c.status === "disconnected" ? null : c.connected_account_id;
        await tx.query(
          `insert into public.mail_connections (business_id, provider, connected_account_id, status, connected_by)
           values ($1, $4, $2, 'pending', $3)
           on conflict (business_id) do update set provider = excluded.provider, connected_account_id = excluded.connected_account_id, pending_account_id = null,
             mailbox_email = null, status = 'pending', connected_by = excluded.connected_by, connected_at = null, last_event_at = null`,
          [mm.businessId, link.connectedAccountId, user.id, kind]);
      }
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "mailbox", entityId: mm.businessId, action: "mailbox_connect_started", after: { provider: kind } });
      return { redirect_url: link.redirectUrl };
    });
    if (refused) {
      try { await chosen.disconnect(link.connectedAccountId); } catch { /* the unused link expires at Composio */ }
      throw conflict("other_mailbox_connected", "Another mailbox was connected meanwhile. Disconnect it first (one business mailbox).");
    }
    if (replaced) { try { await (adapter("gmail") ?? adapter("outlook"))?.disconnect(replaced); } catch { /* best effort */ } }
    return out!;
  });

  // ---- confirm after the sign-in, or check the connection (Admin) ----
  app.post("/mail/connection/confirm", WRITE_LIMIT, async (req) => {
    const first = await asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin"]);
      return { mm, c: await connection(tx, mm.businessId) };
    });
    const { mm, c } = first;
    if (!c || c.status === "disconnected") throw conflict("not_started", "Start with Connect.");
    const chosen = adapter(c.provider);
    if (!chosen) throw mailOff();
    // a new sign-in waiting (reconnect), else the current one
    const target = c.pending_account_id ?? c.connected_account_id;
    let s: { active: boolean; email: string | null };
    try { s = await chosen.connectionStatus(target, mm.businessId); } catch (e) { throw setupError("couldn't confirm the connection", e); }
    let alerts = "off";
    if (s.active) {
      try { await chosen.ensureNewMailTrigger(target, mm.businessId); alerts = "on"; }
      catch (e) { alerts = e instanceof MailServiceError ? `off (${e.status}${e.reason ? `: ${e.reason}` : ""})` : "off"; }
    }
    // the old sign-in is replaced only once the new one works
    let oldToRevoke: string | null = null;
    let paused = 0;
    const result = await asUser(req, async (tx, user) => {
      const now = await connection(tx, mm.businessId, true);
      if (!now) throw conflict("not_started", "Start with Connect.");
      if (c.pending_account_id && now.pending_account_id === c.pending_account_id) {
        if (s.active) {
          oldToRevoke = now.connected_account_id;
          // a different mailbox replaces the connected one: approved reminders go back for review (gap report A1).
          // A mailbox that can't be identified counts as different.
          if (now.status === "connected" && (!s.email || !now.mailbox_email || s.email.toLowerCase() !== now.mailbox_email.toLowerCase())) {
            paused = await pauseApprovedReminders(tx, mm.businessId, user.id, "the connected mailbox changed");
          }
          await tx.query(`update public.mail_connections set connected_account_id = pending_account_id, pending_account_id = null, status = 'connected',
                            mailbox_email = coalesce($2, mailbox_email), connected_at = now(), connected_by = $3 where business_id = $1`, [mm.businessId, s.email, user.id]);
        } else {
          await tx.query("update public.mail_connections set pending_account_id = null where business_id = $1", [mm.businessId]);
        }
      } else {
        const status = s.active ? "connected" : "failed";
        // A new sign-in after a failed one wipes mailbox_email, so the mailbox that last worked comes from the audit
        // trail. After a disconnect nothing is approved from the old mailbox any more (that already paused them).
        if (s.active) {
          const last = await lastMailboxEvent(tx, mm.businessId);
          // A mailbox that can't be identified (either side) counts as different.
          if (last?.action === "mailbox_connected" && (!last.mailbox || !s.email || last.mailbox.toLowerCase() !== s.email.toLowerCase())) {
            paused = await pauseApprovedReminders(tx, mm.businessId, user.id, "the connected mailbox changed");
          }
        }
        await tx.query(`update public.mail_connections set status = $2, mailbox_email = coalesce($3, mailbox_email),
                          connected_at = case when $2 = 'connected' and status <> 'connected' then now() else connected_at end where business_id = $1`,
          [mm.businessId, status, s.email]);
      }
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "mailbox", entityId: mm.businessId, action: s.active ? "mailbox_connected" : "mailbox_connect_failed", after: { provider: c.provider, mailbox: s.email, new_mail_alerts: alerts } });
      const after = await connection(tx, mm.businessId);
      return { status: after?.status ?? "failed", mailbox_email: after?.mailbox_email ?? null, new_mail_alerts: alerts, ...(paused ? { paused_reminders: paused } : {}) };
    });
    if (oldToRevoke && oldToRevoke !== target) { try { await chosen.disconnect(oldToRevoke); } catch { /* the new one works; the old grant can be removed in Composio */ } }
    return result;
  });

  // ---- disconnect (Admin) ----
  app.delete("/mail/connection", WRITE_LIMIT, async (req) => {
    const { mm, c } = await asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin"]);
      return { mm, c: await connection(tx, mm.businessId) };
    });
    if (!c || c.status === "disconnected") return { status: "disconnected" };
    let revokeFailed = false;
    const was = adapter(c.provider) ?? mail.provider ?? mail.outlook ?? null;
    if (!was) revokeFailed = true;
    if (was) {
      for (const id of [c.connected_account_id, c.pending_account_id].filter((x): x is string => Boolean(x))) {
        try { await was.disconnect(id); } catch { revokeFailed = true; }
      }
    }
    return asUser(req, async (tx, user) => {
      await tx.query("update public.mail_connections set status = 'disconnected', pending_account_id = null where business_id = $1", [mm.businessId]);
      // approved reminders go back for review; a new mailbox never resumes them on its own (gap report A1).
      // Also after a failed connection: the mailbox that last worked is the one being dropped (M12 review).
      const was = c.status === "connected" || (await lastMailboxEvent(tx, mm.businessId))?.action === "mailbox_connected";
      const paused = was ? await pauseApprovedReminders(tx, mm.businessId, user.id, "the mailbox was disconnected") : 0;
      await writeAudit(tx, { businessId: mm.businessId, actor: user.id, entity: "mailbox", entityId: mm.businessId, action: "mailbox_disconnected", before: { mailbox: c.mailbox_email }, after: { revoke_failed: revokeFailed } });
      // the Admin is told when Composio couldn't be reached, so the access can be removed there (V10-A3)
      return { status: "disconnected", revoke_failed: revokeFailed, ...(paused ? { paused_reminders: paused } : {}) };
    });
  });

  // ---- a client's emails, live (every role; nothing stored) ----
  app.get("/clients/:id/emails", READ_LIMIT, async (req) => {
    const id = idParam(req);
    const first = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]); // client emails: not for Viewers (D68 #5, Nasreen 2026-11-30)
      const { rows: cust } = await tx.query("select id from public.customers where id = $1 and business_id = $2", [id, mm.businessId]);
      if (!cust[0]) await notFoundLogged(tx, "customer_business", id, mm.businessId, user.id);
      const c = await connection(tx, mm.businessId);
      // the billing contact first, then by age, so the same 10 are searched every time (V10-A11)
      const { rows: contacts } = await tx.query<{ email: string }>(
        `select lower(email) as email from public.contacts where business_id = $1 and customer_id = $2 and email is not null
          order by is_billing desc, created_at, id`, [mm.businessId, id]);
      return { mm, c, contacts };
    });
    if (!available().length) return { state: "off", emails: [] };
    if (!first.c || first.c.status !== "connected") return { state: "not_connected", emails: [] };
    const reader = adapter(first.c.provider);
    if (!reader) return { state: "off", emails: [] };
    const emails = [...new Set(first.contacts.map((x) => x.email))].filter((e) => SAFE_EMAIL.test(e)).slice(0, 10);
    if (!emails.length) return { state: "no_contact_email", emails: [] };
    try {
      const items = await reader.search(first.c.connected_account_id, first.mm.businessId, searchFor(first.c.provider, emails), 25);
      return { state: "ok", provider: first.c.provider, mailbox_email: first.c.mailbox_email, emails: items };
    } catch { throw mailDown(); }
  });

  // ---- new client emails waiting for a person (every role reads) ----
  app.get("/mail/new", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member"]); // client emails: not for Viewers (D68 #5, Nasreen 2026-11-30)
      const { rows } = await tx.query(
        `select mm.id, mm.customer_id, c.name as customer_name, mm.from_email, mm.received_at::text, mm.thread_id
           from public.mail_messages mm join public.customers c on c.id = mm.customer_id and c.business_id = mm.business_id
          where mm.business_id = $1 and mm.status = 'new' order by mm.received_at desc limit 50`, [mm.businessId]);
      return { emails: rows };
    }),
  );

  // ---- one new email's text, live, to read it and get an AI suggestion (every role) ----
  app.get("/mail/messages/:id", READ_LIMIT, async (req) => {
    const id = idParam(req);
    const first = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]); // client emails: not for Viewers (D68 #5, Nasreen 2026-11-30)
      const { rows } = await tx.query<{ provider_message_id: string; customer_id: string; status: string }>(
        "select provider_message_id, customer_id, status from public.mail_messages where id = $1 and business_id = $2", [id, mm.businessId]);
      if (!rows[0]) await notFoundLogged(tx, "mail_message_business", id, mm.businessId, user.id);
      return { mm, msg: rows[0]!, c: await connection(tx, mm.businessId) };
    });
    if (!first.c || first.c.status !== "connected") throw conflict("not_connected", "Connect the mailbox in Settings to read this email.");
    const reader = adapter(first.c.provider);
    if (!reader) throw mailOff();
    try {
      const msg = await reader.message(first.c.connected_account_id, first.mm.businessId, first.msg.provider_message_id);
      return { id, customer_id: first.msg.customer_id, status: first.msg.status, email: msg };
    } catch { throw first.c.provider === "outlook" ? new ApiError(502, "mail_unavailable", "This email couldn't be read from Outlook. It may have been moved or deleted there: read it in Outlook, then record or dismiss it here.") : mailDown(); }
  });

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
      // a dismissed email keeps no link (V10-A6)
      const responseId = outcome === "recorded" && typeof b.response_id === "string" ? b.response_id : null;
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
    // Gmail events are small: 64 KB is plenty, and unsigned requests are read only up to that (V10-A9)
    scope.addContentTypeParser("application/json", { parseAs: "string", bodyLimit: 64 * 1024 }, (req, body, done) => {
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
      if (!e.from) {
        // Outlook: find the business for this connection, then read the sender from Outlook (no connection held)
        if (!mail.outlook) return { kept: false };
        const k = await db.connect();
        let biz: string | null = null;
        try {
          await k.query("begin");
          biz = (await k.query<{ b: string | null }>("select private.mail_account_business($1) as b", [e.connectedAccountId])).rows[0]?.b ?? null;
          await k.query("commit");
        } catch (err) { await k.query("rollback").catch(() => undefined); throw err; } finally { k.release(); }
        if (!biz) return { kept: false };
        try {
          const m = await mail.outlook.message(e.connectedAccountId, biz, e.messageId);
          if (!m?.from) return { kept: false };
          e.from = emailOf(m.from);
          e.threadId = e.threadId ?? m.threadId;
          e.receivedAt = e.receivedAt ?? (m.date ? eventTime(m.date) : null);
        } catch (err) {
          // Only a passing problem (Outlook or Composio down, a timeout) asks Composio to retry; a message that is gone
          // or can't be read won't come back, so it is answered normally and kept nothing (V10b-3).
          const passing = (err instanceof MailServiceError && err.status >= 500) || (err instanceof Error && ["TimeoutError", "AbortError", "TypeError"].includes(err.name));
          if (passing) reply.status(502);
          return { kept: false };
        }
      }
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
