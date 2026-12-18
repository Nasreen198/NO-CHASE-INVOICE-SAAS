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
import { aiFailureText, lockLines, parseReword, parseSuggestion, redact, replyBlock, REWORD_SYSTEM, SUGGEST_SYSTEM, unlockLines, type AiAnswer, type AiConfig } from "./ai.js";
import { toDecimal } from "./money.js";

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
/**
 * What clients owe, per currency, from open invoices with a positive balance (exact minor units). "today" (the
 * business's date) is worked out once, not per invoice row (audit M7-08). customerFilter: "" for all clients, or a
 * condition on the second parameter for one client.
 */
const owedSql = (customerFilter: string) => `
  with today as (select (now() at time zone time_zone)::date as d from public.businesses where id = $1)
  select i.customer_id, i.currency::text as currency, i.currency_exponent as exponent,
         sum(b.balance_minor)::text as balance_minor, count(*)::int as invoices,
         max(greatest(t.d - i.due_date, 0))::int as max_days_late
    from public.invoices i join public.invoice_balances b on b.invoice_id = i.id, today t
   where i.business_id = $1 and i.lifecycle = 'open' and b.balance_minor > 0 ${customerFilter}
   group by i.customer_id, i.currency, i.currency_exponent`;

export function registerM7(app: FastifyInstance, h: M7Helpers) {
  const { asUser, requireRole, ai } = h;
  const AI_WRITE = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };
  const aiOff = () => new ApiError(503, "ai_off", "AI help isn't set up. Choose the details yourself; everything else works as usual.");
  const aiDown = (e: unknown, instead: string) => new ApiError(503, "ai_unavailable", aiFailureText(e, instead));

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
  /** Records how the call went, with the model and token counts (FR-23); never any text. */
  const markCall = (req: FastifyRequest, id: string, ok: boolean, a?: AiAnswer) =>
    asUser(req, (tx) => tx.query("select private.ai_call_result($1::uuid, $2, $3, $4, $5)",
      [id, ok, a?.model ?? null, a?.tokensIn ?? null, a?.tokensOut ?? null])).catch(() => undefined);

  // =============================================================== Clients list (D51)
  app.get("/clients/overview", async (req) =>
    asUser(req, async (tx, _user, m) => {
      const mm = requireRole(m, ["admin", "member", "viewer"]);
      const q = qp(req);
      const limit = Math.min(Math.max(Number.parseInt(q.limit ?? "100", 10) || 100, 1), 500);
      const offset = Math.max(Number.parseInt(q.offset ?? "0", 10) || 0, 0);
      const search = q.q?.trim() ? `%${q.q.trim().slice(0, 100).replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
      const { rows } = await tx.query(
        // Every figure is worked out once per business and joined (no per-client sub-queries; audit M7-08).
        `with owed_cur as (${owedSql("")}),
              owed as (
                select customer_id,
                       json_agg(json_build_object('currency', currency, 'exponent', exponent, 'balance_minor', balance_minor, 'invoices', invoices) order by currency) as owed,
                       sum(invoices)::int as open_invoices, max(max_days_late)::int as max_days_late
                  from owed_cur group by customer_id),
              last_sent as (
                select distinct on (r.customer_id) r.customer_id, d.attempted_at, r.channel::text as channel
                  from public.deliveries d join public.reminders r on r.id = d.reminder_id and r.business_id = d.business_id
                 where d.business_id = $1 and d.result::text = 'sent'
                 order by r.customer_id, d.attempted_at desc),
              last_reply as (
                select customer_id, max(received_on) as received_on from public.customer_responses where business_id = $1 group by customer_id),
              tasks as (
                select customer_id, count(*)::int as n from public.followup_tasks where business_id = $1 and done_at is null group by customer_id),
              open_rem as (
                select distinct on (customer_id) customer_id, status::text as status from public.reminders
                 where business_id = $1 and status in ('draft', 'blocked', 'approved', 'queued', 'failed')
                 order by customer_id, created_at desc)
         select c.id, c.name, k.email, coalesce(k.opted_out, false) as opted_out,
                coalesce(o.owed, '[]'::json) as owed, coalesce(o.open_invoices, 0) as open_invoices, coalesce(o.max_days_late, 0) as max_days_late,
                ls.attempted_at::text as last_reminder_at, ls.channel as last_reminder_channel,
                lr.received_on::text as last_reply_on, coalesce(t.n, 0) as open_tasks, orm.status as open_reminder
           from public.customers c
           left join public.contacts k on k.customer_id = c.id and k.business_id = c.business_id and k.is_billing
           left join owed o on o.customer_id = c.id
           left join last_sent ls on ls.customer_id = c.id
           left join last_reply lr on lr.customer_id = c.id
           left join tasks t on t.customer_id = c.id
           left join open_rem orm on orm.customer_id = c.id
          where c.business_id = $1 and ($2::text is null or c.name ilike $2)
          order by coalesce(o.max_days_late, 0) desc, lower(c.name), c.id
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
      const { rows: c } = await tx.query<{ id: string; name: string; address: string | null; created_at: string }>(
        "select id, name, address, created_at::text from public.customers where id = $1 and business_id = $2", [id, mm.businessId]);
      if (!c[0]) await notFoundLogged(tx, "customer_business", id, mm.businessId, user.id);
      const ctx = await businessContext(tx, mm.businessId);

      const { rows: contacts } = await tx.query(
        `select id, name, email, phone_e164, is_billing, opted_out, opted_out_at::text, opted_out_reason,
                preferred_channel::text, whatsapp_opt_in_at::text, whatsapp_opted_out_at::text, whatsapp_opt_in_source, whatsapp_opt_in_wording,
                whatsapp_opted_out_source, coalesce(whatsapp_opt_out_message_id, '') like 'sim.%' as whatsapp_opt_out_simulated
           from public.contacts where business_id = $1 and customer_id = $2 order by is_billing desc, created_at`, [mm.businessId, id]);
      const { rows: inv } = await tx.query<{ id: string }>(
        `select i.id, i.invoice_number, i.currency::text as currency, i.currency_exponent, i.total_minor::text, b.balance_minor::text,
                i.issue_date::text, i.due_date::text, i.po_number, i.lifecycle::text as lifecycle
           from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
          where i.business_id = $1 and i.customer_id = $2
          order by (i.lifecycle = 'open') desc, i.due_date nulls last, i.invoice_number limit 500`, [mm.businessId, id]);
      const ev = await evaluateInvoices(tx, mm.businessId, inv.map((r) => r.id), ctx);
      const invoices = inv.map((r) => ({ ...r, ...evaluationJson(ev.get(r.id)!) }));
      const { rows: owed } = await tx.query(`select currency, exponent, balance_minor, invoices, max_days_late from (${owedSql("and i.customer_id = $2")}) o order by currency`, [mm.businessId, id]);
      const { rows: reminders } = await tx.query(
        `select r.id, r.status::text, r.channel::text, r.subject, r.recipient, r.created_at::text, r.sent_at::text, r.block_reason,
                (select d.delivery_status from public.deliveries d where d.reminder_id = r.id and d.business_id = r.business_id
                  and d.channel = r.channel order by d.attempted_at desc limit 1) as delivery_status,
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
      // gap report A4: the promises recorded for this client's invoices (the "Latest promise" figure reads these, not replies)
      const { rows: promises } = await tx.query(
        `select p.id, p.promised_date::text, p.status::text, p.amount_minor::text, p.created_at::text,
                i.id as invoice_id, i.invoice_number, i.currency::text as currency, i.currency_exponent
           from public.promises p join public.invoices i on i.id = p.invoice_id and i.business_id = p.business_id
          where p.business_id = $1 and i.customer_id = $2 order by p.created_at desc limit 10`, [mm.businessId, id]);
      return { client: c[0], today: ctx.today, contacts, owed, invoices, reminders, replies, tasks, promises };
    }),
  );

  // =============================================================== AI: what does this reply mean? (FR-17 P1)
  // Suggests only. Nothing is stored except the call count; the person confirms through POST /responses.
  app.post("/responses/suggest", AI_WRITE, async (req) => {
    const { text, facts } = await asUser(req, async (tx, user, m) => {
      const mm = requireRole(m, ["admin", "member"]);
      const b = (req.body ?? {}) as Record<string, unknown>;
      if (typeof b !== "object" || Array.isArray(b)) throw bad("The request body must be a JSON object.");
      for (const k of Object.keys(b)) if (k !== "text" && k !== "customer_id") throw bad(`Unknown field: ${k}.`, k);
      const t = typeof b.text === "string" ? b.text.trim() : "";
      if (t.length < 3 || t.length > 4000) throw bad("Paste the client's reply (3 to 4,000 characters).", "text");
      // Facts for "the 20th" and "half" (FR-17 AC1, audit M7-10): today's date and the client's open invoices
      // (number, currency, balance). No names, emails or other client data.
      const ctx = await businessContext(tx, mm.businessId);
      const lines = [`Today: ${ctx.today}`];
      if (b.customer_id !== undefined) {
        const cid = typeof b.customer_id === "string" && UUID.test(b.customer_id) ? b.customer_id : null;
        if (!cid) throw bad("Client: please check this value.", "customer_id");
        const { rows: c } = await tx.query("select 1 from public.customers where id = $1 and business_id = $2", [cid, mm.businessId]);
        if (!c[0]) await notFoundLogged(tx, "customer_business", cid, mm.businessId, user.id);
        const { rows: inv } = await tx.query<{ invoice_number: string; currency: string; currency_exponent: number; balance_minor: string; due_date: string | null }>(
          `select i.invoice_number, i.currency::text as currency, i.currency_exponent, b.balance_minor::text, i.due_date::text
             from public.invoices i join public.invoice_balances b on b.invoice_id = i.id
            where i.business_id = $1 and i.customer_id = $2 and i.lifecycle = 'open' and b.balance_minor > 0
            order by i.due_date nulls last limit 20`, [mm.businessId, cid]);
        for (const i of inv) lines.push(`Open invoice ${i.invoice_number}: ${i.currency} ${toDecimal(i.balance_minor, i.currency_exponent)} due${i.due_date ? ` (was due ${i.due_date})` : ""}`);
      }
      return { text: t, facts: lines.join("\n") };
    });
    if (!ai.provider) throw aiOff();
    const safe = redact(text);
    const callId = await takeSlot(req, "reply_suggestion");
    let answer: AiAnswer;
    try {
      answer = await ai.provider.complete(SUGGEST_SYSTEM, replyBlock(safe, facts));
    } catch (e) {
      await markCall(req, callId, false);
      throw aiDown(e, "Or choose the details yourself; everything else works as usual.");
    }
    const suggestion = parseSuggestion(answer.text, safe);
    await markCall(req, callId, suggestion.category !== null || suggestion.possible_opt_out, answer);
    return { suggestion, redacted_text: safe };
  });

  // =============================================================== AI: friendlier wording for a draft (FR-12 P1)
  // Every line with a fact is locked whole before the text leaves; the result is fact-checked. Nothing is saved: the person uses it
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
      if (rows[0]!.facts_snapshot.recipient?.channel === "whatsapp") throw new ApiError(409, "whatsapp_fixed_wording", "A WhatsApp reminder uses fixed wording; AI can't reword it.");
      if (!["draft", "blocked"].includes(rows[0]!.status)) throw new ApiError(409, "not_editable", "Only an open draft can be reworded.");
      return { ...rows[0]!, businessId: mm.businessId };
    });
    if (!ai.provider) throw aiOff();
    const names = [d.customer_name, d.business_name, d.facts_snapshot.recipient?.name ?? "", d.facts_snapshot.customer?.name ?? ""];
    const locked = lockLines(d.body, names);
    const callId = await takeSlot(req, "wording");
    let answer: AiAnswer;
    try {
      answer = await ai.provider.complete(REWORD_SYSTEM, locked.text);
    } catch (e) {
      await markCall(req, callId, false);
      throw aiDown(e, "Your wording stays as it is.");
    }
    const rewritten = parseReword(answer.text);
    const body = rewritten ? unlockLines(rewritten, locked) : null;
    if (!body) {
      await markCall(req, callId, false, answer);
      throw new ApiError(422, "ai_changed_facts", "The AI's wording moved or changed a line with a fact, or added a number, deadline, fee or threat, so it wasn't used. The original wording stays.");
    }
    const checks = await asUser(req, (tx) => checkDraft(tx, d.businessId, d.facts_snapshot, d.subject, body));
    await markCall(req, callId, checks.ok, answer);
    return { body, checks };
  });

}
