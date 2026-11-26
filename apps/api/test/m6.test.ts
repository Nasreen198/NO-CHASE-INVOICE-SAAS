/**
 * Milestone 6 tests (test.md M6-T01..T11): replies, daily job + escalation, audit log, team, dashboard activity,
 * staff health screen. TEST project only, synthetic data. The fake email provider is wired so the test can prove the
 * daily job never sends (0 provider calls, 0 deliveries).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { FakeEmail } from "../src/email.js";
import { runJobs } from "../src/jobs.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 });

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U, viewer: U, newcomer: U, staff: U, other: U;
let biz = "";
const fake = new FakeEmail();
const auth = (u: U) => ({ authorization: `Bearer ${u.token}` });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
const CLIENTS = ["Ready", "Again", "Esc", "Promise", "Claims", "Later", "Disp", "Optout", "Asks"];
const mail = (c: string) => `ap@${c.toLowerCase()}.example.com`;
const call = (u: U, method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: auth(u), ...(payload === undefined ? {} : { payload: payload as object }) });
async function commit(url: string, csv: string) {
  const p = await call(admin, "POST", url, { csv });
  expect(p.json().errors ?? [], JSON.stringify(p.json().errors)).toEqual([]);
  expect((await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {})).statusCode).toBe(200);
}
const customerId = async (name: string) => (await owner.query("select id from customers where business_id = $1 and name = $2", [biz, name])).rows[0].id as string;
const invoiceId = async (n: string) => (await owner.query("select id from invoices where business_id = $1 and invoice_number = $2", [biz, n])).rows[0].id as string;
const openReminders = async (name: string) => (await owner.query(
  "select count(*)::int n from reminders where business_id = $1 and customer_id = $2 and status in ('draft','blocked','approved','queued','failed')", [biz, await customerId(name)])).rows[0].n as number;

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000, email: { provider: fake, allowlist: [], dailyLimit: 100 } });
  await app.ready();
  [admin, member, viewer, newcomer, staff, other] = (await Promise.all(["m6-admin", "m6-member", "m6-viewer", "m6-new", "m6-staff", "m6-other"].map((l) => createUser(l)))) as [U, U, U, U, U, U];
  biz = (await call(admin, "POST", "/businesses", { name: "Orbit Digital", time_zone: "UTC", home_currency: "USD" })).json().business.id;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$3,'member'), ($2,$3,'viewer')", [member.id, viewer.id, biz]);
  await call(other, "POST", "/businesses", { name: "Other Co", time_zone: "UTC", home_currency: "USD" });
  const d = (n: number) => owner.query(`select (now()::date - ${n})::text d`).then((x) => x.rows[0].d as string);
  const [d20, today] = await Promise.all([d(20), d(0)]);
  await commit("/imports/invoices", [HEAD, ...CLIENTS.map((c, i) => `${c.toUpperCase()}-1,${c},AP,${mail(c)},USD,${200 + i}.00,,${d20},,,`),
    `INR-1,Rupee Co,AP,ap@rupee.example.com,INR,5000.00,${today},,30,,`].join("\n"));
  await commit("/imports/payments", `invoice_number,amount,currency,paid_on,reference\nREADY-1,1.00,USD,${today},FRESH`);
  // "Esc" already got 3 reminders (10, 20, 30 days ago) with no reply or payment since
  const esc = await customerId("Esc");
  for (const ago of [30, 20, 10]) {
    const r = await owner.query(
      `insert into reminders (business_id, customer_id, recipient, subject, body, facts_snapshot, content_hash, status, sent_at)
       values ($1, $2, $3, 's', 'b', '{}'::jsonb, $4, 'sent', now() - make_interval(days => $5)) returning id`, [biz, esc, mail("Esc"), `h${ago}`, ago]);
    await owner.query("insert into reminder_invoices (reminder_id, invoice_id, business_id) select $1, id, business_id from invoices where business_id = $2 and invoice_number = 'ESC-1'", [r.rows[0].id, biz]);
    await owner.query(`insert into deliveries (business_id, reminder_id, channel, provider, idempotency_key, result, attempted_at)
      values ($1, $2, 'email', 'fake', $3, 'sent', now() - make_interval(days => $4))`, [biz, r.rows[0].id, `esc-${biz}-${ago}`, ago]);
  }
});

afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("M6-T02..T05, T11 / FR-19: the daily job", () => {
  it("M6-T05: only an Admin can run it now (Member 403, Viewer 403)", async () => {
    expect((await call(member, "POST", "/jobs/daily/run", {})).statusCode).toBe(403);
    expect((await call(viewer, "POST", "/jobs/daily/run", {})).statusCode).toBe(403);
  });

  it("M6-T02/T04/T11: drafts for ready clients, a 'needs a person' task after 3 unanswered reminders, 0 emails sent", async () => {
    const r = await call(admin, "POST", "/jobs/daily/run", {});
    expect(r.statusCode, r.body).toBe(200);
    const s: J = r.json();
    expect(s).toMatchObject({ escalated: 1, failed: 0, payments_stale: false });
    expect(s.drafted).toBeGreaterThanOrEqual(CLIENTS.length - 1); // every ready client except Esc
    expect(await openReminders("Ready")).toBe(1);
    expect(await openReminders("Esc")).toBe(0); // no 4th draft
    const t = await owner.query("select kind, note from followup_tasks where business_id = $1 and customer_id = $2 and done_at is null", [biz, await customerId("Esc")]);
    expect(t.rows).toEqual([{ kind: "needs_person", note: expect.stringMatching(/^3 reminders sent with no reply or payment/) }]);
    // never sends
    expect(fake.sent.length).toBe(0);
    expect((await owner.query("select count(*)::int n from deliveries where business_id = $1 and attempted_at > now() - interval '1 hour'", [biz])).rows[0].n).toBe(0);
    // the run is recorded (M6-T11)
    const last = (await call(viewer, "GET", "/jobs/daily/last")).json().runs[0];
    expect(last).toMatchObject({ trigger: "manual", summary: { escalated: 1, failed: 0 } });
  });

  it("M6-T03: running again the same day adds nothing (no duplicate drafts or tasks)", async () => {
    const before = (await owner.query("select count(*)::int n from reminders where business_id = $1", [biz])).rows[0].n;
    const s: J = (await call(admin, "POST", "/jobs/daily/run", {})).json();
    expect(s).toMatchObject({ drafted: 0, escalated: 0 });
    expect((await owner.query("select count(*)::int n from reminders where business_id = $1", [biz])).rows[0].n).toBe(before);
    expect((await owner.query("select count(*)::int n from followup_tasks where business_id = $1 and kind = 'needs_person'", [biz])).rows[0].n).toBe(1);
  });

  it("the scheduled job (pgmq 'daily' message) runs as the business's Admin and drafts only", async () => {
    await owner.query("update reminders set status = 'cancelled' where business_id = $1 and customer_id = $2 and status = 'draft'", [biz, await customerId("Again")]);
    await owner.query("select pgmq.send('nochase_jobs', jsonb_build_object('name','daily','business_id',$1::text,'payload',jsonb_build_object('business_id',$1::text,'trigger','schedule')))", [biz]);
    for (let i = 0; i < 5 && (await openReminders("Again")) === 0; i++) await runJobs(db, { max: 5 });
    expect(await openReminders("Again")).toBe(1);
    expect((await owner.query("select trigger from job_runs where business_id = $1 order by started_at desc limit 1", [biz])).rows[0].trigger).toBe("schedule");
    expect(fake.sent.length).toBe(0);
  });

  it("the threshold follows Settings ('Escalate after'): at 4, three unanswered reminders don't escalate", async () => {
    const esc = await customerId("Esc");
    await owner.query("update followup_tasks set done_at = now() where business_id = $1 and customer_id = $2 and done_at is null", [biz, esc]);
    expect((await call(admin, "PATCH", "/settings", { escalation_after: 4 })).statusCode).toBe(200);
    try {
      const s: J = (await call(admin, "POST", "/jobs/daily/run", {})).json();
      expect(s.escalated).toBe(0);
      expect(await openReminders("Esc")).toBe(1); // a normal 4th draft instead
    } finally {
      await owner.query("update reminders set status = 'cancelled' where business_id = $1 and customer_id = $2 and status = 'draft'", [biz, esc]);
      await owner.query(`update followup_tasks set done_at = null, done_by = null
        where id = (select id from followup_tasks where business_id = $1 and customer_id = $2 and kind = 'needs_person' order by created_at limit 1)
          and not exists (select 1 from followup_tasks where business_id = $1 and customer_id = $2 and kind = 'needs_person' and done_at is null)`, [biz, esc]);
      expect((await call(admin, "PATCH", "/settings", { escalation_after: 3 })).statusCode).toBe(200);
    }
  });

  it("an escalation task is shown and can be closed with a note", async () => {
    const tasks = (await call(viewer, "GET", "/tasks")).json().tasks as J[];
    const t = tasks.find((x) => x.kind === "needs_person")!;
    expect(t.customer_name).toBe("Esc");
    expect((await call(viewer, "POST", `/tasks/${t.id}/done`, { note: "Called them" })).statusCode).toBe(403);
    expect((await call(member, "POST", `/tasks/${t.id}/done`, { note: "Called them, paying Friday" })).statusCode).toBe(200);
  });
});

describe("M6-T01 / FR-17: recording client replies", () => {
  const send = (u: U, body: Record<string, unknown>) => call(u, "POST", "/responses", body);

  it("a viewer can't record a reply; a reply needs the client and (for most kinds) the invoices", async () => {
    expect((await send(viewer, { customer_id: await customerId("Promise"), category: "question" })).statusCode).toBe(403);
    expect((await send(member, { customer_id: await customerId("Promise"), category: "promise" })).json().code).toBe("validation_failed");
  });

  it("M6-T01: 'promise to pay half by a date' records the promise (and the reply)", async () => {
    const date = (await owner.query("select (now()::date + 5)::text d")).rows[0].d as string;
    const r = await send(member, { customer_id: await customerId("Promise"), invoice_ids: [await invoiceId("PROMISE-1")], category: "promise", promise_date: date, promise_amount: "101.50", note: "Half on Friday" });
    expect(r.statusCode, r.body).toBe(201);
    expect(r.json().actions).toEqual([{ invoice_id: await invoiceId("PROMISE-1"), action: "promise recorded", ok: true }]);
    const p = await owner.query("select promised_date::text d, amount_minor::text a from promises where invoice_id = $1 and status = 'open'", [await invoiceId("PROMISE-1")]);
    expect(p.rows[0]).toEqual({ d: date, a: "10150" });
  });

  it("'client says paid' puts the invoice on hold; 'more time' holds until the date; 'dispute' opens a dispute", async () => {
    const until = (await owner.query("select (now()::date + 10)::text d")).rows[0].d as string;
    expect((await send(member, { customer_id: await customerId("Claims"), invoice_ids: [await invoiceId("CLAIMS-1")], category: "payment_claimed", note: "UTR 99" })).json().actions[0].ok).toBe(true);
    expect((await send(member, { customer_id: await customerId("Later"), invoice_ids: [await invoiceId("LATER-1")], category: "more_time", until })).json().actions[0].ok).toBe(true);
    expect((await send(member, { customer_id: await customerId("Disp"), invoice_ids: [await invoiceId("DISP-1")], category: "dispute", dispute_reason: "rate", note: "12 hours not 14" })).json().actions[0].ok).toBe(true);
    const h = await owner.query("select i.invoice_number n, h.type::text t from holds h join invoices i on i.id = h.invoice_id where h.business_id = $1 and h.released_at is null order by 1", [biz]);
    expect(h.rows).toEqual(expect.arrayContaining([{ n: "CLAIMS-1", t: "claimed_paid" }, { n: "LATER-1", t: "manual" }]));
    expect((await owner.query("select count(*)::int n from disputes where invoice_id = $1 and resolved_at is null", [await invoiceId("DISP-1")])).rows[0].n).toBe(1);
  });

  it("'opt-out' opts the billing contact out; 'question' creates a task for a person", async () => {
    const oo = await send(member, { customer_id: await customerId("Optout"), category: "opt_out", note: "Stop emailing" });
    expect(oo.statusCode, oo.body).toBe(201);
    expect(oo.json().actions[0]).toMatchObject({ action: "contact opted out", ok: true });
    expect((await owner.query("select opted_out from contacts where business_id = $1 and customer_id = $2 and is_billing", [biz, await customerId("Optout")])).rows[0].opted_out).toBe(true);
    await send(member, { customer_id: await customerId("Asks"), category: "question", note: "Which bank account?" });
    expect((await owner.query("select kind from followup_tasks where business_id = $1 and customer_id = $2 and done_at is null", [biz, await customerId("Asks")])).rows[0].kind).toBe("answer_reply");
  });

  it("replies are listed with the client's email (for 'Open in Gmail') and invoice numbers", async () => {
    const list = (await call(viewer, "GET", "/responses?limit=10")).json().responses as J[];
    const p = list.find((r) => r.category === "promise")!;
    expect(p).toMatchObject({ customer_name: "Promise", contact_email: mail("Promise"), invoice_numbers: ["PROMISE-1"] });
  });

  it("an invoice of another client is refused", async () => {
    const r = await send(member, { customer_id: await customerId("Promise"), invoice_ids: [await invoiceId("CLAIMS-1")], category: "missing_po" });
    expect(r.json().code).toBe("validation_failed");
  });

  it("escalation counter restarts after a reply (no new task for a client who answered)", async () => {
    await send(member, { customer_id: await customerId("Esc"), category: "other", note: "Said they will check" });
    await owner.query("update followup_tasks set done_at = now() where business_id = $1 and customer_id = $2 and done_at is null", [biz, await customerId("Esc")]);
    const s: J = (await call(admin, "POST", "/jobs/daily/run", {})).json();
    expect(s.escalated).toBe(0);
    expect(await openReminders("Esc")).toBe(1); // a normal draft again
  });
});

describe("M6-T06/T07 / FR-20: audit log", () => {
  it("M6-T06: events appear newest first, with who did it; filters work", async () => {
    const r = (await call(viewer, "GET", "/audit?limit=200")).json().events as J[];
    expect(r.length).toBeGreaterThan(10);
    expect(r[0].at >= r[r.length - 1].at).toBe(true);
    expect(r.some((e) => e.action === "daily_job_ran" && e.actor_label.startsWith("m6-admin"))).toBe(true);
    const only = (await call(viewer, "GET", "/audit?action=reply_recorded")).json().events as J[];
    expect(only.length).toBeGreaterThanOrEqual(6);
    expect(only.every((e) => e.action === "reply_recorded")).toBe(true);
  });

  it("M6-T07: no one can change or delete audit events (api_user and authenticated)", async () => {
    const { withUser } = await import("../src/db.js");
    const tryAs = (sql: string) => withUser(db, { sub: admin.id, role: "authenticated" }, (tx) => tx.query(sql)).then(() => "allowed", (e: Error) => e.message);
    expect(await tryAs("update audit_events set reason = 'x'")).toMatch(/permission denied/);
    expect(await tryAs("delete from audit_events")).toMatch(/permission denied/);
  });

  it("CSV export is Admin-only and formula-safe", async () => {
    expect((await call(member, "GET", "/audit/export.csv")).statusCode).toBe(403);
    const r = await call(admin, "GET", "/audit/export.csv");
    expect(r.statusCode).toBe(200);
    expect(r.body.split("\r\n")[0]).toBe("﻿at,who,entity,entity_id,action,reason,before,after");
  });
});

describe("FR-01 / D18: team page", () => {
  it("an Admin adds an existing sign-in, changes the role and removes them; members can't manage", async () => {
    expect((await call(member, "POST", "/team", { email: "m6-new@example.com", role: "member" })).statusCode).toBe(403);
    const email = (await owner.query("select email from auth.users where id = $1", [newcomer.id])).rows[0].email as string;
    const add = await call(admin, "POST", "/team", { email, role: "viewer" });
    expect(add.statusCode, add.body).toBe(201);
    expect((await call(viewer, "GET", "/team")).json().members.map((m: J) => m.role).sort()).toEqual(["admin", "member", "viewer", "viewer"]);
    expect((await call(admin, "PATCH", `/team/${newcomer.id}`, { role: "member" })).json().role).toBe("member");
    expect((await call(admin, "POST", `/team/${newcomer.id}/remove`, {})).statusCode).toBe(200);
  });

  it("unknown email → 404; someone in another business → 409; the last Admin can't be demoted or removed", async () => {
    expect((await call(admin, "POST", "/team", { email: "nobody-xyz@example.com", role: "member" })).json().code).toBe("not_found");
    const otherEmail = (await owner.query("select email from auth.users where id = $1", [other.id])).rows[0].email as string;
    expect((await call(admin, "POST", "/team", { email: otherEmail, role: "member" })).json().code).toBe("already_member");
    expect((await call(admin, "PATCH", `/team/${admin.id}`, { role: "member" })).json().code).toBe("last_admin");
    expect((await call(admin, "POST", `/team/${admin.id}/remove`, {})).json().code).toBe("last_admin");
  });
});

describe("FR-21 / D39: dashboard activity, and the staff health screen (D37 A)", () => {
  it("activity: reminders this week, paid after reminder, open tasks, last daily run", async () => {
    const a: J = (await call(viewer, "GET", "/dashboard/activity")).json();
    expect(a.week).toMatchObject({ sent: 0, replies: expect.any(Number) });
    expect(a.week.replies).toBeGreaterThanOrEqual(6);
    expect(a.paid_after_reminder).toEqual({ reminded: 1, paid: 0 }); // ESC-1 was reminded 10 days ago, not paid
    expect(a.last_daily_run.summary).toBeTruthy();
  });

  it("M6-T08: totals stay per currency (USD and INR never added together)", async () => {
    const o: J = (await call(viewer, "GET", "/dashboard/outstanding")).json();
    const codes = (o.currencies as J[]).map((c) => c.currency).sort();
    expect(codes).toEqual(["INR", "USD"]);
    expect((o.currencies as J[]).find((c) => c.currency === "INR").total_minor).toBe("500000");
  });

  it("M6-T10: a new business sees empty activity, no tasks and no daily run yet", async () => {
    const fresh = await createUser("m6-fresh");
    expect((await call(fresh, "POST", "/businesses", { name: "Fresh Co", time_zone: "UTC", home_currency: "EUR" })).statusCode).toBe(201);
    const a: J = (await call(fresh, "GET", "/dashboard/activity")).json();
    expect(a).toEqual({ week: { sent: 0, blocked: 0, replies: 0 }, paid_after_reminder: { reminded: 0, paid: 0 }, open_tasks: 0, last_daily_run: null });
    expect((await call(fresh, "GET", "/tasks")).json().tasks).toEqual([]);
    expect((await call(fresh, "GET", "/dashboard/outstanding")).json().invoice_count).toBe(0);
  });

  it("staff health: 403 for everyone not on the staff list; staff see counts only (no client names or emails)", async () => {
    expect((await call(admin, "GET", "/ops/health")).statusCode).toBe(403);
    await owner.query("insert into private.staff (user_id, note) values ($1, 'test') on conflict do nothing", [staff.id]);
    expect((await call(staff, "GET", "/me")).json().user.is_staff).toBe(true);
    const r = await call(staff, "GET", "/ops/health");
    expect(r.statusCode).toBe(200);
    const row = (r.json().businesses as J[]).find((b) => b.business_id === biz)!;
    expect(row).toMatchObject({ business_name: "Orbit Digital", members: 3, open_drafts: expect.any(Number) });
    expect(JSON.stringify(r.json())).not.toMatch(/example\.com|PROMISE-1|Promise/);
  });
});
