/**
 * Milestone 7 routes: the Clients page (D51) and AI help (FR-17 suggestion, FR-12 wording, FR-23 cap).
 * Read routes never write. Roles are checked before any input is read. Amounts stay per currency (never summed across
 * currencies, no FX). The AI only suggests: nothing is changed until a person confirms through the normal routes.
 */
import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Tx } from "./db.js";
import { ApiError } from "./errors.js";
import { notFoundLogged } from "./routes-m2.js";
import { businessContext, evaluateInvoices, evaluationJson } from "./status.js";
import { checkDraft } from "./reminders.js";
import type { FactsSnapshot } from "./templates.js";
import { lockFacts, parseReword, parseSuggestion, redact, REWORD_SYSTEM, SUGGEST_SYSTEM, unlockFacts, type AiConfig } from "./ai.js";

type Role = "admin" | "member" | "viewer";
interface Membership { businessId: string; role: Role }
export interface M7Helpers {
  asUser: <T>(req: FastifyRequest, fn: (tx: Tx, user: { id: string }, m: Membership | null) => Promise<T>) => Promise<T>;
  requireRole: (m: Membership | null, roles: Role[]) => Membership;
  ai: AiConfig;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (message: string, field?: string) => new ApiError(400, "validation_failed", message, field ? { field } : undefined);
const qp = (req: FastifyRequest) => Object.fromEntries(Object.entries(req.query as Record<string, string | string[] | undefined>)
  .map(([k, v]) => [k, Array.isArray(v) ? v[0] : v])) as Record<string, string | undefined>;

/** What each client owes, per currency, from open invoices with a positive balance (exact minor units). */
const OWED_SQL = `
  select i.customer_id, i.currency::text as currency, i.currency_exponent as exponent,
         sum(b.balance_minor)::text as balance_minor, count(*)::int as invoices,
         max(greatest((select (now() at time zone bz.time_zone)::date from public.businesses bz where bz.id = i.business_id) - i.due_date, 0))::int as max_days_late
    from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
   where i.business_id = $1 and i.lifecycle = 'open' and b.balance_minor > 0
   group by i.customer_id, i.currency, i.currency_exponent`;

export function registerM7(app: FastifyInstance, h: M7Helpers) {
  const { asUser, requireRole, ai } = h;
  const AI_WRITE = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };
  const aiOff = () => new ApiError(503, "ai_off", "AI help isn't set up. Choose the details yourself; everything else works as usual.");
  const aiDown = () => new ApiError(503, "ai_unavailable", "AI help isn't available right now. Choose the details yourself; everything else works as usual.");

  /** Takes one AI slot for my business (FR-23, D15) in its own short transaction; the AI call happens outside it. */
  const takeSlot = async (req: FastifyRequest, kind: "reply_suggestion" | "wording") => {
    const r = await asUser(req, async (tx) => {
      const { rows } = await tx.query<{ ok: boolean; reason: string | null; used_today: number; business_limit: number; call_id: string | null }>(
        "select ok, reason, used_today, business_limit, call_id::text as call_id from private.ai_take_slot($1)", [kind]);
      return rows[0]!;
    });
    if (!r.ok) {
      throw new ApiError(429, "ai_limit", r.reason === "business_limit"
        ? `Today's AI help is used up (${r.business_limit} a day for your business). Choose the details yourself; it resets tomorrow.`
        : "AI help is used up for today across NoChase. Choose the details yourself; it resets tomorrow.");
    }
    return r.call_id!;
  };
  const markCall = (req: FastifyRequest, id: string, ok: boolean) =>
    asUser(req, (tx) => tx.query("select private.ai_call_result($1::uuid, $2)", [id, ok])).catch(() => undefined);

  // =============================================================== Clients list (D51)
  app.get("/clients/overview", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const q = qp(req);
      const limit = Math.min(Math.max(Number.parseInt(q.limit ?? "100", 10) || 100, 1), 500);
      const offset = Math.max(Number.parseInt(q.offset ?? "0", 10) || 0, 0);
      const search = q.q?.trim() ? `%${q.q.trim().slice(0, 100).replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
      const { rows } = await tx.query(
        `with owed as (${OWED_SQL}),
              base as (
                select c.id, c.name from public.customers c
                 where c.business_id = $1 and ($2::text is null or c.name ilike $2))
         select b.id, b.name,
                k.email, coalesce(k.opted_out, false) as opted_out,
                coalesce((select json_agg(json_build_object('currency', o.currency, 'exponent', o.exponent, 'balance_minor', o.balance_minor, 'invoices', o.invoices) order by o.currency)
                            from owed o where o.customer_id = b.id), '[]'::json) as owed,
                coalesce((select sum(o.invoices) from owed o where o.customer_id = b.id), 0)::int as open_invoices,
                coalesce((select max(o.max_days_late) from owed o where o.customer_id = b.id), 0)::int as max_days_late,
                (select max(d.attempted_at)::text from public.deliveries d join public.reminders r on r.id = d.reminder_id and r.business_id = d.business_id
                  where d.business_id = $1 and r.customer_id = b.id and d.result::text = 'sent') as last_reminder_at,
                (select max(cr.received_on)::text from public.customer_responses cr where cr.business_id = $1 and cr.customer_id = b.id) as last_reply_on,
                (select count(*)::int from public.followup_tasks t where t.business_id = $1 and t.customer_id = b.id and t.done_at is null) as open_tasks,
                (select r.status::text from public.reminders r where r.business_id = $1 and r.customer_id = b.id
                    and r.status in ('draft', 'blocked', 'approved', 'queued', 'failed') order by r.created_at desc limit 1) as open_reminder
           from base b
           left join public.contacts k on k.customer_id = b.id and k.business_id = $1 and k.is_billing
          order by max_days_late desc, lower(b.name), b.id
          limit $3 offset $4`,
        [mm.businessId, search, limit, offset]);
      const { rows: n } = await tx.query<{ n: number }>(
        "select count(*)::int as n from public.customers c where c.business_id = $1 and ($2::text is null or c.name ilike $2)", [mm.businessId, search]);
      return { clients: rows, total: n[0]!.n, limit, offset };
    }),
  );

  // =============================================================== One client (D51)
  app.get("/clients/:id", async (req) =>
    asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const id = (req.params as Record<string, string>).id ?? "";
      if (!UUID.test(id)) throw bad("Id: please check this value.", "id");
      const { rows: c } = await tx.query<{ id: string; name: string; created_at: string }>(
        "select id, name, created_at::text from public.customers where id = $1 and business_id = $2", [id, mm.businessId]);
      if (!c[0]) await notFoundLogged(tx, "customer_business", id, mm.businessId, user.id);
      const ctx = await businessContext(tx, mm.businessId);

      const { rows: contacts } = await tx.query(
        `select id, name, email, phone_e164, is_billing, opted_out, opted_out_at::text, opted_out_reason,
                preferred_channel::text, whatsapp_opt_in_at::text, whatsapp_opted_out_at::text
           from public.contacts where business_id = $1 and customer_id = $2 order by is_billing desc, created_at`, [mm.businessId, id]);
      const { rows: inv } = await tx.query<{ id: string }>(
        `select i.id, i.invoice_number, i.currency::text as currency, i.currency_exponent, i.total_minor::text, b.balance_minor::text,
                i.issue_date::text, i.due_date::text, i.po_number, i.lifecycle::text as lifecycle
           from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
          where i.business_id = $1 and i.customer_id = $2
          order by (i.lifecycle = 'open') desc, i.due_date nulls last, i.invoice_number limit 500`, [mm.businessId, id]);
      const ev = await evaluateInvoices(tx, mm.businessId, inv.map((r) => r.id), ctx);
      const invoices = inv.map((r) => ({ ...r, ...evaluationJson(ev.get(r.id)!) }));
      const { rows: owed } = await tx.query(`select currency, exponent, balance_minor, invoices, max_days_late from (${OWED_SQL}) o where o.customer_id = $2 order by currency`, [mm.businessId, id]);
      const { rows: reminders } = await tx.query(
        `select r.id, r.status::text, r.channel::text, r.subject, r.recipient, r.created_at::text, r.sent_at::text, r.block_reason,
                (select coalesce(array_agg(i.invoice_number order by i.invoice_number), '{}') from public.reminder_invoices ri
                   join public.invoices i on i.id = ri.invoice_id and i.business_id = ri.business_id where ri.reminder_id = r.id) as invoice_numbers,
                (select d.result::text from public.deliveries d where d.reminder_id = r.id and d.business_id = r.business_id order by d.attempted_at desc limit 1) as last_result
           from public.reminders r where r.business_id = $1 and r.customer_id = $2 and r.status <> 'cancelled'
          order by r.created_at desc limit 50`, [mm.businessId, id]);
      const { rows: replies } = await tx.query(
        `select r.id, r.category, r.received_on::text, r.note, r.actions, r.created_at::text,
                (select coalesce(array_agg(i.invoice_number order by i.invoice_number), '{}') from public.invoices i where i.id = any(r.invoice_ids) and i.business_id = r.business_id) as invoice_numbers
           from public.customer_responses r where r.business_id = $1 and r.customer_id = $2 order by r.created_at desc limit 50`, [mm.businessId, id]);
      const { rows: tasks } = await tx.query(
        `select id, kind, note, due_date::text, created_at::text, done_at::text from public.followup_tasks
          where business_id = $1 and customer_id = $2 and (done_at is null or done_at > now() - interval '30 days')
          order by (done_at is null) desc, created_at desc limit 50`, [mm.businessId, id]);
      return { client: c[0], today: ctx.today, contacts, owed, invoices, reminders, replies, tasks };
    }),
  );

  // =============================================================== AI: what does this reply mean? (FR-17 P1)
  // Suggests only. Nothing is stored except the call count; the person confirms through POST /responses.
  app.post("/responses/suggest", AI_WRITE, async (req) => {
    const text = await asUser(req, async (_tx, _user, m) => {
      requireRole(m, ["admin", "member"]);
      const b = (req.body ?? {}) as Record<string, unknown>;
      if (typeof b !== "object" || Array.isArray(b)) throw bad("The request body must be a JSON object.");
      for (const k of Object.keys(b)) if (k !== "text") throw bad(`Unknown field: ${k}.`, k);
      const t = typeof b.text === "string" ? b.text.trim() : "";
      if (t.length < 3 || t.length > 4000) throw bad("Paste the client's reply (3 to 4,000 characters).", "text");
      return t;
    });
    if (!ai.provider) throw aiOff();
    const safe = redact(text);
    const callId = await takeSlot(req, "reply_suggestion");
    let raw: string;
    try {
      raw = await ai.provider.complete(SUGGEST_SYSTEM, `<reply>\n${safe.replace(/<\/?reply>/gi, "")}\n</reply>`);
    } catch {
      await markCall(req, callId, false);
      throw aiDown();
    }
    const suggestion = parseSuggestion(raw, safe);
    await markCall(req, callId, suggestion.category !== null);
    return { suggestion, redacted_text: safe };
  });

  // =============================================================== AI: friendlier wording for a draft (FR-12 P1)
  // Every fact is locked before the text leaves; the result is fact-checked. Nothing is saved: the person uses it
  // with "Use this wording", which goes through the normal edit (PATCH /reminders/:id) and its checks.
  app.post("/reminders/:id/reword", AI_WRITE, async (req) => {
    const d = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const id = (req.params as Record<string, string>).id ?? "";
      if (!UUID.test(id)) throw bad("Id: please check this value.", "id");
      const { rows } = await tx.query<{ id: string; status: string; subject: string; body: string; facts_snapshot: FactsSnapshot; customer_name: string; business_name: string }>(
        `select r.id, r.status::text, r.subject, r.body, r.facts_snapshot, c.name as customer_name, b.name as business_name
           from public.reminders r join public.customers c on c.id = r.customer_id and c.business_id = r.business_id
           join public.businesses b on b.id = r.business_id
          where r.id = $1 and r.business_id = $2`, [id, mm.businessId]);
      if (!rows[0]) await notFoundLogged(tx, "reminder_business", id, mm.businessId, user.id);
      if (!["draft", "blocked"].includes(rows[0]!.status)) throw new ApiError(409, "not_editable", "Only an open draft can be reworded.");
      return { ...rows[0]!, businessId: mm.businessId };
    });
    if (!ai.provider) throw aiOff();
    const names = [d.customer_name, d.business_name, d.facts_snapshot.recipient?.name ?? "", d.facts_snapshot.customer?.name ?? ""];
    const locked = lockFacts(d.body, names);
    const callId = await takeSlot(req, "wording");
    let raw: string;
    try {
      raw = await ai.provider.complete(REWORD_SYSTEM, locked.text);
    } catch {
      await markCall(req, callId, false);
      throw aiDown();
    }
    const rewritten = parseReword(raw);
    const body = rewritten ? unlockFacts(rewritten, locked.text, locked.tokens) : null;
    if (!body) {
      await markCall(req, callId, false);
      throw new ApiError(422, "ai_changed_facts", "The AI's wording changed or added a fact, so it wasn't used. The original wording stays.");
    }
    const checks = await asUser(req, (tx) => checkDraft(tx, d.businessId, d.facts_snapshot, d.subject, body));
    await markCall(req, callId, checks.ok);
    return { body, checks };
  });

}
