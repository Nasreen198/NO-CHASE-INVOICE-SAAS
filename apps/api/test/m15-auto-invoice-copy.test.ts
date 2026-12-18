import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db, Tx } from "../src/db.js";
import { FakeEmail, type EmailConfig } from "../src/email.js";
import {
  completeAutomaticInvoiceCopy,
  isAutoInvoiceCopyEnabled,
  parseInvoiceCopyRequest,
  prepareAutomaticInvoiceCopy,
  resolveRequestedInvoice,
} from "../src/invoice-copy.js";
import { prepareInvoiceSend } from "../src/invoice-send.js";
import { FakeWhatsApp, type WhatsAppConfig } from "../src/whatsapp.js";
import { handleStatus } from "../src/whatsapp-flow.js";

function makeSendTx(opts: {
  source?: string;
  lifecycle?: string;
  hasLines?: boolean;
  hasOriginalPdf?: boolean;
  optedOut?: boolean;
  waOptIn?: boolean;
  waOptOut?: boolean;
  sendingEnabled?: boolean;
  hasHold?: boolean;
  hasDispute?: boolean;
  dupKey?: boolean;
  sentBefore?: Array<{ id: string; result: string; channel: string }>;
  phone?: string;
  email?: string;
}) {
  const audits: Array<{ action: string; reason?: string; after?: unknown }> = [];
  const insertedSends: Array<unknown[]> = [];
  const phone = opts.phone ?? "+447700900123";
  const email = opts.email ?? "verified@example.com";

  const tx = {
    query: async (sql: string, params?: unknown[]) => {
      if (sql.includes("from public.holds where business_id = $1 and invoice_id = $2")) {
        return { rows: opts.hasHold ? [{ "?column?": 1 }] : [], rowCount: opts.hasHold ? 1 : 0 };
      }
      if (sql.includes("from public.disputes where business_id = $1 and invoice_id = $2")) {
        return { rows: opts.hasDispute ? [{ "?column?": 1 }] : [], rowCount: opts.hasDispute ? 1 : 0 };
      }
      if (sql.includes("from public.invoice_sends where idempotency_key = $1")) {
        return { rows: opts.dupKey ? [{ "?column?": 1 }] : [], rowCount: opts.dupKey ? 1 : 0 };
      }
      if (sql.includes("from public.invoices i join public.invoice_balances b") && sql.includes("sending_enabled")) {
        return {
          rows: [{
            number: "T6-006",
            lifecycle: opts.lifecycle ?? "open",
            source: opts.source ?? "import",
            customer_id: "cust-1",
            customer_name: "Harbor Ltd",
            contact_id: "ct-1",
            contact_name: "Alex",
            email,
            phone,
            opted_out: opts.optedOut ?? false,
            wa_in: opts.waOptIn ?? true,
            wa_out: opts.waOptOut ?? false,
            business_name: "NoChase Studio",
            reply_to: "accounts@nochase.example.com",
            sending_enabled: opts.sendingEnabled ?? true,
            sim: false,
            currency: "GBP",
            exponent: 2,
            total: "420000",
            balance: "420000",
            due: "2026-12-31",
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("i.invoice_number, i.lifecycle::text")) {
        return {
          rows: [{
            invoice_number: "T6-006",
            lifecycle: opts.lifecycle ?? "open",
            currency: "GBP",
            currency_exponent: 2,
            issue_date: "2026-12-01",
            due_date: "2026-12-31",
            po_number: null,
            notes: null,
            subtotal_minor: opts.hasLines ? "350000" : null,
            tax_rate: opts.hasLines ? "20.00" : null,
            tax_minor: opts.hasLines ? "70000" : null,
            total_minor: "420000",
            paid_minor: "0",
            balance_minor: "420000",
            customer_name: "Harbor Ltd",
            customer_address: null,
            contact_name: "Alex",
            contact_email: email,
            business_name: "NoChase Studio",
            business_address: null,
            tax_number: null,
            business_email: "accounts@nochase.example.com",
            business_phone: null,
          }],
          rowCount: 1,
        };
      }
      if (sql.includes("from public.invoice_documents")) {
        return {
          rows: opts.hasOriginalPdf ? [{ pdf_bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]), file_name: "T6-006.pdf" }] : [],
          rowCount: opts.hasOriginalPdf ? 1 : 0,
        };
      }
      if (sql.includes("from public.invoice_lines")) {
        return {
          rows: opts.hasLines
            ? [{ description: "Retainer", quantity: "1.000", unit_price_minor: "350000", line_total_minor: "350000" }]
            : [],
          rowCount: opts.hasLines ? 1 : 0,
        };
      }
      if (sql.includes("private.whatsapp_window_open")) {
        return { rows: [{ o: true }], rowCount: 1 };
      }
      if (sql.includes("from public.invoice_sends s")) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes("from public.invoice_sends where business_id = $1 and invoice_id = $2")) {
        if (sql.includes("group by result")) {
          const sent = (opts.sentBefore ?? []).filter((s) => s.result === "sent").length;
          return { rows: sent ? [{ result: "sent", n: sent }] : [], rowCount: sent ? 1 : 0 };
        }
        return { rows: opts.sentBefore ?? [], rowCount: (opts.sentBefore ?? []).length };
      }
      if (sql.includes("private.messages_sent_today")) {
        return { rows: [{ n: 0 }], rowCount: 1 };
      }
      if (sql.includes("insert into public.invoice_sends")) {
        insertedSends.push(params ?? []);
        return { rows: [{ id: "send-1" }], rowCount: 1 };
      }
      if (sql.includes("insert into public.audit_events")) {
        audits.push({ action: String(params?.[4] ?? ""), reason: params?.[7] as string | undefined, after: params?.[6] });
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Tx;

  return { tx, audits, insertedSends };
}

describe("M15: automatic invoice-copy replies & PDF readiness", () => {
  const prevEnv = process.env.AUTO_INVOICE_COPY_ENABLED;
  beforeEach(() => {
    delete process.env.AUTO_INVOICE_COPY_ENABLED;
  });
  afterEach(() => {
    if (prevEnv === undefined) delete process.env.AUTO_INVOICE_COPY_ENABLED;
    else process.env.AUTO_INVOICE_COPY_ENABLED = prevEnv;
    vi.restoreAllMocks();
  });

  it("kill switch defaults to ON when unset and disables on false/0/off (case-insensitive)", () => {
    expect(isAutoInvoiceCopyEnabled({})).toBe(true);
    expect(isAutoInvoiceCopyEnabled({ AUTO_INVOICE_COPY_ENABLED: "" })).toBe(true);
    expect(isAutoInvoiceCopyEnabled({ AUTO_INVOICE_COPY_ENABLED: "true" })).toBe(true);
    expect(isAutoInvoiceCopyEnabled({ AUTO_INVOICE_COPY_ENABLED: "false" })).toBe(false);
    expect(isAutoInvoiceCopyEnabled({ AUTO_INVOICE_COPY_ENABLED: "FALSE" })).toBe(false);
    expect(isAutoInvoiceCopyEnabled({ AUTO_INVOICE_COPY_ENABLED: "0" })).toBe(false);
    expect(isAutoInvoiceCopyEnabled({ AUTO_INVOICE_COPY_ENABLED: "off" })).toBe(false);
    expect(isAutoInvoiceCopyEnabled({ AUTO_INVOICE_COPY_ENABLED: " OFF " })).toBe(false);
  });

  it("recognises clear explicit invoice-copy requests and ignores ambiguous replies", () => {
    expect(parseInvoiceCopyRequest("Please send me the invoice")).toEqual({ explicit: true, invoiceToken: null });
    expect(parseInvoiceCopyRequest("Can you share a copy of invoice T6-006?")).toEqual({ explicit: true, invoiceToken: "T6-006" });
    expect(parseInvoiceCopyRequest("Resend invoice INV-101")).toEqual({ explicit: true, invoiceToken: "INV-101" });
    expect(parseInvoiceCopyRequest("Could you email me the invoice pdf?")).toEqual({ explicit: true, invoiceToken: null });

    expect(parseInvoiceCopyRequest("Please send it.")).toEqual({ explicit: false });
    expect(parseInvoiceCopyRequest("Can you share it?")).toEqual({ explicit: false });
    expect(parseInvoiceCopyRequest("Yes, thanks")).toEqual({ explicit: false });
    expect(parseInvoiceCopyRequest("Don't send the invoice")).toEqual({ explicit: false });
    expect(parseInvoiceCopyRequest("We already paid invoice T6-006")).toEqual({ explicit: false });
  });

  it("resolves named invoice or single open invoice, and flags ambiguous requests for review", async () => {
    const multiTx = {
      query: async (sql: string) => {
        if (sql.includes("from public.invoices")) {
          return {
            rows: [
              { id: "i1", invoice_number: "T6-005", lifecycle: "open" },
              { id: "i2", invoice_number: "T6-006", lifecycle: "open" },
            ],
            rowCount: 2,
          };
        }
        return { rows: [], rowCount: 0 };
      },
    } as unknown as Tx;

    expect(await resolveRequestedInvoice(multiTx, "b1", "c1", null, "Can you share a copy of invoice T6-006?", "T6-006"))
      .toEqual({ kind: "matched", invoiceId: "i2", invoiceNumber: "T6-006" });

    const ambig = await resolveRequestedInvoice(multiTx, "b1", "c1", null, "Please send me the invoice", null);
    expect(ambig.kind).toBe("review");

    const unknown = await resolveRequestedInvoice(multiTx, "b1", "c1", null, "Send invoice T6-999", "T6-999");
    expect(unknown.kind).toBe("review");
  });

  it("blocks incomplete imported invoices like T6-006 and allows sending once original PDF is attached", async () => {
    const fakeWa = new FakeWhatsApp();
    const waCfg: WhatsAppConfig = { provider: fakeWa, allowlist: ["+447700900123"], appSecret: "s", verifyToken: "v", template: null, displayNumber: null };
    const emailCfg: EmailConfig = { provider: new FakeEmail(), allowlist: ["verified@example.com"], dailyLimit: 100 };

    const incomplete = makeSendTx({ hasLines: false, hasOriginalPdf: false });
    const blocked = await prepareAutomaticInvoiceCopy(incomplete.tx, {
      businessId: "b1", actor: "a1", invoiceId: "inv-t6", invoiceNumber: "T6-006",
      channel: "whatsapp", requestId: "wamid.1", itemId: "item-1", emailCfg, waCfg, autoRepliesEnabled: true,
    });
    expect(blocked).toMatchObject({ kind: "blocked", code: "invoice_pdf_incomplete", invoiceNumber: "T6-006" });
    expect(incomplete.insertedSends).toHaveLength(0);
    expect(incomplete.audits.map((a) => a.action)).toEqual(["invoice_copy_requested", "invoice_copy_auto_blocked"]);

    const withOriginal = makeSendTx({ hasLines: false, hasOriginalPdf: true });
    const ready = await prepareAutomaticInvoiceCopy(withOriginal.tx, {
      businessId: "b1", actor: "a1", invoiceId: "inv-t6", invoiceNumber: "T6-006",
      channel: "whatsapp", requestId: "wamid.2", itemId: "item-2", emailCfg, waCfg, autoRepliesEnabled: true,
    });
    expect(ready.kind).toBe("send");
    expect(withOriginal.insertedSends).toHaveLength(1);
  });

  it("enforces allowlist, WhatsApp consent/opt-out, holds, kill switch, and duplicate request prevention", async () => {
    const fakeWa = new FakeWhatsApp();
    const emailCfg: EmailConfig = { provider: new FakeEmail(), allowlist: ["verified@example.com"], dailyLimit: 100 };
    const allowWa: WhatsAppConfig = { provider: fakeWa, allowlist: ["+447700900123"], appSecret: "s", verifyToken: "v", template: null, displayNumber: null };

    // Synthetic recipient not on allowlist -> blocked
    const notAllowed = makeSendTx({ hasLines: true, phone: "+447700999999", email: "synthetic@demo.example.com" });
    expect(await prepareAutomaticInvoiceCopy(notAllowed.tx, {
      businessId: "b1", actor: "a1", invoiceId: "inv-1", invoiceNumber: "T6-006",
      channel: "whatsapp", requestId: "wamid.3", itemId: null, emailCfg, waCfg: allowWa, autoRepliesEnabled: true,
    })).toMatchObject({ kind: "blocked", code: "not_test_phone" });

    expect(await prepareAutomaticInvoiceCopy(notAllowed.tx, {
      businessId: "b1", actor: "a1", invoiceId: "inv-1", invoiceNumber: "T6-006",
      channel: "email", requestId: "mail.3", itemId: null, emailCfg, waCfg: allowWa, autoRepliesEnabled: true,
    })).toMatchObject({ kind: "blocked", code: "not_test_inbox" });

    // WhatsApp opt-out / missing consent -> blocked
    const waOptedOut = makeSendTx({ hasLines: true, waOptOut: true });
    expect(await prepareAutomaticInvoiceCopy(waOptedOut.tx, {
      businessId: "b1", actor: "a1", invoiceId: "inv-1", invoiceNumber: "T6-006",
      channel: "whatsapp", requestId: "wamid.4", itemId: null, emailCfg, waCfg: allowWa, autoRepliesEnabled: true,
    })).toMatchObject({ kind: "blocked", code: "whatsapp_off" });

    const noConsent = makeSendTx({ hasLines: true, waOptIn: false });
    expect(await prepareAutomaticInvoiceCopy(noConsent.tx, {
      businessId: "b1", actor: "a1", invoiceId: "inv-1", invoiceNumber: "T6-006",
      channel: "whatsapp", requestId: "wamid.5", itemId: null, emailCfg, waCfg: allowWa, autoRepliesEnabled: true,
    })).toMatchObject({ kind: "blocked", code: "no_opt_in" });

    // Active hold -> blocked
    const held = makeSendTx({ hasLines: true, hasHold: true });
    expect(await prepareAutomaticInvoiceCopy(held.tx, {
      businessId: "b1", actor: "a1", invoiceId: "inv-1", invoiceNumber: "T6-006",
      channel: "whatsapp", requestId: "wamid.6", itemId: null, emailCfg, waCfg: allowWa, autoRepliesEnabled: true,
    })).toMatchObject({ kind: "blocked", code: "active_hold_or_dispute" });

    // Emergency kill switches -> blocked on false/0/off or business auto-replies off
    const killEnv = makeSendTx({ hasLines: true });
    for (const val of ["false", "0", "off"]) {
      process.env.AUTO_INVOICE_COPY_ENABLED = val;
      expect(isAutoInvoiceCopyEnabled()).toBe(false);
      expect(await prepareAutomaticInvoiceCopy(killEnv.tx, {
        businessId: "b1", actor: "a1", invoiceId: "inv-1", invoiceNumber: "T6-006",
        channel: "whatsapp", requestId: `wamid.7.${val}`, itemId: null, emailCfg, waCfg: allowWa, autoRepliesEnabled: true,
      })).toMatchObject({ kind: "blocked", code: "auto_copy_off" });
    }
    delete process.env.AUTO_INVOICE_COPY_ENABLED;

    expect(await prepareAutomaticInvoiceCopy(killEnv.tx, {
      businessId: "b1", actor: "a1", invoiceId: "inv-1", invoiceNumber: "T6-006",
      channel: "whatsapp", requestId: "wamid.8", itemId: null, emailCfg, waCfg: allowWa, autoRepliesEnabled: false,
    })).toMatchObject({ kind: "blocked", code: "auto_copy_off" });

    // Duplicate request -> returns duplicate without inserting or sending
    const dup = makeSendTx({ hasLines: true, dupKey: true });
    expect(await prepareAutomaticInvoiceCopy(dup.tx, {
      businessId: "b1", actor: "a1", invoiceId: "inv-1", invoiceNumber: "T6-006",
      channel: "whatsapp", requestId: "wamid.9", itemId: null, emailCfg, waCfg: allowWa, autoRepliesEnabled: true,
    })).toEqual({ kind: "duplicate" });
    expect(dup.insertedSends).toHaveLength(0);
  });

  it("records sent and failed delivery outcomes and handles WhatsApp status callbacks", async () => {
    const fakeWa = new FakeWhatsApp();
    const waCfg: WhatsAppConfig = { provider: fakeWa, allowlist: ["+447700900123"], appSecret: "s", verifyToken: "v", template: null, displayNumber: null };
    const emailCfg: EmailConfig = { provider: new FakeEmail(), allowlist: ["verified@example.com"], dailyLimit: 100 };

    const okTx = makeSendTx({ hasLines: true });
    const prepared = await prepareAutomaticInvoiceCopy(okTx.tx, {
      businessId: "b1", actor: "a1", invoiceId: "inv-1", invoiceNumber: "T6-006",
      channel: "whatsapp", requestId: "wamid.10", itemId: "item-10", emailCfg, waCfg, autoRepliesEnabled: true,
    });
    expect(prepared.kind).toBe("send");
    if (prepared.kind !== "send") return;

    const queries: string[] = [];
    const db = {
      connect: async () => ({
        on: () => undefined,
        off: () => undefined,
        removeListener: () => undefined,
        query: async (sql: string, params?: unknown[]) => {
          queries.push(sql);
          if (sql.includes("set_config('role'")) return { rows: [], rowCount: 1 };
          if (sql.includes("select invoice_id from public.invoice_sends")) return { rows: [{ invoice_id: "inv-1" }], rowCount: 1 };
          if (sql.includes("private.whatsapp_delivery_status")) return { rows: [{ r: null }], rowCount: 1 };
          if (sql.includes("from public.invoice_sends where provider_message_id")) {
            return { rows: [{ id: "send-1", business_id: "b1", invoice_id: "inv-1", recipient: "+447700900123" }], rowCount: 1 };
          }
          if (sql.includes("private.daily_job_actor")) return { rows: [{ a: "a1" }], rowCount: 1 };
          if (sql.includes("update public.invoice_sends set result")) {
            expect(params?.[1]).toBe("sent");
            return { rows: [], rowCount: 1 };
          }
          return { rows: [], rowCount: 1 };
        },
        release: () => undefined,
      }),
    } as unknown as Db;

    const sent = await completeAutomaticInvoiceCopy(db, "a1", prepared, emailCfg, waCfg);
    expect(sent.status).toBe("sent");
    expect(fakeWa.sent).toHaveLength(1);
    expect(queries.some((q) => q.includes("update public.whatsapp_reply_items") && q.includes("status = 'resolved'"))).toBe(true);

    // Delivery status webhook for invoice_sends provider_message_id
    const statusRes = await handleStatus(
      { db, wa: waCfg, dailyLimit: () => 100 },
      { id: "wamid.out.1", status: "delivered", at: 1734523200, recipient: "+447700900123", code: null, title: null },
    );
    expect(statusRes).toEqual({ result: "status" });

    // Provider failure records failed outcome and keeps reply item pending for review
    vi.spyOn(fakeWa, "send").mockResolvedValueOnce({ ok: false, uncertain: false, error: "Provider refused" });
    const failQueries: Array<{ sql: string; params: unknown[] | undefined }> = [];
    const failDb = {
      connect: async () => ({
        on: () => undefined,
        off: () => undefined,
        removeListener: () => undefined,
        query: async (sql: string, params?: unknown[]) => {
          failQueries.push({ sql, params });
          if (sql.includes("select invoice_id from public.invoice_sends")) return { rows: [{ invoice_id: "inv-1" }], rowCount: 1 };
          return { rows: [], rowCount: 1 };
        },
        release: () => undefined,
      }),
    } as unknown as Db;
    const failed = await completeAutomaticInvoiceCopy(failDb, "a1", prepared, emailCfg, waCfg);
    expect(failed.status).toBe("failed");
    expect(failQueries.some((q) => q.sql.includes("update public.invoice_sends set result") && q.params?.[1] === "failed")).toBe(true);
    expect(failQueries.some((q) => q.sql.includes("update public.whatsapp_reply_items") && String(q.params?.[1] ?? "").includes("Automatic send failed"))).toBe(true);
  });

  it("preserves manual invoice sending safeguard against accidental double sends", async () => {
    const fakeWa = new FakeWhatsApp();
    const waCfg: WhatsAppConfig = { provider: fakeWa, allowlist: ["+447700900123"], appSecret: "s", verifyToken: "v", template: null, displayNumber: null };
    const emailCfg: EmailConfig = { provider: new FakeEmail(), allowlist: ["verified@example.com"], dailyLimit: 100 };

    const { tx } = makeSendTx({ hasLines: true, sentBefore: [{ id: "prev-1", result: "sent", channel: "email" }] });
    const preview = await (await import("../src/invoice-send.js")).previewInvoiceSend(tx, "b1", "inv-1", "email", emailCfg, waCfg);
    await expect(prepareInvoiceSend(tx, "b1", "a1", "inv-1", "email", preview!.content_hash, false, null, emailCfg, waCfg))
      .rejects.toMatchObject({ statusCode: 409, code: "already_sent" });
  });
});
