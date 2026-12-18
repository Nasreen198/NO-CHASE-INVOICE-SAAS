/**
 * Email sending (FR-16, decision D1: Resend; D10: no own domain in the demo, so the sender is onboarding@resend.dev
 * and Resend only delivers to the account's own address).
 *
 * Safety, in this order, all enforced by the backend (never by the browser):
 *   1. the business's emergency kill switch (sending_enabled; on by default for new businesses),
 *   2. an allowlist of test recipients (EMAIL_ALLOWLIST); with no allowlist nothing is sent at all,
 *   3. an account-wide daily limit (Resend free plan: 100/day),
 *   4. an idempotency key per reminder + content, also passed to Resend, so a retry never sends twice.
 * Tests use FakeEmail; they can never reach Resend.
 */
export interface OutgoingEmail {
  fromName: string;
  replyTo: string | null;
  to: string;
  subject: string;
  text: string;
  idempotencyKey: string;
  /** M15: files sent with the email (the invoice PDF), as base64 */
  attachments?: Array<{ filename: string; contentBase64: string }>;
}
/** uncertain = the provider may have sent it (timeout, network error, 5xx): never treated as "not sent" (V5-02). */
export type SendResult = { ok: true; providerId: string } | { ok: false; error: string; uncertain: boolean };
export interface EmailProvider {
  readonly name: "resend" | "fake";
  send(m: OutgoingEmail): Promise<SendResult>;
}

export interface EmailConfig {
  provider: EmailProvider | null;
  /** lower-cased addresses that may receive email; empty = none (live sending not enabled) */
  allowlist: string[];
  dailyLimit: number;
}

/** A display name that can't break the From header (quotes, angle brackets, line breaks). */
export function safeName(name: string): string {
  return name.replace(/[\r\n"<>\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 70) || "NoChase";
}

export class ResendEmail implements EmailProvider {
  readonly name = "resend" as const;
  constructor(private apiKey: string, private fromAddress: string, private timeoutMs = 10_000) {}
  async send(m: OutgoingEmail): Promise<SendResult> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        signal: ctrl.signal,
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          // Resend keeps this key for 24 h: the same key never sends a second email.
          "Idempotency-Key": m.idempotencyKey,
        },
        body: JSON.stringify({
          from: `${safeName(m.fromName)} via NoChase <${this.fromAddress}>`,
          to: [m.to],
          subject: m.subject,
          text: m.text,
          ...(m.replyTo ? { reply_to: m.replyTo } : {}),
          ...(m.attachments?.length ? { attachments: m.attachments.map((a) => ({ filename: a.filename, content: a.contentBase64 })) } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
      if (!res.ok || !json.id) {
        // 4xx = refused (not sent). 5xx or a 2xx without an id = we can't be sure.
        return { ok: false, uncertain: res.ok || res.status >= 500, error: `Resend ${res.status}: ${(json.message ?? json.name ?? "no id").slice(0, 200)}` };
      }
      return { ok: true, providerId: json.id };
    } catch (err) {
      return { ok: false, uncertain: true, error: ctrl.signal.aborted ? `Resend did not answer within ${this.timeoutMs / 1000} s` : `Resend unreachable: ${(err as Error).message.slice(0, 150)}` };
    } finally {
      clearTimeout(timer);
    }
  }
}

/** For tests: records every call; can be told to fail or hang. Never sends anything. */
export class FakeEmail implements EmailProvider {
  readonly name = "fake" as const;
  sent: OutgoingEmail[] = [];
  /** fail = refused (4xx); hang = no answer, not sent; lostReply = SENT but the answer was lost (the dangerous case) */
  mode: "ok" | "fail" | "hang" | "lostReply" = "ok";
  /** like Resend: the same idempotency key never sends twice (within 24 h) */
  private seen = new Set<string>();
  async send(m: OutgoingEmail): Promise<SendResult> {
    if (this.mode === "fail") return { ok: false, uncertain: false, error: "Resend 422: refused" };
    if (this.mode === "hang") { await new Promise((r) => setTimeout(r, 50)); return { ok: false, uncertain: true, error: "Resend did not answer within 10 s" }; }
    if (!this.seen.has(m.idempotencyKey)) { this.seen.add(m.idempotencyKey); this.sent.push(m); }
    if (this.mode === "lostReply") return { ok: false, uncertain: true, error: "Resend unreachable: connection reset" };
    return { ok: true, providerId: `fake-${this.sent.length}` };
  }
}

/** From environment variables (production and local development). No key = no provider (sending reports it). */
export function emailConfigFromEnv(get: (k: string) => string | undefined): EmailConfig {
  const key = get("RESEND_API_KEY") ?? "";
  const from = get("EMAIL_FROM_ADDRESS") || "onboarding@resend.dev";
  return {
    provider: key.startsWith("re_") ? new ResendEmail(key, from) : null,
    allowlist: (get("EMAIL_ALLOWLIST") ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
    // ONE daily limit for the account, shared by email and WhatsApp (M13). DAILY_EMAIL_LIMIT is still read for existing setups.
    dailyLimit: (() => { const n = Number(get("DAILY_SEND_LIMIT") ?? get("DAILY_EMAIL_LIMIT") ?? "100"); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 100; })(),
  };
}
