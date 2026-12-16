/**
 * Milestone 10 (D67): the business mailbox, read through Composio. READ ONLY: nothing is ever sent from the mailbox
 * (reminders stay on Resend). NoChase stores no email content; messages are fetched live and shown, then forgotten.
 *
 * Composio REST v3.1 (https://backend.composio.dev/api/v3.1, header x-api-key), as documented on 2026-11-30:
 *   POST   /connected_accounts/link        { auth_config_id, user_id, callback_url } -> { redirect_url, connected_account_id }
 *   GET    /connected_accounts/{id}        -> { status: "ACTIVE" | ..., ... }
 *   DELETE /connected_accounts/{id}?revoke_on_delete=true
 *   POST   /tools/execute/{tool_slug}      { connected_account_id, user_id, arguments } (body names to confirm in the live test)
 * Webhooks: headers webhook-id, webhook-timestamp, webhook-signature; HMAC-SHA256 (base64) over
 * "{id}.{timestamp}.{rawBody}" with the secret's bytes; 5-minute tolerance. Payload: { type, metadata: {
 * connected_account_id, trigger_slug }, data: {...} }.
 * Gmail message field names are not documented: the readers below accept the common spellings (messageId / id,
 * threadId, sender / from, subject, messageTimestamp / internalDate, messageText / preview.body / snippet).
 *
 * M10b (D72 #7): Outlook through the same Composio REST calls, read only:
 *   OUTLOOK_GET_PROFILE { user_id: "me" }                 -> mail / userPrincipalName
 *   OUTLOOK_SEARCH_MESSAGES { query (KQL), size, user_id }  -> hits[].resource (or hitId) with Microsoft Graph fields
 *   OUTLOOK_GET_MESSAGE { message_id, user_id }           -> id, conversationId, from.emailAddress, toRecipients,
 *                                                            subject, receivedDateTime, bodyPreview / body.content
 *   trigger OUTLOOK_MESSAGE_TRIGGER (inbox): the alert carries only the message id; the sender is read afterwards.
 */
import { Buffer } from "node:buffer";
import { createHmac, timingSafeEqual } from "node:crypto";

export interface MailItem {
  id: string; threadId: string | null; from: string; to: string; subject: string; date: string | null; preview: string;
}
/** `from` is "" for an Outlook alert: the webhook reads the sender from Outlook before keeping anything. */
export interface NewMailEvent { connectedAccountId: string; messageId: string; threadId: string | null; from: string; receivedAt: string | null; provider: "gmail" | "outlook" }

export interface MailProvider {
  /** A sign-in link for the business's mailbox; the person comes back to callbackUrl. */
  connectLink(businessId: string, callbackUrl: string): Promise<{ redirectUrl: string; connectedAccountId: string }>;
  /** Whether the connection is ready, and the mailbox address when it can be read. */
  connectionStatus(connectedAccountId: string, businessId: string): Promise<{ active: boolean; email: string | null }>;
  disconnect(connectedAccountId: string): Promise<void>;
  /** Up to `max` messages matching a Gmail search query, newest first. */
  search(connectedAccountId: string, businessId: string, query: string, max: number): Promise<MailItem[]>;
  /** One message by id. */
  message(connectedAccountId: string, businessId: string, messageId: string): Promise<MailItem | null>;
  /** Switches on the "new email" trigger for this mailbox (repeating it changes nothing). */
  ensureNewMailTrigger(connectedAccountId: string, businessId: string): Promise<void>;
}
/** `provider` is Gmail (M10); `outlook` is Outlook (M10b). A business connects one of them. */
export interface MailConfig { provider: MailProvider | null; outlook?: MailProvider | null; webhookSecret: string | null; appUrl: string | null }

/** A refusal from the mailbox service: its HTTP status and, for set-up calls only, its own short error text. */
export class MailServiceError extends Error {
  constructor(public status: number, public reason: string | null) { super(`mailbox service answered ${status}`); }
}

const BASE = "https://backend.composio.dev/api/v3.1";
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");
/** "Priya <ap@acme.example.com>" → "ap@acme.example.com" */
export function emailOf(from: string): string {
  const m = /<([^<>@\s]+@[^<>\s]+)>/.exec(from);
  return (m ? m[1]! : from).trim().toLowerCase();
}
/**
 * The message as plain text: no HTML, no quoted history, paragraphs kept. Long enough to read a client's email inside
 * NoChase (D54 #5); with the subject it still fits the 4,000 characters the AI suggestion accepts.
 */
export function cleanPreview(text: string, max = 3600): string {
  const plain = text.replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<br\s*\/?>|<\/(?:p|div|li|tr|h[1-6])>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const cut = plain.split(/\n\s*On .{5,200} wrote:\s*\n|\n-{2,}\s*Original Message/i)[0] ?? plain;
  const one = cut.replace(/\r/g, "").replace(/[^\S\n]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
}
function toItem(m: Record<string, unknown>): MailItem | null {
  const id = str(m.messageId ?? m.id ?? m.message_id);
  if (!id) return null;
  const preview = m.preview && typeof m.preview === "object" ? str((m.preview as Record<string, unknown>).body) : "";
  const ts = str(m.messageTimestamp ?? m.internalDate ?? m.date ?? m.timestamp);
  const date = /^\d{12,14}$/.test(ts) ? new Date(Number(ts)).toISOString() : ts || null;
  return {
    id, threadId: str(m.threadId ?? m.thread_id) || null,
    from: str(m.sender ?? m.from), to: str(m.to ?? m.recipient), subject: str(m.subject).slice(0, 300),
    date, preview: cleanPreview(str(m.messageText ?? m.text ?? m.snippet) || preview),
  };
}

export class ComposioMail implements MailProvider {
  constructor(protected key: string, protected gmailAuthConfigId: string) {}
  protected async call(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
    const res = await fetch(`${BASE}${path}`, {
      method, signal: AbortSignal.timeout(15_000),
      headers: { "x-api-key": this.key, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    if (!res.ok) {
      // Only Composio's own error code/message is kept (never the body as a whole: on mail calls it may hold mail data).
      let reason: string | null = null;
      try {
        const j = JSON.parse(text) as Record<string, unknown>;
        const e = (j.error && typeof j.error === "object" ? j.error : j) as Record<string, unknown>;
        reason = [str(e.code ?? e.slug ?? e.error_code), str(e.message ?? j.message)].filter(Boolean).join(": ").slice(0, 200) || null;
      } catch { /* not JSON */ }
      throw new MailServiceError(res.status, reason);
    }
    try { return text ? JSON.parse(text) as Record<string, unknown> : {}; } catch { throw new Error("mailbox service sent an unexpected answer"); }
  }
  protected async tool(slug: string, connectedAccountId: string, businessId: string, args: Record<string, unknown>) {
    const r = await this.call("POST", `/tools/execute/${slug}`, { connected_account_id: connectedAccountId, user_id: businessId, arguments: args });
    if (r.successful === false || r.error) throw new Error("the mailbox couldn't be read (reconnect it in Settings)");
    return (r.data ?? r) as Record<string, unknown>;
  }
  async connectLink(businessId: string, callbackUrl: string) {
    const r = await this.call("POST", "/connected_accounts/link", { auth_config_id: this.gmailAuthConfigId, user_id: businessId, callback_url: callbackUrl });
    const redirectUrl = str(r.redirect_url);
    const connectedAccountId = str(r.connected_account_id);
    if (!redirectUrl.startsWith("https://") || !connectedAccountId) throw new Error("mailbox service sent an unexpected answer");
    return { redirectUrl, connectedAccountId };
  }
  async connectionStatus(connectedAccountId: string, businessId: string) {
    const r = await this.call("GET", `/connected_accounts/${encodeURIComponent(connectedAccountId)}`);
    const active = str(r.status).toUpperCase() === "ACTIVE" && r.is_disabled !== true;
    if (!active) return { active: false, email: null };
    let email: string | null = null;
    try {
      const p = await this.tool("GMAIL_GET_PROFILE", connectedAccountId, businessId, { user_id: "me" });
      const e = str(p.emailAddress ?? p.email ?? (p.response_data as Record<string, unknown> | undefined)?.emailAddress);
      email = /@/.test(e) ? e.toLowerCase() : null;
    } catch { /* the address is shown when it can be read */ }
    return { active, email };
  }
  async disconnect(connectedAccountId: string) {
    await this.call("DELETE", `/connected_accounts/${encodeURIComponent(connectedAccountId)}?revoke_on_delete=true`);
  }
  /** POST /trigger_instances/{slug}/upsert: creates the trigger, or keeps the existing one (to confirm in the live test). */
  async ensureNewMailTrigger(connectedAccountId: string, businessId: string) {
    // user_id is required when the Composio project has 2FA on (live test, 2026-11-30); it is the business id.
    await this.call("POST", "/trigger_instances/GMAIL_NEW_GMAIL_MESSAGE/upsert", { user_id: businessId, connected_account_id: connectedAccountId, trigger_config: { labelIds: "INBOX", interval: 1 } });
  }
  async search(connectedAccountId: string, businessId: string, query: string, max: number) {
    const d = await this.tool("GMAIL_FETCH_EMAILS", connectedAccountId, businessId, { user_id: "me", query, max_results: max, verbose: true, include_payload: false });
    const list = (Array.isArray(d.messages) ? d.messages : Array.isArray(d) ? d : []) as Array<Record<string, unknown>>;
    return list.map(toItem).filter((x): x is MailItem => x !== null);
  }
  async message(connectedAccountId: string, businessId: string, messageId: string) {
    const d = await this.tool("GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID", connectedAccountId, businessId, { user_id: "me", message_id: messageId, format: "full" });
    return toItem(d);
  }
}

/** A Graph message (Outlook) -> MailItem; search hits carry it under `resource` (id may be `hitId`). */
export function outlookItem(raw: Record<string, unknown>): MailItem | null {
  const r = (raw.resource && typeof raw.resource === "object" ? raw.resource : raw) as Record<string, unknown>;
  const id = str(r.id) || str(raw.hitId) || str(raw.id);
  if (!id) return null;
  const addr = (v: unknown) => {
    const e = (v && typeof v === "object" ? (v as Record<string, unknown>).emailAddress : null) as Record<string, unknown> | null;
    if (!e) return "";
    const a = str(e.address), n = str(e.name);
    return a ? (n && n !== a ? `${n} <${a}>` : a) : "";
  };
  const body = r.body && typeof r.body === "object" ? str((r.body as Record<string, unknown>).content) : "";
  return {
    id, threadId: str(r.conversationId) || null,
    from: addr(r.from) || addr(r.sender),
    to: (Array.isArray(r.toRecipients) ? r.toRecipients : []).map(addr).filter(Boolean).join(", "),
    subject: str(r.subject).slice(0, 300),
    date: str(r.receivedDateTime ?? r.sentDateTime) || null,
    preview: cleanPreview(str(r.bodyPreview ?? r.summary) || body),
  };
}
const listIn = (d: unknown, key: string): Array<Record<string, unknown>> => {
  if (!d || typeof d !== "object") return [];
  const o = d as Record<string, unknown>;
  if (Array.isArray(o[key])) return o[key] as Array<Record<string, unknown>>;
  for (const k of Object.keys(o)) { const f = listIn(o[k], key); if (f.length) return f; }
  return [];
};

/** Outlook search (KQL): the client's addresses, quoted, as sender or recipient, in the last 90 days. */
export function outlookQuery(emails: string[], now = new Date()): string {
  const since = new Date(now.getTime() - 90 * 86_400_000).toISOString().slice(0, 10);
  const list = emails.map((e) => `from:"${e}" OR to:"${e}"`).join(" OR ");
  return `(${list}) AND received>=${since}`;
}

export class ComposioOutlook extends ComposioMail {
  override async connectionStatus(connectedAccountId: string, businessId: string) {
    const r = await this.call("GET", `/connected_accounts/${encodeURIComponent(connectedAccountId)}`);
    const active = str(r.status).toUpperCase() === "ACTIVE" && r.is_disabled !== true;
    if (!active) return { active: false, email: null };
    let email: string | null = null;
    try {
      const p = await this.tool("OUTLOOK_GET_PROFILE", connectedAccountId, businessId, { user_id: "me" });
      const e = str(p.mail ?? p.userPrincipalName ?? p.email ?? (p.response_data as Record<string, unknown> | undefined)?.mail);
      email = /@/.test(e) ? e.toLowerCase() : null;
    } catch { /* the address is shown when it can be read */ }
    return { active, email };
  }
  override async ensureNewMailTrigger(connectedAccountId: string, businessId: string) {
    await this.call("POST", "/trigger_instances/OUTLOOK_MESSAGE_TRIGGER/upsert", { user_id: businessId, connected_account_id: connectedAccountId, trigger_config: {} });
  }
  override async search(connectedAccountId: string, businessId: string, query: string, max: number) {
    let list: Array<Record<string, unknown>>;
    try {
      const d = await this.tool("OUTLOOK_SEARCH_MESSAGES", connectedAccountId, businessId, { query, size: Math.min(max, 25), user_id: "me" });
      const hits = listIn(d, "hits");
      list = hits.length ? hits : listIn(d, "value").length ? listIn(d, "value") : listIn(d, "messages");
    } catch {
      // Microsoft Search may not cover personal outlook.com mailboxes: read the inbox with a filter instead
      // (emails FROM the client; the addresses are the quoted, checked ones in the query)
      const emails = [...query.matchAll(/from:"([^"]+)"/g)].map((m) => m[1]!).slice(0, 10);
      const since = /received>=(\d{4}-\d{2}-\d{2})/.exec(query)?.[1] ?? new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
      const who = emails.map((e) => `from/emailAddress/address eq '${e.replace(/'/g, "''")}'`).join(" or ");
      const d = await this.tool("OUTLOOK_QUERY_EMAILS", connectedAccountId, businessId,
        { filter: `(${who}) and receivedDateTime ge ${since}T00:00:00Z`, top: Math.min(max, 25), orderby: "receivedDateTime desc", user_id: "me" });
      list = listIn(d, "value").length ? listIn(d, "value") : listIn(d, "messages");
    }
    return list.map(outlookItem).filter((x): x is MailItem => x !== null)
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")).slice(0, max);
  }
  override async message(connectedAccountId: string, businessId: string, messageId: string) {
    const d = await this.tool("OUTLOOK_GET_MESSAGE", connectedAccountId, businessId, { message_id: messageId, user_id: "me" });
    return outlookItem(d);
  }
}

export function mailConfigFromEnv(get: (k: string) => string | undefined): MailConfig {
  const key = get("COMPOSIO_API_KEY")?.trim();
  const auth = get("COMPOSIO_GMAIL_AUTH_CONFIG_ID")?.trim();
  const outlook = get("COMPOSIO_OUTLOOK_AUTH_CONFIG_ID")?.trim();
  return {
    provider: key && auth ? new ComposioMail(key, auth) : null,
    outlook: key && outlook ? new ComposioOutlook(key, outlook) : null,
    webhookSecret: get("COMPOSIO_WEBHOOK_SECRET")?.trim() || null,
    appUrl: get("WEB_APP_URL")?.trim() || null,
  };
}

/** Checks a Composio webhook (Standard Webhooks style). Returns false for anything wrong, old or unsigned. */
export function verifyWebhook(headers: Record<string, string | string[] | undefined>, rawBody: string, secret: string, nowSec = Math.floor(Date.now() / 1000)): boolean {
  const h = (k: string) => { const v = headers[k]; return Array.isArray(v) ? v[0] ?? "" : v ?? ""; };
  const id = h("webhook-id"), ts = h("webhook-timestamp"), sig = h("webhook-signature");
  if (!id || !/^\d{1,12}$/.test(ts) || !sig || !secret) return false;
  if (Math.abs(nowSec - Number(ts)) > 300) return false;
  const expected = createHmac("sha256", Buffer.from(secret, "utf8")).update(`${id}.${ts}.${rawBody}`).digest();
  // "v1,<base64>" (several may be sent, separated by spaces)
  for (const part of sig.split(" ")) {
    const b64 = part.includes(",") ? part.slice(part.indexOf(",") + 1) : part;
    let got: Buffer;
    try { got = Buffer.from(b64, "base64"); } catch { continue; }
    if (got.length === expected.length && timingSafeEqual(got, expected)) return true;
  }
  return false;
}

/** An event time as ISO, from milliseconds, seconds or a date string; null when unreadable or more than a day ahead. */
export function eventTime(ts: string, now = Date.now()): string | null {
  if (!ts) return null;
  const n = /^\d{9,11}$/.test(ts) ? Number(ts) * 1000 : /^\d{12,14}$/.test(ts) ? Number(ts) : Date.parse(ts);
  if (!Number.isFinite(n) || n > now + 86_400_000 || n < 946_684_800_000) return null;
  return new Date(n).toISOString();
}

/** Reads a Gmail or Outlook new-message event; null for anything else. */
export function readNewMailEvent(payload: unknown): NewMailEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const p = payload as Record<string, unknown>;
  const meta = (p.metadata ?? {}) as Record<string, unknown>;
  const slug = str(meta.trigger_slug ?? p.trigger_slug);
  const data = (p.data ?? {}) as Record<string, unknown>;
  if (slug === "OUTLOOK_MESSAGE_TRIGGER") {
    // Outlook sends the message id (the sender, when present, is used; otherwise it is read from Outlook)
    const connectedAccountId = str(meta.connected_account_id ?? data.connected_account_id ?? data.connection_id);
    const om = (data.outlook_message && typeof data.outlook_message === "object" ? data.outlook_message : data.message && typeof data.message === "object" ? data.message : {}) as Record<string, unknown>;
    const messageId = str(om.id ?? data.message_id ?? data.id);
    if (!connectedAccountId || !messageId) return null;
    const item = outlookItem({ ...om, id: messageId });
    return { connectedAccountId, messageId, threadId: item?.threadId ?? null, from: item?.from ? emailOf(item.from) : "", receivedAt: eventTime(str(om.receivedDateTime)), provider: "outlook" };
  }
  if (slug !== "GMAIL_NEW_GMAIL_MESSAGE") return null; // only the new-message triggers (audit V10-A10)
  const connectedAccountId = str(meta.connected_account_id ?? data.connected_account_id ?? data.connection_id);
  const messageId = str(data.message_id ?? data.messageId ?? data.id);
  const from = emailOf(str(data.sender ?? data.from));
  if (!connectedAccountId || !messageId || !from.includes("@")) return null;
  return {
    connectedAccountId, messageId, threadId: str(data.thread_id ?? data.threadId) || null, from,
    receivedAt: eventTime(str(data.message_timestamp ?? data.messageTimestamp ?? data.internalDate)), provider: "gmail",
  };
}

/** Stand-in for tests: a mailbox in memory. */
export class FakeMail implements MailProvider {
  links = 0;
  active = true;
  email = "billing@test.example.com";
  messages: MailItem[] = [];
  lastQuery = "";
  fail = false;
  disconnected: string[] = [];
  async connectLink(businessId: string) { this.links += 1; return { redirectUrl: `https://connect.example.com/${businessId}`, connectedAccountId: `ca_${businessId.slice(0, 8)}_${this.links}` }; }
  async connectionStatus() { return { active: this.active, email: this.active ? this.email : null }; }
  async disconnect(id: string) { this.disconnected.push(id); }
  async search(_c: string, _b: string, query: string, max: number) { if (this.fail) throw new Error("mailbox service answered 500"); this.lastQuery = query; return this.messages.slice(0, max); }
  async message(_c: string, _b: string, id: string) { return this.messages.find((m) => m.id === id) ?? null; }
  triggers: string[] = [];
  triggerFail = false;
  async ensureNewMailTrigger(id: string) { if (this.triggerFail) throw new MailServiceError(400, "trigger refused"); if (!this.triggers.includes(id)) this.triggers.push(id); }
}
