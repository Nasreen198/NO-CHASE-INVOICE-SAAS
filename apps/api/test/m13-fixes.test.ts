/**
 * M13 audit-fix regression tests (validation-report.md, "Fix verification"). TEST project only, synthetic data,
 * FakeWhatsApp and FakeEmail: nothing reaches Meta or Resend. One file per process, like the other M13 files.
 *   V13-03  a delivery that Meta reported as failed, re-approved and sent again: later Meta events for the new message count
 *   V13-05  no WhatsApp reminder goes out while the webhook app secret is missing
 *   V13-06  no automatic reply to a contact who has switched WhatsApp off
 *   V13-08  a NUL character in a client's text no longer breaks the webhook
 *   V13-11  an item id from another business: 404 plus a security event
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHarness, SECRET, type Harness, type J } from "./m13-harness.js";

vi.setConfig({ testTimeout: 240_000, hookTimeout: 240_000 });

const CLIENTS = ["Fretry1", "Fretry2", "Fsecret", "Fstop", "Fwith", "Fnul", "Fitem"];
let h: Harness;

beforeAll(async () => { h = await createHarness("m13f", CLIENTS); });
afterAll(async () => { await h?.close(); });

const delivery = async (rid: string) => (await h.owner.query("select id, provider_message_id p, delivery_status, delivery_error_code, result::text r from deliveries where reminder_id = $1 order by attempted_at", [rid])).rows as J[];
const send = (rid: string) => h.call(h.member, "POST", `/reminders/${rid}/send`, {});
const failedByMeta = (pid: string, name: string) => h.hook(h.statusMsg(pid, "failed", h.phoneOf(name), { code: 131031, title: "Business Account locked" }));

/** Meta reports the first message failed, a person sends it again (it goes back to a draft, is approved, and is sent): the retry. */
async function failThenRetry(name: string) {
  await h.enroll(name);
  const first = await h.sendReminder(name);
  const [d1] = await delivery(first.id);
  await h.ok(failedByMeta(d1!.p, name));
  expect((await delivery(first.id))[0]).toMatchObject({ delivery_status: "failed", r: "failed" });
  expect((await h.reminder(first.id)).status).toBe("failed");
  await send(first.id); // the approval was used up by the first send: this puts the reminder back to a draft
  expect((await h.reminder(first.id)).status).toBe("draft");
  await h.approve(first.id);
  const before = h.fakeWa.sent.length;
  const again = await send(first.id);
  expect(again.statusCode, again.body).toBe(200);
  expect(again.json().status, again.body).toBe("sent");
  expect(h.fakeWa.sent.length).toBe(before + 1);
  return { id: first.id, firstProviderId: d1!.p as string };
}

describe("V13-03: after a Meta-reported failure and a resend, Meta's later events for the new message are applied", () => {
  it("the retry reuses the delivery row, starts clean, and 'delivered' then 'read' are recorded", async () => {
    const { id, firstProviderId } = await failThenRetry("Fretry1");
    const rows = await delivery(id);
    expect(rows).toHaveLength(1); // the same row (same idempotency key): this is the path the audit found
    expect(rows[0]!.p).not.toBe(firstProviderId); // a new message id from Meta
    expect(rows[0]).toMatchObject({ r: "sent", delivery_status: null, delivery_error_code: null }); // no leftover 'failed'
    await h.ok(h.hook(h.statusMsg(rows[0]!.p, "delivered", h.phoneOf("Fretry1"))));
    expect((await delivery(id))[0]!.delivery_status).toBe("delivered"); // before the fix this stayed 'failed' (the event was dropped)
    await h.ok(h.hook(h.statusMsg(rows[0]!.p, "read", h.phoneOf("Fretry1"))));
    expect((await delivery(id))[0]!.delivery_status).toBe("read");
    expect((await h.reminder(id)).status).toBe("sent");
  });

  it("a second failure on the retried message is applied: the reminder fails again and the 7-day window is given back", async () => {
    const { id } = await failThenRetry("Fretry2");
    const [row] = await delivery(id);
    await h.ok(failedByMeta(row!.p, "Fretry2"));
    expect((await delivery(id))[0]).toMatchObject({ delivery_status: "failed", delivery_error_code: 131031, r: "failed" });
    const r = await h.reminder(id);
    expect(r.status).toBe("failed");
    expect(r.block_reason).toMatch(/131031/);
    const inv = (await h.owner.query("select last_reminder_at, reminder_count from invoices where id = $1", [await h.invoiceOf("Fretry2")])).rows[0];
    expect(inv.last_reminder_at).toBeNull(); // the window is back: a message that never arrived does not count as "reminded"
    expect(Number(inv.reminder_count)).toBe(0);
  });

  it("a first send is unchanged: no status until Meta reports one", async () => {
    await h.enroll("Fnul");
    const { id } = await h.sendReminder("Fnul");
    expect((await delivery(id))[0]).toMatchObject({ r: "sent", delivery_status: null, delivery_error_code: null });
  });
});

describe("V13-05: no WhatsApp reminder is sent while the webhook app secret is missing", () => {
  it("the approved reminder waits with a plain reason and nothing is sent; with the secret set it goes", async () => {
    await h.enroll("Fsecret");
    const id = await h.draftFor("Fsecret");
    await h.approve(id);
    h.wa.appSecret = null; // Meta's calls (a STOP, a failure report) would all be refused: we could not hear the answer
    try {
      const before = h.fakeWa.sent.length;
      const s = await send(id);
      expect(s.statusCode, s.body).toBe(200);
      expect(s.json()).toMatchObject({ status: "queued" });
      expect(s.json().message).toMatch(/app secret/);
      expect(h.fakeWa.sent.length).toBe(before); // nothing went to the provider
      expect(await delivery(id)).toHaveLength(0); // and no delivery row was even started
      const r = await h.reminder(id);
      expect(r.status).toBe("queued");
      expect(r.block_reason).toMatch(/app secret/);
    } finally {
      h.wa.appSecret = SECRET;
    }
    const ok = await send(id);
    expect(ok.json().status, ok.body).toBe("sent"); // still approved: pressing Send again, with the secret set, sends it
    expect(h.fakeWa.sent.at(-1)).toMatchObject({ to: h.phoneOf("Fsecret") });
  });
});

describe("V13-06: a contact who has switched WhatsApp off gets no automatic reply", () => {
  it("after the client's own STOP: the STOP confirmation is sent, a later tap and a later message get nothing", async () => {
    await h.enroll("Fstop");
    const { id } = await h.sendReminder("Fstop");
    const phone = h.phoneOf("Fstop");
    await h.ok(h.hook(h.textMsg(phone, "STOP")));
    expect(await h.outbound("Fstop")).toEqual([expect.objectContaining({ kind: "stop_ack", result: "sent" })]); // STOP itself is still confirmed
    const sent = h.fakeWa.sent.length;
    await h.ok(h.hook(h.tapMsg(phone, "pay", id, "I will pay"))); // an old button, tapped after STOP
    await h.ok(h.hook(h.textMsg(phone, "20 December")));
    expect(h.fakeWa.sent.length).toBe(sent); // not one more message to this phone
    const out = await h.outbound("Fstop");
    expect(out.slice(1)).toEqual([
      expect.objectContaining({ kind: "ask_details", result: "skipped", skipped_reason: "This contact has switched WhatsApp off" }),
    ]); // D84: no question went out, so the later words answer nothing and need no acknowledgement
    // what the client wrote is still kept for a person to read: nothing is lost, only the automatic reply is withheld
    expect((await h.items("Fstop")).some((i: J) => i.status === "pending" && i.kind === "promise")).toBe(true);
    expect(await h.lastItem("Fstop")).toMatchObject({ kind: "other", status: "pending", detail: "20 December" });
  });

  it("after a person withdrew WhatsApp for the contact: a tap gets no automatic reply either", async () => {
    await h.enroll("Fwith");
    const { id } = await h.sendReminder("Fwith");
    const w = await h.call(h.member, "PATCH", `/contacts/${await h.contactOf("Fwith")}/whatsapp`, { action: "withdraw" });
    expect(w.statusCode, w.body).toBe(200);
    const sent = h.fakeWa.sent.length;
    await h.ok(h.hook(h.tapMsg(h.phoneOf("Fwith"), "pay", id, "I will pay")));
    expect(h.fakeWa.sent.length).toBe(sent);
    expect((await h.outbound("Fwith")).at(-1)).toMatchObject({ kind: "ask_details", result: "skipped", skipped_reason: "This contact has switched WhatsApp off" });
  });
});

describe("V13-08: a NUL character in a client's text no longer makes the webhook fail for ever", () => {
  it("answers 200, keeps the words without the NUL, and a Meta retry of the same payload changes nothing", async () => {
    await h.enroll("Fnul");
    const { id } = await h.sendReminder("Fnul");
    const phone = h.phoneOf("Fnul");
    await h.ok(h.hook(h.tapMsg(phone, "pay", id, "I will pay")));
    const msg = h.textMsg(phone, "I will pay on 20 December\u0000 ref\u0000 A1\u0001 \uD800");
    const r1 = await h.hook(msg);
    expect(r1.statusCode, r1.body).toBe(200); // before the fix: 500 here, and Meta would retry the batch for days
    const item = await h.lastItem("Fnul");
    expect(item).toMatchObject({ kind: "promise", status: "pending" });
    expect(item.detail).not.toMatch(/[\u0000\u0001]/);
    expect(item.detail).toContain("ref A1"); // the words left after the date is read out, joined where the NUL was
    expect(item.proposed_date).toMatch(/-12-20$/); // "20 December" was still read as a date
    expect(item.date_sure).toBe(true);
    const count = (await h.items("Fnul")).length;
    const r2 = await h.hook(msg); // Meta retries the very same call
    expect(r2.statusCode, r2.body).toBe(200);
    expect((await h.items("Fnul")).length).toBe(count); // deduplicated, not stored twice
  });

  it("a button title with a NUL is cleaned the same way", async () => {
    const phone = h.phoneOf("Fnul");
    const r = await h.hook({ messages: [{ id: h.wamid(), from: phone.slice(1), timestamp: String(Math.floor(Date.now() / 1000)), type: "interactive",
      interactive: { type: "list_reply", list_reply: { id: "nc1.unknown", title: "Some\u0000 option" } } }] });
    expect(r.statusCode, r.body).toBe(200);
    expect((await h.lastItem("Fnul")).detail).not.toMatch(/\u0000/);
  });
});

describe("V13-11: an item id from another business answers 404 and writes a security event", () => {
  it("approve, reject, resolve and resume each log the refused access in the caller's business; an id that exists nowhere logs nothing", async () => {
    await h.enroll("Fitem");
    const { id } = await h.sendReminder("Fitem");
    const phone = h.phoneOf("Fitem");
    await h.ok(h.hook(h.tapMsg(phone, "pay", id, "I will pay")));
    await h.ok(h.hook(h.textMsg(phone, "20 December")));
    const item = await h.lastItem("Fitem");
    expect(item.status).toBe("pending");
    const events = async (itemId: string) => Number((await h.owner.query(
      "select count(*)::int n from audit_events where business_id = $1 and action = 'cross_tenant_access_refused' and entity_id = $2", [h.otherBiz, itemId])).rows[0].n);
    expect(await events(item.id)).toBe(0);
    let n = 0;
    for (const action of ["approve", "reject", "resolve", "resume"]) {
      const r = await h.call(h.outsider, "POST", `/whatsapp/items/${item.id}/${action}`, {}); // the Admin of ANOTHER business
      expect(r.statusCode, `${action}: ${r.body}`).toBe(404);
      expect(r.json()).toMatchObject({ code: "not_found" });
      expect(await events(item.id), action).toBe(++n);
    }
    const ghost = randomUUID();
    const g = await h.call(h.outsider, "POST", `/whatsapp/items/${ghost}/approve`, {});
    expect(g.statusCode).toBe(404);
    expect(await events(ghost)).toBe(0); // it belongs to nobody: a plain 404
    expect((await h.lastItem("Fitem")).status).toBe("pending"); // and the owner's item was not touched
    const mine = await h.owner.query("select count(*)::int n from audit_events where business_id = $1 and action = 'cross_tenant_access_refused' and entity_id = $2", [h.biz, item.id]);
    expect(Number(mine.rows[0].n)).toBe(0); // nothing logged against the owner's business
  });
});
