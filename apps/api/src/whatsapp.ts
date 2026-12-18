/**
 * WhatsApp through Meta's Cloud API (M13, decisions D79/D81/D82).
 *
 * Safety, in this order, all enforced by the backend (never by the browser), mirroring email:
 *   1. the business's emergency kill switch (sending_enabled; on by default for new businesses),
 *   2. an allowlist of test phones (WHATSAPP_ALLOWLIST); with no allowlist nothing is sent at all,
 *   3. ONE daily limit for the account, across email and WhatsApp,
 *   4. a delivery row BEFORE the provider is called (Meta has no idempotency key, so our row is the only guard).
 * Tests use FakeWhatsApp; they can never reach Meta. With no credentials there is no real provider at all.
 *
 * What WhatsApp allows, and what this file relies on (nothing else is assumed):
 *   - Inside the 24-hour window (the client wrote to us): free text, interactive LIST messages (up to 10 rows) and
 *     interactive REPLY BUTTONS (at most 3).
 *   - Outside it: an approved TEMPLATE only. Template quick-reply buttons carry a payload we get back on a tap.
 */
import { Buffer } from "node:buffer"; // not a global on the Supabase runtime (M13-42)
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

// ---------------------------------------------------------------- what we send
export type OutgoingWhatsApp =
  | { kind: "text"; to: string; body: string }
  | { kind: "list"; to: string; body: string; buttonLabel: string; rows: Array<{ id: string; title: string }> }
  | { kind: "buttons"; to: string; body: string; buttons: Array<{ id: string; title: string }> }
  | { kind: "template"; to: string; name: string; language: string; bodyParams: string[]; quickReplyPayloads: string[];
      /** M15: a PDF shown at the top of the template (the invoice template), by the id an upload returned */
      headerDocument?: { mediaId: string; filename: string } }
  /** M15 (D89): a PDF (the invoice), inside the 24-hour window, by the id an upload returned */
  | { kind: "document"; to: string; mediaId: string; filename: string; caption: string };

export type WaUploadResult = { ok: true; mediaId: string } | { ok: false; error: string };

/** uncertain = Meta may have sent it (timeout, network error, 5xx): never treated as "not sent". */
export type WaSendResult = { ok: true; providerId: string } | { ok: false; error: string; uncertain: boolean };
export interface WhatsAppProvider {
  readonly name: "meta" | "kapso" | "fake" | "simulation";
  send(m: OutgoingWhatsApp): Promise<WaSendResult>;
  /** M15: stores a PDF with WhatsApp, for a document message. Nothing is sent to anyone by an upload. */
  upload?(pdf: Uint8Array, filename: string): Promise<WaUploadResult>;
}

export interface WhatsAppConfig {
  provider: WhatsAppProvider | null;
  /** E.164 numbers that may receive WhatsApp; empty = none (live sending not enabled) */
  allowlist: string[];
  /** the app secret: signs every webhook call (X-Hub-Signature-256) */
  appSecret: string | null;
  /** the token we choose, echoed by Meta's one-time webhook handshake */
  verifyToken: string | null;
  /** the approved utility template for a reminder sent outside the 24-hour window */
  template: { name: string; language: string } | null;
  /** M15: the approved template that carries the invoice PDF outside the 24-hour window (Meta only; not set = only inside it) */
  invoiceTemplate?: { name: string; language: string } | null;
  /** the sending number as shown in Meta (display only; never a secret) */
  displayNumber: string | null;
  /** our sending number's id at Meta: a signed webhook call about another number is ignored (V13-13). Not set = not checked. */
  phoneNumberId?: string | null;
  /** Kapso's sandbox (D88, tests and demo only): what is needed to trust and read its incoming calls. Not set = its address refuses everything. */
  kapso?: { webhookSecret: string; phoneNumberId: string } | null;
}
/** Could a client's STOP reach us through the service that would send this message? If not, nothing may be sent (V13-05). */
export const canHearReplies = (wa: WhatsAppConfig): boolean => (wa.provider?.name === "kapso" ? !!wa.kapso : !!wa.appSecret);
export const NO_WHATSAPP: WhatsAppConfig = { provider: null, allowlist: [], appSecret: null, verifyToken: null, template: null, displayNumber: null };

const digits = (e164: string) => e164.replace(/\D/g, "");

export class MetaCloudWhatsApp implements WhatsAppProvider {
  readonly name = "meta" as const;
  constructor(private token: string, private phoneNumberId: string, private graphVersion = "v21.0", private timeoutMs = 10_000) {}

  /** The JSON body for Meta's /messages endpoint (exported through payloadFor for tests). */
  payloadFor(m: OutgoingWhatsApp): Record<string, unknown> {
    const base = { messaging_product: "whatsapp", recipient_type: "individual", to: digits(m.to) };
    switch (m.kind) {
      case "text":
        return { ...base, type: "text", text: { body: m.body, preview_url: false } };
      case "list":
        return { ...base, type: "interactive", interactive: { type: "list", body: { text: m.body },
          action: { button: m.buttonLabel, sections: [{ title: "Reply", rows: m.rows.map((r) => ({ id: r.id, title: r.title })) }] } } };
      case "buttons":
        return { ...base, type: "interactive", interactive: { type: "button", body: { text: m.body },
          action: { buttons: m.buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.title } })) } } };
      case "document":
        return { ...base, type: "document", document: { id: m.mediaId, filename: m.filename, caption: m.caption } };
      case "template":
        return { ...base, type: "template", template: { name: m.name, language: { code: m.language }, components: [
          ...(m.headerDocument ? [{ type: "header", parameters: [{ type: "document", document: { id: m.headerDocument.mediaId, filename: m.headerDocument.filename } }] }] : []),
          { type: "body", parameters: m.bodyParams.map((t) => ({ type: "text", text: t })) },
          ...m.quickReplyPayloads.map((p, i) => ({ type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload: p }] })),
        ] } };
    }
  }

  upload(pdf: Uint8Array, filename: string): Promise<WaUploadResult> {
    return uploadMedia(`https://graph.facebook.com/${this.graphVersion}/${this.phoneNumberId}/media`, { Authorization: `Bearer ${this.token}` }, pdf, filename, this.timeoutMs);
  }

  async send(m: OutgoingWhatsApp): Promise<WaSendResult> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await fetch(`https://graph.facebook.com/${this.graphVersion}/${this.phoneNumberId}/messages`, {
        method: "POST",
        signal: ctrl.signal,
        headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(this.payloadFor(m)),
      });
      const json = (await res.json().catch(() => ({}))) as { messages?: Array<{ id?: string }>; error?: { code?: number; message?: string } };
      const id = json.messages?.[0]?.id;
      if (!res.ok || !id) {
        // 4xx = refused (not sent). 5xx or a 2xx without an id = we can't be sure.
        return { ok: false, uncertain: res.ok || res.status >= 500,
          error: `WhatsApp ${res.status}${json.error?.code ? ` (${json.error.code})` : ""}: ${(json.error?.message ?? "no message id").slice(0, 200)}` };
      }
      return { ok: true, providerId: id };
    } catch (err) {
      return { ok: false, uncertain: true, error: ctrl.signal.aborted ? `WhatsApp did not answer within ${this.timeoutMs / 1000} s` : `WhatsApp unreachable: ${(err as Error).message.slice(0, 150)}` };
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Kapso's sandbox (D88): a shared test number, for tests and the demo only. Same message bodies as Meta, sent to Kapso's
 * address with Kapso's key. Only a phone that has joined the sandbox with its code can receive anything, and the sandbox has
 * no templates, so it can only answer a client who wrote in the last 24 hours. Every NoChase gate applies as for Meta.
 */
export class KapsoWhatsApp implements WhatsAppProvider {
  readonly name = "kapso" as const;
  private bodies = new MetaCloudWhatsApp("", "");
  constructor(private apiKey: string, private phoneNumberId: string, private timeoutMs = 10_000) {}

  upload(pdf: Uint8Array, filename: string): Promise<WaUploadResult> {
    return uploadMedia(`https://api.kapso.ai/meta/whatsapp/v24.0/${this.phoneNumberId}/media`, { "X-API-Key": this.apiKey }, pdf, filename, this.timeoutMs);
  }

  async send(m: OutgoingWhatsApp): Promise<WaSendResult> {
    if (m.kind === "template") return { ok: false, uncertain: false, error: "WhatsApp: the Kapso test number cannot send templates" };
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await fetch(`https://api.kapso.ai/meta/whatsapp/v24.0/${this.phoneNumberId}/messages`, {
        method: "POST",
        signal: ctrl.signal,
        redirect: "error", // the key must never follow a redirect to another address
        headers: { "X-API-Key": this.apiKey, "Content-Type": "application/json" },
        body: JSON.stringify(this.bodies.payloadFor(m)),
      });
      const json = (await res.json().catch(() => ({}))) as { messages?: Array<{ id?: string }>; error?: string | { code?: number; message?: string } };
      const id = json?.messages?.[0]?.id;
      if (!res.ok || !id) {
        // Kapso's own refusals are plain text ("Active sandbox session required..."); Meta's, passed on, are an object.
        const e = typeof json?.error === "string" ? { message: json.error } : json?.error;
        const code = e && "code" in e && e.code ? ` (${e.code})` : "";
        return { ok: false, uncertain: res.ok || res.status === 408 || res.status >= 500, error: `WhatsApp ${res.status}${code}: ${(e?.message ?? "no message id").slice(0, 200)}` };
      }
      return { ok: true, providerId: id };
    } catch (err) {
      return { ok: false, uncertain: true, error: ctrl.signal.aborted ? `WhatsApp (Kapso) did not answer within ${this.timeoutMs / 1000} s` : `WhatsApp (Kapso) unreachable: ${(err as Error).message.slice(0, 150)}` };
    } finally {
      clearTimeout(timer);
    }
  }
}

/**
 * Simulation mode (businesses.whatsapp_simulation): the message goes to the on-screen phone inside NoChase. This class has no
 * token, no address and no network call, so nothing can reach Meta through it.
 */
export const SIM_ID_PREFIX = "sim.";
export class SimulatedWhatsApp implements WhatsAppProvider {
  readonly name = "simulation" as const;
  async send(): Promise<WaSendResult> {
    return { ok: true, providerId: `${SIM_ID_PREFIX}${randomUUID()}` };
  }
}
export const SIMULATED_WHATSAPP = new SimulatedWhatsApp();

/** Stores a PDF with WhatsApp (Meta's /media, or Kapso's copy of it) and returns its id. Sends nothing to anyone. */
async function uploadMedia(url: string, auth: Record<string, string>, pdf: Uint8Array, filename: string, timeoutMs: number): Promise<WaUploadResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs * 2);
  try {
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", "application/pdf");
    form.append("file", new Blob([pdf.slice().buffer as ArrayBuffer], { type: "application/pdf" }), filename);
    const res = await fetch(url, { method: "POST", signal: ctrl.signal, redirect: "error", headers: auth, body: form });
    const json = (await res.json().catch(() => ({}))) as { id?: string; error?: string | { message?: string } };
    if (!res.ok || !json.id) {
      const msg = typeof json.error === "string" ? json.error : json.error?.message;
      return { ok: false, error: `WhatsApp upload ${res.status}: ${(msg ?? "no media id").slice(0, 200)}` };
    }
    return { ok: true, mediaId: json.id };
  } catch (err) {
    return { ok: false, error: ctrl.signal.aborted ? "WhatsApp did not take the PDF in time" : `WhatsApp unreachable: ${(err as Error).message.slice(0, 150)}` };
  } finally {
    clearTimeout(timer);
  }
}

/** For tests: records every call; can be told to fail or hang. Never sends anything. */
export class FakeWhatsApp implements WhatsAppProvider {
  readonly name = "fake" as const;
  sent: OutgoingWhatsApp[] = [];
  /** a tag per instance: message ids are unique across test runs, like Meta's (a repeated id would match an old delivery) */
  private tag = Math.random().toString(36).slice(2, 8);
  /** fail = refused (4xx); hang = no answer, not sent; lostReply = SENT but the answer was lost (the dangerous case) */
  mode: "ok" | "fail" | "hang" | "lostReply" = "ok";
  uploads: string[] = [];
  uploadFails = false;
  async upload(pdf: Uint8Array, filename: string): Promise<WaUploadResult> {
    if (this.uploadFails) return { ok: false, error: "WhatsApp upload 400: refused" };
    if (pdf.length < 100 || String.fromCharCode(...pdf.subarray(0, 5)) !== "%PDF-") return { ok: false, error: "not a PDF" };
    this.uploads.push(filename);
    return { ok: true, mediaId: `media-${this.tag}-${this.uploads.length}` };
  }
  async send(m: OutgoingWhatsApp): Promise<WaSendResult> {
    if (this.mode === "fail") return { ok: false, uncertain: false, error: "WhatsApp 400 (131047): refused" };
    if (this.mode === "hang") { await new Promise((r) => setTimeout(r, 50)); return { ok: false, uncertain: true, error: "WhatsApp did not answer within 10 s" }; }
    this.sent.push(m);
    if (this.mode === "lostReply") return { ok: false, uncertain: true, error: "WhatsApp unreachable: connection reset" };
    return { ok: true, providerId: `wamid.fake-${this.tag}-${this.sent.length}` };
  }
}

/** "+91 98765-43210" -> "+919876543210"; null when it can't be a phone number. */
export function normalisePhone(raw: string): string | null {
  const t = raw.trim();
  const d = digits(t);
  if (!d) return null;
  const e = `+${d}`;
  return /^\+[1-9][0-9]{6,14}$/.test(e) ? e : null;
}

/** From environment variables. Nothing set = WhatsApp off. */
export function whatsappConfigFromEnv(get: (k: string) => string | undefined): WhatsAppConfig {
  const token = (get("WHATSAPP_ACCESS_TOKEN") ?? "").trim();
  const phoneId = (get("WHATSAPP_PHONE_NUMBER_ID") ?? "").trim();
  const tpl = (get("WHATSAPP_TEMPLATE_REMINDER") ?? "").trim();
  const invTpl = (get("WHATSAPP_TEMPLATE_INVOICE") ?? "").trim();
  // Kapso (D88) sends only when it is named here. If its key is missing, nothing is sent: it never falls back to Meta unnoticed.
  // A name we don't know sends nothing either.
  const chosen = (get("WHATSAPP_PROVIDER") ?? "").trim().toLowerCase();
  const useKapso = chosen === "kapso";
  const useMeta = chosen === "" || chosen === "meta";
  const kKey = (get("KAPSO_API_KEY") ?? "").trim();
  const kPhone = (get("KAPSO_PHONE_NUMBER_ID") ?? "").trim();
  const kSecret = (get("KAPSO_WEBHOOK_SECRET") ?? "").trim();
  const kPhoneOk = /^\d{5,30}$/.test(kPhone);
  return {
    provider: useKapso ? (kKey && kPhoneOk ? new KapsoWhatsApp(kKey, kPhone) : null)
      : useMeta && token && /^\d{5,30}$/.test(phoneId) ? new MetaCloudWhatsApp(token, phoneId, get("WHATSAPP_GRAPH_VERSION")?.trim() || "v21.0") : null,
    allowlist: (get("WHATSAPP_ALLOWLIST") ?? "").split(",").map((s) => normalisePhone(s)).filter((s): s is string => !!s),
    appSecret: (get("WHATSAPP_APP_SECRET") ?? "").trim() || null,
    verifyToken: (get("WHATSAPP_VERIFY_TOKEN") ?? "").trim() || null,
    template: tpl && !useKapso ? { name: tpl, language: (get("WHATSAPP_TEMPLATE_LANGUAGE") ?? "").trim() || "en" } : null,
    invoiceTemplate: invTpl && !useKapso ? { name: invTpl, language: (get("WHATSAPP_TEMPLATE_LANGUAGE") ?? "").trim() || "en" } : null,
    displayNumber: (get(useKapso ? "KAPSO_DISPLAY_NUMBER" : "WHATSAPP_DISPLAY_NUMBER") ?? "").trim() || null,
    phoneNumberId: phoneId || null,
    // Read even when Kapso is not the sender: a STOP sent to the test number must still be heard after switching back.
    kapso: kSecret && kPhoneOk ? { webhookSecret: kSecret, phoneNumberId: kPhone } : null,
  };
}

// ---------------------------------------------------------------- the webhook
/** Meta signs the raw body: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(body, app secret). Constant-time compare. */
export function verifySignature(rawBody: string, header: string | undefined, appSecret: string | null): boolean {
  if (!appSecret || !header || !header.startsWith("sha256=")) return false;
  const given = header.slice(7).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(given)) return false;
  const want = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  return timingSafeEqual(Buffer.from(given, "hex"), want);
}
export const signBody = (rawBody: string, appSecret: string) => `sha256=${createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex")}`;

/** Kapso signs the raw body too: X-Webhook-Signature = the HMAC-SHA256 in hex, with no "sha256=" in front. */
export const verifyKapsoSignature = (rawBody: string, header: string | undefined, secret: string | null): boolean =>
  typeof header === "string" && verifySignature(rawBody, `sha256=${header}`, secret);

export interface WaStatus { id: string; status: "sent" | "delivered" | "read" | "failed"; recipient: string | null; at: number | null; code: number | null; title: string | null }
export interface WaMessage {
  id: string; phone: string; at: number | null;
  /** text = free text; tap = a list/button/template-button tap (id carries our code); other = media, location, etc. */
  type: "text" | "tap" | "other";
  text: string | null; payload: string | null;
}
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
/**
 * Text from a client or from Meta, made safe to store. Postgres cannot hold a NUL character (error 22021), and one such
 * character in a signed payload made the whole webhook answer 500 for ever, because Meta retries the same batch (V13-08).
 * So: NUL and the other control characters go (new lines, carriage returns and tabs stay), and a lone half of a surrogate
 * pair (not valid text) becomes the replacement character. Words in any language are untouched.
 */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export const cleanText = (s: string): string => s.replace(CONTROL_CHARS, "").replace(LONE_SURROGATE, "�");
const strOf = (v: unknown, max = 4096): string | null => {
  if (typeof v !== "string") return null;
  const t = cleanText(v.slice(0, max)); // cut first, so a pair the cut splits in half is repaired too
  return t.length > 0 ? t : null;
};

/** The opt-in test printout (M13_DEBUG): only the exact value "1", and never in production (V13-24: "0" or "false" used to turn it on). */
export const m13Debug = (): boolean => process.env.M13_DEBUG === "1" && process.env.NODE_ENV !== "production";

/** Reads Meta's payload; anything of an unknown shape is ignored (never throws). */
export interface WaWebhook {
  statuses: WaStatus[]; messages: WaMessage[];
  /** client messages with no usable phone number: they can't be placed, not even a STOP, so the caller writes a warning */
  unplaced?: number;
}
export function parseWebhook(body: unknown, phoneNumberId: string | null = null): WaWebhook {
  const out: WaWebhook = { statuses: [], messages: [] };
  const entries = Array.isArray(obj(body)?.entry) ? (obj(body)!.entry as unknown[]) : [];
  for (const e of entries) {
    const changes = Array.isArray(obj(e)?.changes) ? (obj(e)!.changes as unknown[]) : [];
    for (const ch of changes) {
      const v = obj(obj(ch)?.value);
      if (!v) continue;
      if (phoneNumberId && strOf(obj(v.metadata)?.phone_number_id, 40) !== phoneNumberId) continue;
      for (const s of Array.isArray(v.statuses) ? v.statuses : []) {
        const so = obj(s);
        const id = strOf(so?.id, 300);
        const st = strOf(so?.status, 20);
        if (!so || !id || !st || !["sent", "delivered", "read", "failed"].includes(st)) continue;
        const err = obj(Array.isArray(so.errors) ? so.errors[0] : null);
        out.statuses.push({ id, status: st as WaStatus["status"], recipient: strOf(so.recipient_id, 30), at: Number(so.timestamp) || null,
          code: typeof err?.code === "number" ? err.code : null, title: strOf(err?.title, 200) ?? strOf(err?.message, 200) });
      }
      for (const m of Array.isArray(v.messages) ? v.messages : []) {
        const mo = obj(m);
        const id = strOf(mo?.id, 300);
        const from = strOf(mo?.from, 30);
        const phone = from ? normalisePhone(from) : null;
        if (mo && !phone) out.unplaced = (out.unplaced ?? 0) + 1;
        if (!mo || !id || !phone) continue;
        const base = { id, phone, at: Number(mo.timestamp) || null };
        const type = strOf(mo.type, 30);
        if (type === "text") {
          out.messages.push({ ...base, type: "text", text: strOf(obj(mo.text)?.body, 4096), payload: null });
        } else if (type === "interactive") {
          const i = obj(mo.interactive);
          const r = obj(i?.list_reply) ?? obj(i?.button_reply);
          out.messages.push({ ...base, type: "tap", text: strOf(r?.title, 200), payload: strOf(r?.id, 256) });
        } else if (type === "button") {
          const b = obj(mo.button);
          out.messages.push({ ...base, type: "tap", text: strOf(b?.text, 200), payload: strOf(b?.payload, 256) });
        } else {
          out.messages.push({ ...base, type: "other", text: null, payload: null });
        }
      }
    }
  }
  return out;
}

/** A typed STOP, or a tap on one of our "Stop WhatsApp" choices. */
const isStop = (m: Record<string, unknown>): boolean => {
  const i = obj(m.interactive);
  const tapped = strOf((obj(i?.list_reply) ?? obj(i?.button_reply))?.id, 256) ?? strOf(obj(m.button)?.payload, 256);
  return isStopKeyword(strOf(obj(m.text)?.body, 100)) || decodeAction(tapped)?.action === "stop";
};
/**
 * Kapso's payload, turned into Meta's and read by the same parser, so both follow the same rules. Its webhook can send:
 *   - Meta's own payload, passed on unchanged (kind "meta"), or
 *   - Kapso's: one { message, conversation, phone_number_id }, or a batch of them in "data" (kind "kapso").
 * Anything not marked with our number id is ignored. Other Kapso customers share the sandbox number itself: what keeps their
 * messages out is Kapso's own routing (a phone belongs to the project it joined) and our webhook secret.
 */
export function parseKapsoWebhook(body: unknown, phoneNumberId: string): WaWebhook {
  const b = obj(body);
  if (!b || Array.isArray(b.entry)) return parseWebhook(b, phoneNumberId);
  const changes = ((Array.isArray(b.data) ? b.data : [b]) as unknown[]).flatMap((item): Array<{ value: Record<string, unknown> }> => {
    const it = obj(item);
    const m = obj(it?.message);
    const k = obj(m?.kapso);
    const conv = obj(it?.conversation);
    if (!it || !m || !k) return [];
    // passive = another app answers this message, so we leave it alone; a STOP still counts
    if (k.passive === true && !(k.direction === "inbound" && isStop(m))) return [];
    const client = strOf(conv?.phone_number, 30);
    const metadata = { phone_number_id: it.phone_number_id ?? conv?.phone_number_id ?? k.phone_number_id };
    // a batch can leave out "from"; the conversation then has the client's number
    if (k.direction === "inbound") return [{ value: { metadata, messages: [{ ...m, from: strOf(m.from, 30) || client }] } }];
    if (k.direction !== "outbound") return [];
    // "statuses" is the whole history, oldest first: the last entry with the current status has Meta's error code
    const last = (Array.isArray(k.statuses) ? k.statuses : []).map(obj).filter((s) => s?.status === k.status).pop();
    return [{ value: { metadata, statuses: [{ id: m.id, status: k.status, timestamp: m.timestamp, ...last, recipient_id: strOf(last?.recipient_id, 30) || strOf(m.to, 30) || client }] } }];
  });
  return parseWebhook({ entry: [{ changes }] }, phoneNumberId);
}

// ---------------------------------------------------------------- STOP
const STOP_WORDS = new Set(["stop", "unsubscribe", "cancel", "end", "quit"]);
/** The WHOLE message is a stop word (any case, punctuation around it ignored): "please don't stop" is not a stop. */
export function isStopKeyword(text: string | null | undefined): boolean {
  if (!text) return false;
  return STOP_WORDS.has(text.trim().toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, ""));
}

// ---------------------------------------------------------------- the buttons a client taps
export type ReplyAction = "pay" | "time" | "query" | "more" | "paid" | "stop";
const ACTIONS: ReplyAction[] = ["pay", "time", "query", "more", "paid", "stop"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const encodeAction = (action: ReplyAction, reminderId: string) => `nc1.${action}.${reminderId}`;
export function decodeAction(id: string | null | undefined): { action: ReplyAction; reminderId: string } | null {
  const m = /^nc1\.([a-z]+)\.([0-9a-f-]{36})$/i.exec(id ?? "");
  if (!m || !ACTIONS.includes(m[1] as ReplyAction) || !UUID.test(m[2]!)) return null;
  return { action: m[1] as ReplyAction, reminderId: m[2]!.toLowerCase() };
}

/** What the client sees. Row and button titles have WhatsApp length limits (24 and 20 characters). */
export const OPTION_TITLES: Record<Exclude<ReplyAction, "stop" | "paid"> | "paid" | "stop", string> = {
  pay: "I will pay", time: "Need more time", query: "I have a query", more: "More options", paid: "Already paid", stop: "Stop WhatsApp",
};
export const LIST_BUTTON_LABEL = "Reply options";
export function reminderOptions(reminderId: string): Array<{ id: string; title: string }> {
  return (["pay", "time", "query", "more"] as const).map((a) => ({ id: encodeAction(a, reminderId), title: OPTION_TITLES[a] }));
}
export function moreOptions(reminderId: string): Array<{ id: string; title: string }> {
  return (["paid", "stop"] as const).map((a) => ({ id: encodeAction(a, reminderId), title: OPTION_TITLES[a] }));
}

// ---------------------------------------------------------------- fixed service replies (never reminders)
export const SERVICE_TEXT = {
  ask_pay: "Thank you. On what date will you pay? For example: 20 December",
  ask_time: "No problem. By what date do you need? You can add a short reason. For example: 20 December, waiting for my own client's payment",
  ask_query: "Please write your question and we will get back to you.",
  ask_paid: "Thank you for letting us know. What date did you pay? If you have a transaction reference, please add it. For example: 12 December, reference 48213",
  retry_date: "Sorry, we could not read that date. Please write it like this: 20 December",
  options: "What would you like to do?",
  ack: (business: string) => `Thank you. We have noted your reply and ${business} will review it.`,
  stop_ack: (business: string) => `You will not receive any more WhatsApp messages from ${business}.`,
} as const;

// ---------------------------------------------------------------- reading a date from a client's words
const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
  aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const pad = (n: number) => String(n).padStart(2, "0");
const isoOf = (y: number, m: number, d: number): string | null => {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
};
const addDaysIso = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Reads ONE date the client wrote, and returns the rest of their words (a reason, a reference).
 * Understood: 2026-12-20, "20 December", "20th Dec 2026", "December 20", "Dec 20, 2026", "today", "tomorrow".
 * Not guessed: "5/12" (5 December or 12 May?), "next week", "end of the month": date = null, so a person decides.
 * A date with no year takes the year that puts it closest to today in the wanted direction.
 * Two different dates ("half on 20 December, the rest on 5 January"): neither is picked (V13-09); a person decides.
 */
export function parseReplyDate(text: string, today: string, prefer: "future" | "past"): { date: string | null; rest: string } {
  const one = parseOneDate(text, today, prefer);
  if (!one.date) return one;
  const second = parseOneDate(one.rest, today, prefer).date;
  return second && second !== one.date ? { date: null, rest: text.trim().slice(0, 1000) } : one;
}
function parseOneDate(text: string, today: string, prefer: "future" | "past"): { date: string | null; rest: string } {
  const t = text.trim();
  const fin = (date: string | null, m: RegExpExecArray | null) => ({
    date,
    rest: (m ? `${t.slice(0, m.index)} ${t.slice(m.index + m[0].length)}` : t).replace(/\s+/g, " ").replace(/^[\s,;:.\-–—]+|[\s,;:.\-–—]+$/g, "").slice(0, 1000),
  });
  const yearFor = (m: number, d: number, y: number | null): string | null => {
    if (y !== null) return isoOf(y, m, d);
    const ty = Number(today.slice(0, 4));
    const cands = [ty - 1, ty, ty + 1].map((yy) => isoOf(yy, m, d)).filter((x): x is string => !!x);
    const ok = prefer === "future" ? cands.filter((c) => c >= today) : cands.filter((c) => c <= today);
    return (prefer === "future" ? ok[0] : ok[ok.length - 1]) ?? null;
  };
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(t);
  if (m) return fin(isoOf(Number(m[1]), Number(m[2]), Number(m[3])), m);
  m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH_RE}\\b\\.?(?:,?\\s+(\\d{4}))?`, "i").exec(t);
  if (m) return fin(yearFor(MONTHS[m[2]!.toLowerCase()]!, Number(m[1]), m[3] ? Number(m[3]) : null), m);
  m = new RegExp(`\\b${MONTH_RE}\\b\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4}))?`, "i").exec(t);
  if (m) return fin(yearFor(MONTHS[m[1]!.toLowerCase()]!, Number(m[2]), m[3] ? Number(m[3]) : null), m);
  m = /\btomorrow\b/i.exec(t);
  if (m) return fin(prefer === "future" ? addDaysIso(today, 1) : null, m);
  m = /\btoday\b/i.exec(t);
  if (m) return fin(today, m);
  return fin(null, null);
}
