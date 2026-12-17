/**
 * Reminder templates (FR-12, asset AS-07). Wording written 2026-11-23 from the approved example in the
 * Complete PRD §20.4 and the safety policies P1-P10 (polite, facts only, no fees, threats or links).
 * APPROVED by Nasreen on 2026-11-23 (AS-07). Change it here only, and get the change approved.
 * Pure functions: the facts snapshot in, subject and body out. Every amount and date comes from the snapshot.
 */

export type TemplateName = "first" | "follow_up" | "partial" | "broken_promise" | "po_request";

export interface SnapshotInvoice {
  id: string;
  number: string;
  currency: string;
  exponent: number;
  total_minor: string;
  received_minor: string; // paid minus reversals
  credit_minor: string;   // credit notes minus credit reversals
  balance_minor: string;
  issue_date: string | null;
  due_date: string | null;
  days_late: number;
  promise_date: string | null;
}

export interface FactsSnapshot {
  business: { id: string; name: string };
  customer: { id: string; name: string };
  /** email is always the billing contact's address (the fallback). channel/phone only when the reminder goes by WhatsApp (M13). */
  recipient: { contact_id: string; name: string | null; email: string; channel?: "email" | "whatsapp"; phone?: string };
  template: TemplateName;
  today: string;
  invoices: SnapshotInvoice[];
  totals: Array<{ currency: string; exponent: number; balance_minor: string }>;
}

export const TEMPLATE_LABEL: Record<TemplateName, string> = {
  first: "First reminder", follow_up: "Follow-up", partial: "Part payment received", broken_promise: "Promised payment not received", po_request: "PO number request",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-10-31" -> "31 Oct 2026" (unambiguous worldwide). */
export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${Number(d)} ${MONTHS[Number(m) - 1]} ${y}`;
}

/** Exact money text from minor units: "$1,000.00", "₹350,000.00", "¥125,000", "KWD 310.500" (en-US style). */
export function formatAmount(minor: string, currency: string, exponent: number): string {
  const neg = minor.startsWith("-");
  const digits = (neg ? minor.slice(1) : minor).padStart(exponent + 1, "0");
  const decimal = exponent ? `${digits.slice(0, -exponent)}.${digits.slice(-exponent)}` : digits;
  try {
    const f = new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: exponent, maximumFractionDigits: exponent });
    // Intl may put a non-breaking space after a currency code ("KWD 310.500"); use a plain space.
    return (neg ? "-" : "") + f.format(decimal as unknown as number).replace(/ /g, " ");
  } catch {
    return `${neg ? "-" : ""}${currency} ${decimal}`;
  }
}

const list = (items: string[]) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

function invoiceLine(i: SnapshotInvoice): string {
  const money = (m: string) => formatAmount(m, i.currency, i.exponent);
  const due = i.due_date ? ` (due ${formatDate(i.due_date)})` : "";
  const paidOrCredited = BigInt(i.received_minor) + BigInt(i.credit_minor);
  if (paidOrCredited > 0n) {
    const parts = [`${money(i.total_minor)} invoiced`];
    if (BigInt(i.received_minor) > 0n) parts.push(`${money(i.received_minor)} received`);
    if (BigInt(i.credit_minor) > 0n) parts.push(`${money(i.credit_minor)} credited`);
    return `- ${i.number}: ${parts.join(", ")}, ${money(i.balance_minor)} due${due}`;
  }
  return `- ${i.number}: ${money(i.balance_minor)} due${due}`;
}

/** Renders a template from the snapshot. */
export function render(s: FactsSnapshot): { subject: string; body: string } {
  const numbers = s.invoices.map((i) => i.number);
  const plural = s.invoices.length > 1;
  const lines = s.invoices.map(invoiceLine).join("\n");
  const totals = list(s.totals.map((t) => formatAmount(t.balance_minor, t.currency, t.exponent)));
  const totalLine = s.invoices.length > 1 || s.totals.length > 1 ? `\nTotal outstanding: ${totals}\n` : "";
  const hello = `Hi ${s.customer.name} team,`;
  const signoff = `Kind regards,\n${s.business.name}`;
  const ask = "Could you let us know when we can expect payment? If anything needs checking, just reply to this email.";

  switch (s.template) {
    case "po_request":
      return {
        subject: `PO number needed: ${list(numbers)} (${s.business.name})`,
        body: [hello, "",
          `To make sure ${plural ? "these invoices" : "this invoice"} can be processed for payment, could you send us the purchase order (PO) number for:`,
          s.invoices.map((i) => `- ${i.number}`).join("\n"), "",
          "Thank you for your help.", "", signoff].join("\n"),
      };
    case "partial": {
      const paid = s.invoices.filter((i) => BigInt(i.received_minor) > 0n)
        .map((i) => `${formatAmount(i.received_minor, i.currency, i.exponent)} towards ${i.number}`);
      return {
        subject: `Payment reminder: ${list(numbers)} (${s.business.name})`,
        body: [hello, "", `Thank you for your payment of ${list(paid)}.`,
          `The following ${plural ? "amounts are" : "amount is"} still outstanding:`, lines, totalLine, ask, "", signoff].join("\n"),
      };
    }
    case "broken_promise": {
      const dates = [...new Set(s.invoices.map((i) => i.promise_date).filter((d): d is string => !!d))].map(formatDate);
      return {
        subject: `Payment reminder: ${list(numbers)} (${s.business.name})`,
        body: [hello, "", `Thank you for letting us know you planned to pay by ${list(dates)}. We haven't received the payment yet, so here is a short summary:`,
          lines, totalLine, "Could you let us know the new expected date? If the payment has already been made, please send us the payment reference.", "", signoff].join("\n"),
      };
    }
    case "follow_up":
      return {
        subject: `Following up: ${list(numbers)} (${s.business.name})`,
        body: [hello, "", `Following up on our earlier reminder, the following ${plural ? "invoices are" : "invoice is"} still outstanding:`,
          lines, totalLine, ask, "", signoff].join("\n"),
      };
    default:
      return {
        subject: `Payment reminder: ${list(numbers)} (${s.business.name})`,
        body: [hello, "", `I hope you are well. This is a friendly reminder that the following ${plural ? "invoices are" : "invoice is"} now past due:`,
          lines, totalLine, "If payment is already on its way, thank you, and please ignore this message. If anything needs checking, just reply to this email.",
          "", signoff].join("\n"),
      };
  }
}

// ---------------------------------------------------------------- WhatsApp (M13)
/** "USD 1,000.00": the currency code first, then the exact amount, so the currency is never ambiguous on a phone. */
export function amountWithCode(minor: string, currency: string, exponent: number): string {
  const neg = minor.startsWith("-");
  const d = (neg ? minor.slice(1) : minor).padStart(exponent + 1, "0");
  const whole = (exponent ? d.slice(0, -exponent) : d).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${currency} ${whole}${exponent ? `.${d.slice(-exponent)}` : ""}`;
}

/**
 * The words of a WhatsApp reminder (M15, D89: shorter, the client's name and the invoice first, so the notification preview
 * is clear; it replaces the D86 wording). The approved template at Meta must carry EXACTLY this wording, with {{1}} to {{5}}
 * for the five variables below (docs/implementation/milestone-15-send-invoice-auto-sync/whatsapp-templates.md lists it for submission).
 * Inside the 24-hour window the same sentence is sent as the body of an interactive list; outside it, as the template.
 */
export const WHATSAPP_TEMPLATE_BODY =
  "Hello {{1}}, a reminder from {{2}}: invoice {{3}} for {{4}} was due on {{5}}. Please choose an option below.";

/** M15 (D89): the template that carries the invoice PDF (Meta only, once approved there; the PDF is its header). */
export const WHATSAPP_INVOICE_TEMPLATE_BODY =
  "Hello {{1}}, {{2}} has sent you invoice {{3}} for {{4}}, due on {{5}}. The PDF is attached. If you have a question, reply here. Thank you.";

export interface WhatsAppVars { client: string; business: string; invoices: string; amount: string; due: string }

export function whatsappVars(s: FactsSnapshot): WhatsAppVars {
  const shown = s.invoices.slice(0, 8).map((i) => i.number);
  const more = s.invoices.length - shown.length;
  const numbers = more > 0 ? `${shown.join(", ")} and ${more} more` : list(shown);
  // a WhatsApp variable can't hold a line break, tabs or 4 spaces in a row (Meta's rule)
  const flat = (t: string) => t.replace(/\s+/g, " ").trim();
  const multi = s.invoices.length > 1;
  const amount = list(s.totals.map((t) => amountWithCode(t.balance_minor, t.currency, t.exponent))) + (multi ? " in total" : "");
  // the invoice that has been due longest sets the due phrase (dates and days late come from the snapshot only)
  const dated = s.invoices.filter((i) => i.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!));
  const first = dated[0];
  const when = first ? `${formatDate(first.due_date!)}${multi ? " (the earliest)" : ""}` : "an earlier date";
  return { client: flat(s.recipient.name || s.customer.name), business: flat(s.business.name), invoices: numbers, amount, due: when };
}

export function renderWhatsApp(s: FactsSnapshot): { subject: string; body: string; vars: WhatsAppVars; params: string[] } {
  const vars = whatsappVars(s);
  const params = [vars.client, vars.business, vars.invoices, vars.amount, vars.due];
  const body = params.reduce((t, p, i) => t.replace(`{{${i + 1}}}`, () => p), WHATSAPP_TEMPLATE_BODY);
  return { subject: "", body, vars, params };
}
