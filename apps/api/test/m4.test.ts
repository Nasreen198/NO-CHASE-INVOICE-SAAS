/**
 * Milestone 4 integration tests (test.md M4-T01..T08; acceptance criteria 1-5).
 * Runs against the TEST project (apps/api/.env.test) through the restricted API login. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { FastifyInstance } from "fastify";
import { buildApp } from "../src/app.js";
import { createVerifier } from "../src/auth.js";
import { createPool, type Db } from "../src/db.js";
import { createUser, localStack, ownerPool } from "./local.js";

vi.setConfig({ testTimeout: 90_000, hookTimeout: 180_000 }); // the shared remote test database is slow; same budget as the M5–M10 files

let app: FastifyInstance;
let db: Db;
let owner: ReturnType<typeof ownerPool>;
type U = Awaited<ReturnType<typeof createUser>>;
let admin: U, member: U, viewer: U, other: U;
let biz = "";
let today = "";
const auth = (u: U) => ({ authorization: `Bearer ${u.token}` });
const HEAD = "invoice_number,customer_name,contact_name,contact_email,currency,total,issue_date,due_date,terms_days,po_number,status";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;

const call = (u: U, method: "GET" | "POST" | "PATCH", url: string, payload?: unknown) =>
  app.inject({ method, url, headers: auth(u), ...(payload === undefined ? {} : { payload: payload as object }) });
async function importInvoices(u: U, rows: string[]) {
  const p = await call(u, "POST", "/imports/invoices", { csv: [HEAD, ...rows].join("\n") });
  expect(p.json().errors, JSON.stringify(p.json().errors)).toEqual([]);
  expect((await call(u, "POST", `/imports/${p.json().batch_id}/commit`, {})).statusCode).toBe(200);
}
async function customerId(name: string) {
  return (await owner.query("select id from customers where business_id = $1 and name = $2", [biz, name])).rows[0].id as string;
}
async function invoiceId(n: string) {
  return (await owner.query("select id from invoices where business_id = $1 and invoice_number = $2", [biz, n])).rows[0].id as string;
}
const generate = (u: U, name: string) => customerId(name).then((id) => call(u, "POST", "/reminders/generate", { customer_id: id }));

beforeAll(async () => {
  const st = localStack();
  db = createPool(st.apiDbUrl);
  owner = ownerPool();
  app = await buildApp({ db, verify: createVerifier(st.apiUrl), corsOrigins: [], rateLimitPerMinute: 10000 });
  await app.ready();
  [admin, member, viewer, other] = (await Promise.all(["m4-admin", "m4-member", "m4-viewer", "m4-other"].map((l) => createUser(l)))) as [U, U, U, U];
  const r = await call(admin, "POST", "/businesses", { name: "Orbit Digital", time_zone: "UTC", home_currency: "USD" });
  biz = r.json().business.id;
  await call(other, "POST", "/businesses", { name: "Other Co", time_zone: "UTC", home_currency: "USD" });
  await owner.query("insert into memberships (user_id, business_id, role) values ($1,$3,'member'), ($2,$3,'viewer')", [member.id, viewer.id, biz]);
  today = (await owner.query("select (now() at time zone 'UTC')::date::text d")).rows[0].d;
  const d = (n: number) => owner.query(`select (now()::date - ${n})::text d`).then((x) => x.rows[0].d as string);
  const [d20, d15, d30, d5] = await Promise.all([d(20), d(15), d(30), d(5)]);
  await importInvoices(admin, [
    `K-104,Kite Studio,Finance,finance@kite.example.com,USD,1000.00,,${d20},,,`,
    `K-109,Kite Studio,Finance,finance@kite.example.com,USD,250.00,,${d15},,,`,
    `M-1,Mixed Co,AP,ap@mixed.example.com,USD,100.00,,${d20},,,`,
    `M-2,Mixed Co,AP,ap@mixed.example.com,INR,5000.00,,${d20},,,`,
    `P-1,PO Co,AP,ap@po.example.com,USD,300.00,,${d30},,PO-NEEDED,`,
    `N-1,No Contact Co,,,USD,100.00,,${d20},,,`,
    `H-1,Hold Co,AP,ap@hold.example.com,USD,100.00,,${d20},,,`,
    `R-1,Recipient Co,AP,ap@recipient.example.com,USD,100.00,,${d5},,,`,
    `B-1,Broken Co,AP,ap@broken.example.com,USD,700.00,,${d30},,,`,
  ]);
  // Kite has paid $400 on K-104 (PRD §20.4); payments imported today make the data fresh.
  const pay = await call(admin, "POST", "/imports/payments", { csv: `invoice_number,amount,currency,paid_on,reference\nK-104,400.00,USD,${today},BANK-1` });
  await call(admin, "POST", `/imports/${pay.json().batch_id}/commit`, {});
  // B-1: a promise that is already broken (recorded in the past).
  const b1 = await invoiceId("B-1");
  await owner.query(`insert into promises (business_id, invoice_id, promised_date, created_at) values ($1, $2, now()::date - 10, now() - interval '12 days')`, [biz, b1]);
  // P-1: missing PO
  await call(member, "POST", `/invoices/${await invoiceId("P-1")}/holds`, { type: "missing_po" });
});

afterAll(async () => {
  await app?.close();
  await db?.end();
  await owner?.end();
});

describe("M4-T01 / FR-11: priority list", () => {
  it("ranks clients with a reason sentence; broken promise first", async () => {
    const r = await call(viewer, "GET", "/priority");
    expect(r.statusCode).toBe(200);
    const c = r.json().clients as J[];
    expect(c[0].customer_name).toBe("Broken Co");
    expect(c[0].reason).toMatch(/promise missed/);
    for (const x of c) expect(x.reason).toBeTruthy();
    const kite = c.find((x) => x.customer_name === "Kite Studio");
    expect(kite.reason).toBe("$850.00 across 2 invoices · 20 days late (oldest) · no reminder sent yet");
    expect(c.map((x) => x.customer_name)).not.toContain("PO Co"); // not ready to chase
  });
  it("the same data gives the same order", async () => {
    const a = (await call(viewer, "GET", "/priority")).json().clients.map((x: J) => x.customer_id);
    const b = (await call(viewer, "GET", "/priority")).json().clients.map((x: J) => x.customer_id);
    expect(a).toEqual(b);
  });
});

describe("M4-T02..T07 / FR-12, FR-13: drafts", () => {
  it("M4-T02 / FR-12 AC1: Kite gets one draft with both invoices and total $850.00", async () => {
    const r = await generate(member, "Kite Studio");
    expect(r.statusCode).toBe(201);
    const d = r.json();
    expect(d).toMatchObject({ status: "draft", template_name: "partial", recipient: "finance@kite.example.com", checks: { ok: true } });
    expect(d.subject).toBe("Payment reminder: K-104 and K-109 (Orbit Digital)");
    expect(d.body).toContain("- K-104: $1,000.00 invoiced, $400.00 received, $600.00 due");
    expect(d.body).toContain("Total outstanding: $850.00");
    const links = await owner.query("select count(*)::int n from reminder_invoices where reminder_id = $1", [d.id]);
    expect(links.rows[0].n).toBe(2);
  });
  it("M4-T03: INR and USD give two totals, never summed", async () => {
    const d = (await generate(member, "Mixed Co")).json();
    expect(d.body).toContain("Total outstanding: ₹5,000.00 and $100.00");
    expect(d.facts_snapshot.totals.map((t: J) => t.currency)).toEqual(["INR", "USD"]);
  });
  it("M4-T06 / AC-12: missing PO gives a PO request, not a payment reminder", async () => {
    const d = (await generate(member, "PO Co")).json();
    expect(d.template_name).toBe("po_request");
    expect(d.subject).toBe("PO number needed: P-1 (Orbit Digital)");
  });
  it("broken promise uses its own template", async () => {
    const d = (await generate(member, "Broken Co")).json();
    expect(d.template_name).toBe("broken_promise");
    expect(d.checks.ok).toBe(true);
  });
  it("M4-T07 / FR-13: no billing contact is blocked", async () => {
    const r = await generate(member, "No Contact Co");
    expect([r.statusCode, r.json().message]).toEqual([409, "No billing contact"]);
  });
  it("one open draft per client: generating again replaces the old one", async () => {
    const first = (await call(member, "GET", "/reminders")).json().open.find((x: J) => x.customer_name === "Kite Studio");
    const again = (await generate(member, "Kite Studio")).json();
    expect(again.id).not.toBe(first.id);
    const old = (await call(member, "GET", `/reminders/${first.id}`)).json();
    expect(old).toMatchObject({ status: "cancelled", block_reason: "Replaced by a new draft" });
  });
});

describe("M4-T04 / M4-T05: editing re-runs the fact and policy checks", () => {
  it("a wrong amount is blocked with the named problem; fixing it unblocks", async () => {
    const d = (await call(member, "GET", "/reminders")).json().open.find((x: J) => x.customer_name === "Kite Studio");
    const bad = await call(member, "PATCH", `/reminders/${d.id}`, { body: d.body.replace("$600.00 due", "$650.00 due") });
    expect(bad.json()).toMatchObject({ status: "blocked", block_reason: 'The amount "$650.00" doesn\'t match the records for K-104' });
    const ok = await call(member, "PATCH", `/reminders/${d.id}`, { body: d.body.replace("I hope you are well.", "Hope all is well.") });
    expect(ok.json()).toMatchObject({ status: "draft", checks: { ok: true } });
  });
  it("'late fee' and a legal threat are blocked, the phrase named (FR-12 AC2)", async () => {
    const d = (await call(member, "GET", "/reminders")).json().open.find((x: J) => x.customer_name === "Mixed Co");
    const r = await call(member, "PATCH", `/reminders/${d.id}`, { body: `${d.body}\nA late fee will be applied and we may take legal action.` });
    expect(r.json().status).toBe("blocked");
    expect(r.json().checks.problems).toEqual(expect.arrayContaining(['"late fee" is not allowed in a reminder', '"legal action" is not allowed in a reminder']));
  });
  it("FR-12 AC3: leaving out an invoice is blocked", async () => {
    const d = (await call(member, "GET", "/reminders")).json().open.find((x: J) => x.customer_name === "Mixed Co");
    const r = await call(member, "PATCH", `/reminders/${d.id}`, { body: d.facts_snapshot ? d.body.replace(/^- M-2.*$/m, "") : d.body });
    expect(r.json().checks.problems).toContain("M-2 is missing from the message");
  });
});

describe("M4-T08 / AC4: drafts follow the facts", () => {
  it("M4-T08: the only invoice gets a hold after drafting, so the draft is cancelled", async () => {
    const d = (await generate(member, "Hold Co")).json();
    await call(member, "POST", `/invoices/${await invoiceId("H-1")}/disputes`, { reason: "scope" });
    const after = (await call(member, "GET", `/reminders/${d.id}`)).json();
    expect(after.status).toBe("cancelled");
    expect(after.block_reason).toMatch(/Nothing is ready to chase for this client \(Disputed\)/);
  });
  it("AC4 / AT-F9-01: a recipient change after drafting is detected and the draft rebuilt", async () => {
    const d = (await generate(member, "Recipient Co")).json();
    await call(admin, "POST", `/customers/${await customerId("Recipient Co")}/billing-contact`, { email: "new-ap@recipient.example.com" });
    const old = (await call(member, "GET", `/reminders/${d.id}`)).json();
    expect(old.status).toBe("cancelled");
    expect(old.block_reason).toBe("Recipient changed (ap@recipient.example.com → new-ap@recipient.example.com)");
    const next = (await call(member, "GET", `/reminders/${old.replaced_by}`)).json();
    expect(next).toMatchObject({ status: "draft", recipient: "new-ap@recipient.example.com" });
  });
  it("FR-05: a payment after drafting rebuilds the draft with the new balance", async () => {
    const d = (await call(member, "GET", "/reminders")).json().open.find((x: J) => x.customer_name === "Kite Studio");
    await call(member, "POST", `/invoices/${await invoiceId("K-109")}/payments`, { amount: "250.00", currency: "USD", paid_on: today, reference: "late" });
    const old = (await call(member, "GET", `/reminders/${d.id}`)).json();
    expect(old.status).toBe("cancelled");
    expect(old.block_reason).toMatch(/No longer ready: K-109/);
    const next = (await call(member, "GET", `/reminders/${old.replaced_by}`)).json();
    expect(next.facts_snapshot.invoices.map((i: J) => i.number)).toEqual(["K-104"]);
    expect(next.body).not.toContain("K-109");
  });
});

describe("roles and tenants", () => {
  it("a Viewer can read the priority list and drafts but not make or edit them", async () => {
    expect((await call(viewer, "GET", "/reminders")).statusCode).toBe(200);
    expect((await app.inject({ method: "POST", url: "/reminders/generate", headers: auth(viewer) })).statusCode).toBe(403);
    const d = (await call(viewer, "GET", "/reminders")).json().open[0];
    expect((await app.inject({ method: "PATCH", url: `/reminders/${d.id}`, headers: auth(viewer) })).statusCode).toBe(403);
  });
  it("another business can't see, edit or make drafts for this one (logged 404)", async () => {
    const d = (await call(member, "GET", "/reminders")).json().open[0];
    expect((await call(other, "GET", `/reminders/${d.id}`)).statusCode).toBe(404);
    expect((await call(other, "PATCH", `/reminders/${d.id}`, { subject: "x" })).statusCode).toBe(404);
    expect((await call(other, "POST", "/reminders/generate", { customer_id: await customerId("Kite Studio") })).statusCode).toBe(404);
    expect((await call(other, "GET", "/reminders")).json().open).toEqual([]);
  });
  it("a draft never contains another client's invoice numbers", async () => {
    const open = (await call(member, "GET", "/reminders")).json().open as J[];
    for (const d of open) {
      const mine = new Set(d.facts_snapshot.invoices.map((i: J) => i.number));
      for (const n of ["K-104", "K-109", "M-1", "M-2", "P-1", "N-1", "H-1", "R-1", "B-1"]) {
        if (!mine.has(n)) expect(d.body, `${d.customer_name} contains ${n}`).not.toMatch(new RegExp(`\\b${n}\\b`));
      }
    }
  });
  it("discarding a draft closes it (audited)", async () => {
    const d = (await call(member, "GET", "/reminders")).json().open.find((x: J) => x.customer_name === "PO Co");
    expect((await call(member, "POST", `/reminders/${d.id}/discard`, {})).json().status).toBe("cancelled");
    const a = await owner.query("select count(*)::int n from audit_events where entity = 'reminder' and entity_id = $1 and action = 'draft_discarded'", [d.id]);
    expect(a.rows[0].n).toBe(1);
  });
});

describe("Milestone 4 audit fixes (V4-xx)", () => {
  const ago = (n: number) => owner.query(`select (now()::date - ${n})::text d`).then((x) => x.rows[0].d as string);
  beforeAll(async () => {
    const d20 = await ago(20);
    await importInvoices(admin, [
      `MV-1,Move From Co,AP,ap@movefrom.example.com,USD,100.00,,${d20},,,`,
      `MV-2,Move From Co,AP,ap@movefrom.example.com,USD,200.00,,${d20},,,`,
      `MV-9,Move To Co,AP,ap@moveto.example.com,USD,50.00,,${d20},,,`,
      `AD-1,Add Co,AP,ap@add.example.com,USD,100.00,,${d20},,,`,
      `SH-1,Share One Co,AP,shared@share.example.com,USD,100.00,,${d20},,,`,
      `SH-2,Share Two Co,AP,shared@share.example.com,USD,100.00,,${d20},,,`,
      `MIX-1,Ready And PO Co,AP,ap@readypo.example.com,USD,100.00,,${d20},,,`,
      `MIX-2,Ready And PO Co,AP,ap@readypo.example.com,USD,100.00,,${d20},,,`,
    ]);
    await call(member, "POST", `/invoices/${await invoiceId("MIX-2")}/holds`, { type: "missing_po" });
  });

  it("V4-03: an invoice moved to another client by re-import leaves the old client's draft", async () => {
    const d = (await generate(member, "Move From Co")).json();
    expect(d.facts_snapshot.invoices.map((i: J) => i.number)).toEqual(["MV-1", "MV-2"]);
    const d20 = await ago(20);
    const p = await call(admin, "POST", "/imports/invoices", { csv: `${HEAD}\nMV-2,Move To Co,AP,ap@moveto.example.com,USD,200.00,,${d20},,,` });
    await call(admin, "POST", `/imports/${p.json().batch_id}/commit`, { reasons: { "MV-2": "Billed to the wrong client" } });
    const old = (await call(member, "GET", `/reminders/${d.id}`)).json();
    expect(old.status).toBe("cancelled");
    const next = (await call(member, "GET", `/reminders/${old.replaced_by}`)).json();
    expect(next.facts_snapshot.invoices.map((i: J) => i.number)).toEqual(["MV-1"]);
    expect(next.body).not.toContain("MV-2");
  });

  it("V4-04: a new ready invoice imported for a client joins the client's open draft", async () => {
    const d = (await generate(member, "Add Co")).json();
    const d20 = await ago(20);
    await importInvoices(admin, [`AD-2,Add Co,AP,ap@add.example.com,USD,300.00,,${d20},,,`]);
    const old = (await call(member, "GET", `/reminders/${d.id}`)).json();
    expect(old.status).toBe("cancelled");
    expect(old.block_reason).toBe("Now also ready: AD-2");
    const next = (await call(member, "GET", `/reminders/${old.replaced_by}`)).json();
    expect(next.body).toContain("Total outstanding: $400.00");
  });

  it("V4-08: reading drafts never changes them; a stale draft is reported, not rewritten", async () => {
    const d = (await generate(member, "Kite Studio")).json();
    await owner.query("update import_batches set committed_at = now() - interval '10 days' where business_id = $1 and type = 'payments'", [biz]);
    const before = await owner.query("select count(*)::int n from audit_events where business_id = $1", [biz]);
    const r = (await call(member, "GET", `/reminders/${d.id}`)).json();
    await call(member, "GET", "/reminders");
    const after = await owner.query("select count(*)::int n from audit_events where business_id = $1", [biz]);
    expect(after.rows[0].n).toBe(before.rows[0].n);
    expect(r.status).toBe("draft");
    expect(r.facts_changed).toMatch(/Payment data stale/);
    // "Payments are up to date" is a write: it re-checks open drafts.
    await call(member, "POST", "/payments/up-to-date", {});
    expect((await call(member, "GET", `/reminders/${d.id}`)).json().facts_changed).toBeNull();
    // 60 s: the local API makes ~75 round trips to the remote test database here (re-checking every open draft);
    // at ~210 ms each from this PC that is ~16 s on its own. On Edge, next to the database, it takes well under a second.
  }, 60_000);

  it("V4-10: a contact shared with another client asks for confirmation", async () => {
    const d = (await generate(member, "Share One Co")).json();
    expect(d.checks.warnings[0]).toMatch(/^CONFIRM RECIPIENT: shared@share\.example\.com is also the contact for Share Two Co/);
  });

  it("V4-11: a PO-held invoice left out of a payment reminder is named", async () => {
    const d = (await generate(member, "Ready And PO Co")).json();
    expect(d.facts_snapshot.invoices.map((i: J) => i.number)).toEqual(["MIX-1"]);
    expect(d.checks.warnings).toContain("MIX-2 is waiting for a PO number and is not in this reminder. Ask for the PO once this one is dealt with.");
  });

  it("V4-01/02 end to end: the reviewer's combined example is blocked when saved", async () => {
    const d = (await call(member, "GET", "/reminders")).json().open.find((x: J) => x.customer_name === "Ready And PO Co");
    const r = await call(member, "PATCH", `/reminders/${d.id}`, { body: `${d.body}\nUnpaid accounts are passed to our lawyers and debt collectors. Pay at pay.example.com by 30/11/2026.` });
    expect(r.json().status).toBe("blocked");
    expect(r.json().checks.problems).toEqual(expect.arrayContaining([
      '"lawyers" is not allowed in a reminder', '"debt collectors" is not allowed in a reminder', "Links are not allowed in a reminder",
      'Write dates like 31 Oct 2026, not "30/11/2026"']));
  });
});
