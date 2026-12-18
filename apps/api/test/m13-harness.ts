/**
 * Shared set-up for the M13 integration tests: a business with imported invoices, a fake WhatsApp and a fake email provider,
 * and a signed-webhook helper that sends payloads exactly as Meta would. TEST project only, synthetic data.
 */
import { expect } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { FakeEmail, type EmailConfig } from "../src/email.js";
import { FakeWhatsApp, encodeAction, signBody, type ReplyAction, type WhatsAppConfig } from "../src/whatsapp.js";
import { createUser, localStack, ownerPool } from "./local.js";

export const SECRET = "m13-test-app-secret";
export const VERIFY = "m13-test-verify-token";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type J = any;
export type U = Awaited<ReturnType<typeof createUser>>;
const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
export const plus = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const words = (iso: string) => `${Number(iso.slice(8))} ${MON[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
const nowSec = () => String(Math.floor(Date.now() / 1000));

export async function createHarness(label: string, clients: string[]) {
  const st = localStack();
  const db: Db = createPool(st.apiDbUrl);
  const owner = ownerPool();
  const fakeEmail = new FakeEmail();
  const cfg: EmailConfig = { provider: fakeEmail, allowlist: [], dailyLimit: 1_000_000 };
  const fakeWa = new FakeWhatsApp();
  const wa: WhatsAppConfig = { provider: fakeWa, allowlist: [], appSecret: SECRET, verifyToken: VERIFY, template: { name: "payment_reminder", language: "en" }, displayNumber: "+1 555 636 8434" };
  const app: FastifyInstance = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 100000, email: cfg, whatsapp: wa });
  await app.ready();
  const [admin, member, viewer, outsider] = (await Promise.all([`${label}-admin`, `${label}-member`, `${label}-viewer`, `${label}-outsider`].map((l) => createUser(l)))) as [U, U, U, U];

  const call = (u: U, method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${u.token}` }, ...(payload === undefined ? {} : { payload: payload as object }) });
  const biz = (await call(admin, "POST", "/businesses", { name: `${label} WhatsApp Co`, time_zone: "UTC", home_currency: "USD", reply_to_email: `accounts@${label}.example.com` })).json().business.id as string;
  const otherBiz = (await call(outsider, "POST", "/businesses", { name: `${label} Other Co`, time_zone: "UTC", home_currency: "USD", reply_to_email: `o@${label}.example.com` })).json().business.id as string;
  await owner.query("insert into memberships (user_id, business_id, role) values ($1, $2, 'member'), ($3, $2, 'viewer')", [member.id, biz, viewer.id]);
  const today = (await owner.query("select (now() at time zone 'UTC')::date::text d")).rows[0].d as string;

  const mail = (c: string) => `ap@${c.toLowerCase()}.${label}.example.com`;
  const base = 9_000_000_000 + Math.floor(Math.random() * 90_000_000); // per-run numbers: a reply can't be routed to leftover test data
  const phoneOf = (c: string) => `+91${base + clients.indexOf(c)}`;
  const commit = async (url: string, csv: string) => {
    const p = await call(admin, "POST", url, { csv });
    expect(p.json().errors ?? [], JSON.stringify(p.json().errors)).toEqual([]);
    expect((await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, {})).statusCode).toBe(200);
  };
  const d30 = plus(today, -30), d20 = plus(today, -20);
  await commit("/imports/invoices", [HEAD, ...clients.map((c, i) => `${c.toUpperCase()}-1,${c},AP,${mail(c)},USD,${200 + i}.00,${d30},${d20},,,`)].join("\n"));
  await commit("/imports/payments", `invoice_number,amount,currency,paid_on,reference\n${clients[0]!.toUpperCase()}-1,1.00,USD,${today},FRESH`); // fresh payment data (rule G9)
  cfg.allowlist = clients.map(mail);
  wa.allowlist = clients.map(phoneOf);
  expect((await call(admin, "GET", "/settings")).json()).toMatchObject({ sending_enabled: true, whatsapp_auto_replies: true });
  expect((await call(outsider, "GET", "/settings")).json()).toMatchObject({ sending_enabled: true, whatsapp_auto_replies: true });

  const cid = async (name: string) => (await owner.query("select id from customers where business_id = $1 and name = $2", [biz, name])).rows[0].id as string;
  const iid = async (n: string) => (await owner.query("select id from invoices where business_id = $1 and invoice_number = $2", [biz, n])).rows[0].id as string;
  const contactOf = async (name: string) => (await owner.query("select id from contacts where business_id = $1 and customer_id = $2 and is_billing", [biz, await cid(name)])).rows[0].id as string;
  const invoiceOf = (name: string) => iid(`${name.toUpperCase()}-1`);
  const reminder = async (id: string) => (await call(member, "GET", `/reminders/${id}`)).json() as J;
  const detail = async (name: string) => (await call(member, "GET", `/invoices/${await invoiceOf(name)}/detail`)).json() as J;

  async function enroll(name: string, remindBy: "whatsapp" | "email" = "whatsapp") {
    const id = await contactOf(name);
    await owner.query("update contacts set phone_e164 = $2 where id = $1", [id, phoneOf(name)]);
    const o = await call(member, "PATCH", `/contacts/${id}/whatsapp`, { action: "opt_in", source: "form", wording: "I agree to payment reminders on WhatsApp" });
    expect(o.statusCode, o.body).toBe(200);
    if (remindBy === "whatsapp") {
      const r = await call(member, "PATCH", `/contacts/${id}/whatsapp`, { action: "remind_by", channel: "whatsapp" });
      expect(r.statusCode, r.body).toBe(200);
    }
    return id;
  }
  async function draftFor(name: string): Promise<string> {
    await owner.query("update reminders set status = 'cancelled' where business_id = $1 and customer_id = $2 and status in ('draft', 'blocked')", [biz, await cid(name)]);
    const r = await call(member, "POST", "/reminders/generate", { customer_id: await cid(name) });
    expect(r.statusCode, r.body).toBeLessThan(300);
    return r.json().id as string;
  }
  const approve = async (id: string) => { const a = await call(member, "POST", `/reminders/${id}/approve`, {}); expect(a.statusCode, a.body).toBe(200); };
  const sentCache = new Map<string, { id: string; message: J }>();
  /** One WhatsApp reminder per client per run: a second one would (rightly) be refused by the shared 7-day gap. */
  async function sendReminder(name: string) {
    const cached = sentCache.get(name);
    if (cached) return cached;
    const before = fakeWa.sent.length;
    const id = await draftFor(name);
    expect((await reminder(id)).channel).toBe("whatsapp");
    await approve(id);
    const s = await call(member, "POST", `/reminders/${id}/send`, {});
    expect(s.statusCode, s.body).toBe(200);
    expect(s.json().status, s.body).toBe("sent");
    expect(fakeWa.sent.length).toBe(before + 1);
    const out = { id, message: fakeWa.sent[fakeWa.sent.length - 1]! as J };
    sentCache.set(name, out);
    return out;
  }

  // ---- the signed webhook, as Meta sends it ----
  let seq = 0;
  const runTag = Math.random().toString(36).slice(2, 8);
  const wamid = () => `wamid.${label}-${runTag}-${++seq}`;
  const wrap = (value: unknown) => ({ object: "whatsapp_business_account", entry: [{ id: "waba", changes: [{ field: "messages",
    value: { messaging_product: "whatsapp", metadata: { display_phone_number: "15556368434", phone_number_id: "1518667451324625" }, ...(value as object) } }] }] });
  const hook = async (value: unknown, o: { secret?: string; raw?: string; noSignature?: boolean } = {}) => {
    const body = o.raw ?? JSON.stringify(wrap(value));
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (!o.noSignature) headers["x-hub-signature-256"] = signBody(body, o.secret ?? SECRET);
    return app.inject({ method: "POST", url: "/webhooks/whatsapp", headers, payload: body });
  };
  const textMsg = (phone: string, body: string, at = nowSec()) => ({ messages: [{ id: wamid(), from: phone.slice(1), timestamp: at, type: "text", text: { body } }] });
  const tapMsg = (phone: string, action: ReplyAction, rid: string, title = "x", at = nowSec()) =>
    ({ messages: [{ id: wamid(), from: phone.slice(1), timestamp: at, type: "interactive", interactive: { type: "list_reply", list_reply: { id: encodeAction(action, rid), title } } }] });
  const tapBtn = (phone: string, action: ReplyAction, rid: string) =>
    ({ messages: [{ id: wamid(), from: phone.slice(1), timestamp: nowSec(), type: "interactive", interactive: { type: "button_reply", button_reply: { id: encodeAction(action, rid), title: action } } }] });
  const statusMsg = (providerId: string, status: string, phone: string, error?: { code: number; title: string }) =>
    ({ statuses: [{ id: providerId, status, recipient_id: phone.slice(1), timestamp: nowSec(), ...(error ? { errors: [error] } : {}) }] });
  const ok = async (p: Promise<{ statusCode: number; body: string }>) => { const r = await p; expect(r.statusCode, r.body).toBe(200); return r; };

  const items = async (name: string) =>
    (await owner.query("select w.*, w.proposed_date::text as proposed_date_text from whatsapp_reply_items w where business_id = $1 and customer_id = $2 order by created_at", [biz, await cid(name)]))
      .rows.map((r: J) => ({ ...r, proposed_date: r.proposed_date_text })) as J[];
  const lastItem = async (name: string) => { const r = await items(name); return r[r.length - 1] as J; };
  const outbound = async (name: string) =>
    (await owner.query("select kind, result, skipped_reason from whatsapp_outbound where business_id = $1 and to_phone = $2 order by created_at", [biz, phoneOf(name)])).rows as J[];
  const holds = async (name: string, type?: string) =>
    (await owner.query("select h.id, h.type::text, h.until_date::text, h.reason, h.released_at from holds h join invoices i on i.id = h.invoice_id where i.business_id = $1 and i.customer_id = $2 and ($3::text is null or h.type::text = $3) order by h.created_at",
      [biz, await cid(name), type ?? null])).rows as J[];
  const lastText = () => (fakeWa.sent[fakeWa.sent.length - 1] as J)?.body as string;
  const daily = async () => { const r = await call(admin, "POST", "/jobs/daily/run", {}); expect(r.statusCode, r.body).toBe(200); };
  async function ageReminders(name: string, days: number) {
    // "last reminded" is read from the deliveries (every channel counts), so age those too
    await owner.query("update deliveries d set attempted_at = now() - make_interval(days => $3) from reminders r where r.id = d.reminder_id and r.business_id = $1 and r.customer_id = $2", [biz, await cid(name), days]);
    await owner.query("update reminders set sent_at = now() - make_interval(days => $3) where business_id = $1 and customer_id = $2 and status = 'sent'", [biz, await cid(name), days]);
    await owner.query("update invoices set last_reminder_at = now() - make_interval(days => $3) where business_id = $1 and customer_id = $2 and last_reminder_at is not null", [biz, await cid(name), days]);
  }
  const close = async () => { await app.close(); await db.end(); await owner.end(); };

  return { app, db, owner, admin, member, viewer, outsider, biz, otherBiz, today, cfg, wa, fakeWa, fakeEmail, call, commit, cid, iid, contactOf, invoiceOf, reminder, detail,
    enroll, draftFor, approve, sendReminder, hook, textMsg, tapMsg, tapBtn, statusMsg, ok, items, lastItem, outbound, holds, lastText, daily, ageReminders, mail, phoneOf, wamid, close };
}
export type Harness = Awaited<ReturnType<typeof createHarness>>;
